use crate::commands::batch::{BatchResult, ProgressPayload};
use crate::commands::lut::{parse_cube_file, LutData};
use crate::commands::thumbnail::{apply_orientation, read_exif_orientation};
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::codecs::webp::WebPEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, ImageReader, Rgb, RgbImage};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::BufWriter;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HslAdjustment {
    pub hue: f32,
    pub sat: f32,
    pub lum: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HslMixer {
    pub red: HslAdjustment,
    pub orange: HslAdjustment,
    pub yellow: HslAdjustment,
    pub green: HslAdjustment,
    pub aqua: HslAdjustment,
    pub blue: HslAdjustment,
    pub purple: HslAdjustment,
    pub magenta: HslAdjustment,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CropRect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub aspect_ratio: Option<String>,
}

impl Default for CropRect {
    fn default() -> Self {
        Self {
            x: 0.0,
            y: 0.0,
            width: 1.0,
            height: 1.0,
            aspect_ratio: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditRecipe {
    pub exposure: f32,
    pub contrast: f32,
    pub highlights: f32,
    pub shadows: f32,
    pub whites: f32,
    pub blacks: f32,
    pub temperature: f32,
    pub tint: f32,
    pub vibrance: f32,
    pub saturation: f32,
    pub hsl: HslMixer,
    pub lut_path: Option<String>,
    pub lut_intensity: f32,
    pub vignette: f32,
    pub sharpen: f32,
    pub grain: f32,
    pub crop: CropRect,
    pub straighten: f32,
    pub rotate90: u16,
    pub flip_h: bool,
    pub flip_v: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportOptions {
    pub dest_dir: String,
    pub format: String,
    pub quality: u8,
    pub max_long_edge: Option<u32>,
    pub naming_pattern: String,
    pub watermark_text: Option<String>,
    pub watermark_opacity: f32,
    pub watermark_position: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportItem {
    pub source_path: String,
    pub recipe: EditRecipe,
}

const HSL_CENTERS: [f32; 8] = [0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 280.0, 320.0];

#[inline]
fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

#[inline]
fn rgb_to_hsl(r: f32, g: f32, b: f32) -> (f32, f32, f32) {
    let max_c = r.max(g).max(b);
    let min_c = r.min(g).min(b);
    let l = (max_c + min_c) * 0.5;
    let d = max_c - min_c;
    if d <= 1e-6 {
        return (0.0, 0.0, l);
    }

    let s = if l > 0.5 {
        d / (2.0 - max_c - min_c).max(1e-6)
    } else {
        d / (max_c + min_c).max(1e-6)
    };

    let mut h = if (max_c - r).abs() < 1e-6 {
        (g - b) / d + if g < b { 6.0 } else { 0.0 }
    } else if (max_c - g).abs() < 1e-6 {
        (b - r) / d + 2.0
    } else {
        (r - g) / d + 4.0
    };
    h *= 60.0;
    if h < 0.0 {
        h += 360.0;
    }
    (h, s.clamp(0.0, 1.0), l.clamp(0.0, 1.0))
}

#[inline]
fn hue_to_rgb(p: f32, q: f32, mut t: f32) -> f32 {
    if t < 0.0 {
        t += 1.0;
    }
    if t > 1.0 {
        t -= 1.0;
    }
    if t < 1.0 / 6.0 {
        return p + (q - p) * 6.0 * t;
    }
    if t < 0.5 {
        return q;
    }
    if t < 2.0 / 3.0 {
        return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
    }
    p
}

#[inline]
fn hsl_to_rgb(h: f32, s: f32, l: f32) -> [f32; 3] {
    if s <= 1e-6 {
        return [l, l, l];
    }
    let q = if l < 0.5 {
        l * (1.0 + s)
    } else {
        l + s - l * s
    };
    let p = 2.0 * l - q;
    let hk = (h % 360.0) / 360.0;
    [
        hue_to_rgb(p, q, hk + 1.0 / 3.0).clamp(0.0, 1.0),
        hue_to_rgb(p, q, hk).clamp(0.0, 1.0),
        hue_to_rgb(p, q, hk - 1.0 / 3.0).clamp(0.0, 1.0),
    ]
}

#[inline]
fn angular_span_cw(from_deg: f32, to_deg: f32) -> f32 {
    let mut d = to_deg - from_deg;
    if d <= 0.0 {
        d += 360.0;
    }
    d
}

#[inline]
fn signed_angle_diff(center_deg: f32, hue_deg: f32) -> f32 {
    let mut d = hue_deg - center_deg;
    while d > 180.0 {
        d -= 360.0;
    }
    while d < -180.0 {
        d += 360.0;
    }
    d
}

#[inline]
fn hsl_has_adjustments(hsl: &HslMixer) -> bool {
    let bands = [
        &hsl.red,
        &hsl.orange,
        &hsl.yellow,
        &hsl.green,
        &hsl.aqua,
        &hsl.blue,
        &hsl.purple,
        &hsl.magenta,
    ];
    bands
        .iter()
        .any(|b| b.hue.abs() > 0.01 || b.sat.abs() > 0.01 || b.lum.abs() > 0.01)
}

#[inline]
fn sample_lut_trilinear(lut: &LutData, rgb: [f32; 3]) -> [f32; 3] {
    let n = lut.size;
    if n < 2 {
        return rgb;
    }
    let scale = (n - 1) as f32;
    let rf = rgb[0].clamp(0.0, 1.0) * scale;
    let gf = rgb[1].clamp(0.0, 1.0) * scale;
    let bf = rgb[2].clamp(0.0, 1.0) * scale;

    let r0 = (rf.floor() as usize).min(n - 1);
    let g0 = (gf.floor() as usize).min(n - 1);
    let b0 = (bf.floor() as usize).min(n - 1);
    let r1 = (r0 + 1).min(n - 1);
    let g1 = (g0 + 1).min(n - 1);
    let b1 = (b0 + 1).min(n - 1);

    let fr = rf - r0 as f32;
    let fg = gf - g0 as f32;
    let fb = bf - b0 as f32;

    let fetch = |ri: usize, gi: usize, bi: usize| -> [f32; 3] {
        let base = ((bi * n + gi) * n + ri) * 3;
        [lut.values[base], lut.values[base + 1], lut.values[base + 2]]
    };

    let c000 = fetch(r0, g0, b0);
    let c100 = fetch(r1, g0, b0);
    let c010 = fetch(r0, g1, b0);
    let c110 = fetch(r1, g1, b0);
    let c001 = fetch(r0, g0, b1);
    let c101 = fetch(r1, g0, b1);
    let c011 = fetch(r0, g1, b1);
    let c111 = fetch(r1, g1, b1);

    let mut out = [0.0f32; 3];
    for ch in 0..3 {
        let c00 = c000[ch] * (1.0 - fr) + c100[ch] * fr;
        let c10 = c010[ch] * (1.0 - fr) + c110[ch] * fr;
        let c01 = c001[ch] * (1.0 - fr) + c101[ch] * fr;
        let c11 = c011[ch] * (1.0 - fr) + c111[ch] * fr;
        let c0 = c00 * (1.0 - fg) + c10 * fg;
        let c1 = c01 * (1.0 - fg) + c11 * fg;
        out[ch] = (c0 * (1.0 - fb) + c1 * fb).clamp(0.0, 1.0);
    }
    out
}

#[inline]
fn sample_bilinear(img: &RgbImage, u: f32, v: f32) -> [f32; 3] {
    let w = img.width() as i32;
    let h = img.height() as i32;
    let fx = (u.clamp(0.0, 1.0) * ((w - 1).max(0) as f32)).clamp(0.0, (w - 1).max(0) as f32);
    let fy = (v.clamp(0.0, 1.0) * ((h - 1).max(0) as f32)).clamp(0.0, (h - 1).max(0) as f32);

    let x0 = fx.floor() as u32;
    let y0 = fy.floor() as u32;
    let x1 = (x0 + 1).min((w - 1).max(0) as u32);
    let y1 = (y0 + 1).min((h - 1).max(0) as u32);

    let tx = fx - x0 as f32;
    let ty = fy - y0 as f32;

    let p00 = img.get_pixel(x0, y0).0;
    let p10 = img.get_pixel(x1, y0).0;
    let p01 = img.get_pixel(x0, y1).0;
    let p11 = img.get_pixel(x1, y1).0;

    let mut out = [0.0f32; 3];
    for c in 0..3 {
        let top = (p00[c] as f32) * (1.0 - tx) + (p10[c] as f32) * tx;
        let bot = (p01[c] as f32) * (1.0 - tx) + (p11[c] as f32) * tx;
        out[c] = ((top * (1.0 - ty) + bot * ty) / 255.0).clamp(0.0, 1.0);
    }
    out
}

/// Apply base geometry (`rotate90`, `flipH`, `flipV`), then `straighten` (bilinear with auto-zoom)
/// and normalized `crop`, producing a float RGB buffer (`[f32; 3]` per pixel) of `(out_w, out_h)`.
fn apply_geometry_and_crop(img: DynamicImage, recipe: &EditRecipe) -> (u32, u32, Vec<[f32; 3]>) {
    let mut base = match recipe.rotate90 % 360 {
        90 => img.rotate90(),
        180 => img.rotate180(),
        270 => img.rotate270(),
        _ => img,
    };
    if recipe.flip_h {
        base = base.fliph();
    }
    if recipe.flip_v {
        base = base.flipv();
    }

    let base_rgb = base.to_rgb8();
    let bw = base_rgb.width().max(1);
    let bh = base_rgb.height().max(1);

    let cx = recipe.crop.x.clamp(0.0, 0.98);
    let cy = recipe.crop.y.clamp(0.0, 0.98);
    let cw = recipe.crop.width.clamp(0.02, 1.0 - cx);
    let ch = recipe.crop.height.clamp(0.02, 1.0 - cy);

    let out_w = ((bw as f32 * cw).round() as u32).max(1);
    let out_h = ((bh as f32 * ch).round() as u32).max(1);

    let theta = recipe.straighten.clamp(-45.0, 45.0).to_radians();
    let abs_t = theta.abs();
    let aspect_max = (bw as f32 / bh as f32).max(bh as f32 / bw as f32);
    let auto_zoom = abs_t.cos() + abs_t.sin() * aspect_max;
    let cos_inv = (-theta).cos();
    let sin_inv = (-theta).sin();

    let bw_f = bw as f32;
    let bh_f = bh as f32;
    let denom_x = (out_w.saturating_sub(1)).max(1) as f32;
    let denom_y = (out_h.saturating_sub(1)).max(1) as f32;

    let mut pixels = vec![[0.0f32; 3]; (out_w as usize) * (out_h as usize)];
    let is_identity_geom =
        theta.abs() < 1e-5 && cx < 1e-5 && cy < 1e-5 && (cw - 1.0).abs() < 1e-5 && (ch - 1.0).abs() < 1e-5;

    if is_identity_geom && out_w == bw && out_h == bh {
        pixels
            .par_chunks_mut(out_w as usize)
            .enumerate()
            .for_each(|(y, row)| {
                for (x, px_out) in row.iter_mut().enumerate() {
                    let p = base_rgb.get_pixel(x as u32, y as u32).0;
                    *px_out = [
                        p[0] as f32 / 255.0,
                        p[1] as f32 / 255.0,
                        p[2] as f32 / 255.0,
                    ];
                }
            });
        return (out_w, out_h, pixels);
    }

    pixels
        .par_chunks_mut(out_w as usize)
        .enumerate()
        .for_each(|(y, row)| {
            let v_crop = if out_h == 1 { 0.5 } else { y as f32 / denom_y };
            let sv = cy + v_crop * ch;
            let py = (sv - 0.5) * bh_f / auto_zoom;

            for (x, px_out) in row.iter_mut().enumerate() {
                let u_crop = if out_w == 1 { 0.5 } else { x as f32 / denom_x };
                let su = cx + u_crop * cw;
                let px = (su - 0.5) * bw_f / auto_zoom;

                let rx = px * cos_inv - py * sin_inv;
                let ry = px * sin_inv + py * cos_inv;

                let src_u = rx / bw_f + 0.5;
                let src_v = ry / bh_f + 0.5;
                *px_out = sample_bilinear(&base_rgb, src_u, src_v);
            }
        });

    (out_w, out_h, pixels)
}

/// Exact 10-stage color grading pipeline matching `webglEngine.ts` GLSL `#version 300 es`.
fn apply_color_pipeline(
    width: u32,
    height: u32,
    mut buf: Vec<[f32; 3]>,
    recipe: &EditRecipe,
    lut: Option<&LutData>,
) -> RgbImage {
    let w_usize = width as usize;
    let denom_x = (width.saturating_sub(1)).max(1) as f32;
    let denom_y = (height.saturating_sub(1)).max(1) as f32;

    let temp = (recipe.temperature / 100.0).clamp(-1.0, 1.0);
    let tint = (recipe.tint / 100.0).clamp(-1.0, 1.0);
    let exp_mult = 2.0f32.powf(recipe.exposure.clamp(-3.0, 3.0));
    let has_tones = recipe.highlights.abs() > 0.01
        || recipe.shadows.abs() > 0.01
        || recipe.whites.abs() > 0.01
        || recipe.blacks.abs() > 0.01;
    let c = (recipe.contrast / 100.0).clamp(-1.0, 1.0);
    let contrast_factor = if c >= 0.0 { 1.0 + c * 1.1 } else { 1.0 + c * 0.55 };
    let vib = (recipe.vibrance / 100.0).clamp(-1.0, 1.0);
    let sat = (recipe.saturation / 100.0).clamp(-1.0, 1.0);
    let use_hsl = hsl_has_adjustments(&recipe.hsl);
    let hsl_bands = [
        &recipe.hsl.red,
        &recipe.hsl.orange,
        &recipe.hsl.yellow,
        &recipe.hsl.green,
        &recipe.hsl.aqua,
        &recipe.hsl.blue,
        &recipe.hsl.purple,
        &recipe.hsl.magenta,
    ];
    let lut_mix = recipe.lut_intensity.clamp(0.0, 1.0);
    let vig_amount = (recipe.vignette / 100.0).clamp(-1.0, 1.0);

    // Stages 1..8 per-pixel in parallel across rows
    buf.par_chunks_mut(w_usize)
        .enumerate()
        .for_each(|(y, row)| {
            let uv_y = if height == 1 { 0.5 } else { y as f32 / denom_y };
            for (x, px) in row.iter_mut().enumerate() {
                let uv_x = if width == 1 { 0.5 } else { x as f32 / denom_x };
                let mut r = px[0];
                let mut g = px[1];
                let mut b = px[2];

                // 1. White Balance
                r *= (1.0 + temp * 0.22) * (1.0 + tint * 0.04);
                g *= 1.0 - tint * 0.16;
                b *= (1.0 - temp * 0.22) * (1.0 + tint * 0.04);
                r = r.max(0.0);
                g = g.max(0.0);
                b = b.max(0.0);

                // 2. Exposure
                r *= exp_mult;
                g *= exp_mult;
                b *= exp_mult;

                // 3. Tone Regions (Shadows, Highlights, Whites, Blacks)
                if has_tones {
                    let luma = (0.2126 * r + 0.7152 * g + 0.0722 * b).clamp(0.0, 1.0);
                    let shadow_w =
                        (1.0 - smoothstep(0.0, 0.55, luma)) * smoothstep(0.0, 0.12, luma + 0.04);
                    let highlight_w = smoothstep(0.40, 0.95, luma);
                    let black_w = 1.0 - smoothstep(0.0, 0.28, luma);
                    let white_w = smoothstep(0.72, 1.0, luma);

                    let delta = (recipe.shadows / 100.0) * 0.32 * shadow_w
                        + (recipe.highlights / 100.0) * 0.32 * highlight_w
                        + (recipe.blacks / 100.0) * 0.22 * black_w
                        + (recipe.whites / 100.0) * 0.25 * white_w;

                    let denom_l = luma.max(0.05);
                    let scale_r = 0.45 + 0.55 * (r / denom_l);
                    let scale_g = 0.45 + 0.55 * (g / denom_l);
                    let scale_b = 0.45 + 0.55 * (b / denom_l);

                    r = (r + delta * scale_r).clamp(0.0, 1.0);
                    g = (g + delta * scale_g).clamp(0.0, 1.0);
                    b = (b + delta * scale_b).clamp(0.0, 1.0);
                } else {
                    r = r.clamp(0.0, 1.0);
                    g = g.clamp(0.0, 1.0);
                    b = b.clamp(0.0, 1.0);
                }

                // 4. Contrast around 0.5
                r = ((r - 0.5) * contrast_factor + 0.5).clamp(0.0, 1.0);
                g = ((g - 0.5) * contrast_factor + 0.5).clamp(0.0, 1.0);
                b = ((b - 0.5) * contrast_factor + 0.5).clamp(0.0, 1.0);

                // 5. Vibrance & Saturation
                if vib.abs() > 0.001 || sat.abs() > 0.001 {
                    let lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
                    let max_c = r.max(g).max(b);
                    let min_c = r.min(g).min(b);
                    let chroma = max_c - min_c;
                    let vib_w = 1.0 - (chroma * 1.25).clamp(0.0, 1.0);
                    let sat_factor = ((1.0 + sat) * (1.0 + vib * vib_w)).max(0.0);
                    r = (lum + (r - lum) * sat_factor).clamp(0.0, 1.0);
                    g = (lum + (g - lum) * sat_factor).clamp(0.0, 1.0);
                    b = (lum + (b - lum) * sat_factor).clamp(0.0, 1.0);
                }

                // 6. HSL Color Mixer (8 bands)
                if use_hsl {
                    let (mut h, mut s, mut l) = rgb_to_hsl(r, g, b);
                    if s > 0.001 {
                        let s_orig = s;
                        let mut hue_shift = 0.0f32;
                        let mut sat_delta = 0.0f32;
                        let mut lum_delta = 0.0f32;

                        for i in 0..8 {
                            let center = HSL_CENTERS[i];
                            let prev_c = HSL_CENTERS[(i + 7) % 8];
                            let next_c = HSL_CENTERS[(i + 1) % 8];
                            let diff = signed_angle_diff(center, h);

                            let t = if diff < 0.0 {
                                let span = angular_span_cw(prev_c, center);
                                (1.0 + diff / span).clamp(0.0, 1.0)
                            } else {
                                let span = angular_span_cw(center, next_c);
                                (1.0 - diff / span).clamp(0.0, 1.0)
                            };

                            if t > 0.0 {
                                let w = t * t * (3.0 - 2.0 * t);
                                hue_shift += w * (hsl_bands[i].hue / 100.0) * 30.0;
                                sat_delta += w * (hsl_bands[i].sat / 100.0);
                                lum_delta += w * (hsl_bands[i].lum / 100.0);
                            }
                        }

                        h = (h + hue_shift).rem_euclid(360.0);
                        s = (s * (1.0 + sat_delta)).clamp(0.0, 1.0);
                        l = (l + lum_delta * 0.35 * s_orig).clamp(0.0, 1.0);
                        let converted = hsl_to_rgb(h, s, l);
                        r = converted[0];
                        g = converted[1];
                        b = converted[2];
                    }
                }

                // 7. 3D LUT (.cube) trilinear interpolation
                if let Some(lut_data) = lut {
                    if lut_mix > 0.001 {
                        let mapped = sample_lut_trilinear(lut_data, [r, g, b]);
                        r = (r + (mapped[0] - r) * lut_mix).clamp(0.0, 1.0);
                        g = (g + (mapped[1] - g) * lut_mix).clamp(0.0, 1.0);
                        b = (b + (mapped[2] - b) * lut_mix).clamp(0.0, 1.0);
                    }
                }

                // 8. Post-Crop Vignette
                if vig_amount.abs() > 0.001 {
                    let dx = uv_x - 0.5;
                    let dy = uv_y - 0.5;
                    let d2 = (dx * dx + dy * dy) * 2.0;
                    let vig_mask = smoothstep(0.15, 1.05, d2);
                    let vig_gain = 1.0 + vig_amount * 0.65 * vig_mask;
                    r = (r * vig_gain).clamp(0.0, 1.0);
                    g = (g * vig_gain).clamp(0.0, 1.0);
                    b = (b * vig_gain).clamp(0.0, 1.0);
                }

                *px = [r, g, b];
            }
        });

    // 9. Sharpen (3x3 Unsharp Mask)
    let sharpen_amt = (recipe.sharpen / 100.0).clamp(0.0, 1.0) * 1.4;
    if sharpen_amt > 0.001 && width >= 3 && height >= 3 {
        let src = buf.clone();
        let h_usize = height as usize;
        buf.par_chunks_mut(w_usize)
            .enumerate()
            .for_each(|(y, row)| {
                if y == 0 || y + 1 >= h_usize {
                    return;
                }
                let prev_row = (y - 1) * w_usize;
                let curr_row = y * w_usize;
                let next_row = (y + 1) * w_usize;
                for x in 1..(w_usize - 1) {
                    let c_px = src[curr_row + x];
                    let n_px = src[prev_row + x];
                    let s_px = src[next_row + x];
                    let w_px = src[curr_row + x - 1];
                    let e_px = src[curr_row + x + 1];

                    let luma_of = |p: [f32; 3]| 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
                    let lap = 4.0 * luma_of(c_px)
                        - luma_of(n_px)
                        - luma_of(s_px)
                        - luma_of(w_px)
                        - luma_of(e_px);
                    let boost = lap * sharpen_amt * 0.25;
                    row[x] = [
                        (c_px[0] + boost).clamp(0.0, 1.0),
                        (c_px[1] + boost).clamp(0.0, 1.0),
                        (c_px[2] + boost).clamp(0.0, 1.0),
                    ];
                }
            });
    }

    // 10. Film Grain + Final u8 Conversion
    let grain_amt = (recipe.grain / 100.0).clamp(0.0, 1.0) * 0.16;
    let mut raw_bytes = vec![0u8; w_usize * (height as usize) * 3];

    raw_bytes
        .par_chunks_mut(w_usize * 3)
        .enumerate()
        .for_each(|(y, out_row)| {
            let src_row = &buf[y * w_usize..(y + 1) * w_usize];
            for (x, px) in src_row.iter().enumerate() {
                let mut r = px[0];
                let mut g = px[1];
                let mut b = px[2];

                if grain_amt > 0.0005 {
                    let dot_p = (x as f32) * 12.9898 + (y as f32) * 78.233;
                    let noise = (dot_p.sin() * 43758.5453).fract().abs() - 0.5;
                    let luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
                    let mid_w = 1.0 - 0.5 * (2.0 * luma - 1.0).abs();
                    let g_delta = noise * grain_amt * mid_w;
                    r = (r + g_delta).clamp(0.0, 1.0);
                    g = (g + g_delta).clamp(0.0, 1.0);
                    b = (b + g_delta).clamp(0.0, 1.0);
                }

                let base = x * 3;
                out_row[base] = (r * 255.0).round().clamp(0.0, 255.0) as u8;
                out_row[base + 1] = (g * 255.0).round().clamp(0.0, 255.0) as u8;
                out_row[base + 2] = (b * 255.0).round().clamp(0.0, 255.0) as u8;
            }
        });

    RgbImage::from_raw(width, height, raw_bytes)
        .unwrap_or_else(|| RgbImage::new(width, height))
}

/// Built-in portable 5x7 bitmap font (each byte = 1 row of 5 pixels in bits 4..0).
fn glyph_5x7(ch: char) -> [u8; 7] {
    match ch {
        ' ' => [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
        '!' => [0x04, 0x04, 0x04, 0x04, 0x04, 0x00, 0x04],
        '"' => [0x0A, 0x0A, 0x0A, 0x00, 0x00, 0x00, 0x00],
        '#' => [0x0A, 0x1F, 0x0A, 0x0A, 0x1F, 0x0A, 0x00],
        '$' => [0x04, 0x0F, 0x14, 0x0E, 0x05, 0x1E, 0x04],
        '%' => [0x18, 0x19, 0x02, 0x04, 0x08, 0x13, 0x03],
        '&' => [0x0C, 0x12, 0x14, 0x08, 0x15, 0x12, 0x0D],
        '\'' => [0x04, 0x04, 0x08, 0x00, 0x00, 0x00, 0x00],
        '(' => [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
        ')' => [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
        '*' => [0x00, 0x04, 0x15, 0x0E, 0x15, 0x04, 0x00],
        '+' => [0x00, 0x04, 0x04, 0x1F, 0x04, 0x04, 0x00],
        ',' => [0x00, 0x00, 0x00, 0x00, 0x04, 0x04, 0x08],
        '-' => [0x00, 0x00, 0x00, 0x1F, 0x00, 0x00, 0x00],
        '.' => [0x00, 0x00, 0x00, 0x00, 0x00, 0x0C, 0x0C],
        '/' => [0x01, 0x02, 0x02, 0x04, 0x08, 0x08, 0x10],
        '0' => [0x0E, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0E],
        '1' => [0x04, 0x0C, 0x04, 0x04, 0x04, 0x04, 0x0E],
        '2' => [0x0E, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1F],
        '3' => [0x1F, 0x02, 0x04, 0x06, 0x01, 0x11, 0x0E],
        '4' => [0x02, 0x06, 0x0A, 0x12, 0x1F, 0x02, 0x02],
        '5' => [0x1F, 0x10, 0x1E, 0x01, 0x01, 0x11, 0x0E],
        '6' => [0x06, 0x08, 0x10, 0x1E, 0x11, 0x11, 0x0E],
        '7' => [0x1F, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
        '8' => [0x0E, 0x11, 0x11, 0x0E, 0x11, 0x11, 0x0E],
        '9' => [0x0E, 0x11, 0x11, 0x0F, 0x01, 0x02, 0x0C],
        ':' => [0x00, 0x0C, 0x0C, 0x00, 0x0C, 0x0C, 0x00],
        ';' => [0x00, 0x0C, 0x0C, 0x00, 0x0C, 0x04, 0x08],
        '<' => [0x02, 0x04, 0x08, 0x10, 0x08, 0x04, 0x02],
        '=' => [0x00, 0x00, 0x1F, 0x00, 0x1F, 0x00, 0x00],
        '>' => [0x08, 0x04, 0x02, 0x01, 0x02, 0x04, 0x08],
        '?' => [0x0E, 0x11, 0x01, 0x02, 0x04, 0x00, 0x04],
        '@' | '©' => [0x0E, 0x11, 0x17, 0x15, 0x17, 0x10, 0x0E],
        'A' => [0x0E, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11],
        'B' => [0x1E, 0x11, 0x11, 0x1E, 0x11, 0x11, 0x1E],
        'C' => [0x0E, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0E],
        'D' => [0x1E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1E],
        'E' => [0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x1F],
        'F' => [0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x10],
        'G' => [0x0E, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0F],
        'H' => [0x11, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11],
        'I' => [0x0E, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0E],
        'J' => [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0C],
        'K' => [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
        'L' => [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1F],
        'M' => [0x11, 0x1B, 0x15, 0x15, 0x11, 0x11, 0x11],
        'N' => [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
        'O' => [0x0E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E],
        'P' => [0x1E, 0x11, 0x11, 0x1E, 0x10, 0x10, 0x10],
        'Q' => [0x0E, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0D],
        'R' => [0x1E, 0x11, 0x11, 0x1E, 0x14, 0x12, 0x11],
        'S' => [0x0F, 0x10, 0x10, 0x0E, 0x01, 0x01, 0x1E],
        'T' => [0x1F, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
        'U' => [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E],
        'V' => [0x11, 0x11, 0x11, 0x11, 0x11, 0x0A, 0x04],
        'W' => [0x11, 0x11, 0x11, 0x15, 0x15, 0x15, 0x0A],
        'X' => [0x11, 0x11, 0x0A, 0x04, 0x0A, 0x11, 0x11],
        'Y' => [0x11, 0x11, 0x0A, 0x04, 0x04, 0x04, 0x04],
        'Z' => [0x1F, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1F],
        '[' => [0x0E, 0x08, 0x08, 0x08, 0x08, 0x08, 0x0E],
        '\\' => [0x10, 0x08, 0x08, 0x04, 0x02, 0x02, 0x01],
        ']' => [0x0E, 0x02, 0x02, 0x02, 0x02, 0x02, 0x0E],
        '_' => [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1F],
        'a'..='z' => glyph_5x7(ch.to_ascii_uppercase()),
        _ => [0x0E, 0x11, 0x01, 0x02, 0x04, 0x00, 0x04],
    }
}

fn draw_watermark(img: &mut RgbImage, text: &str, opacity: f32, position: &str) {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return;
    }
    let alpha = opacity.clamp(0.05, 1.0);
    let img_w = img.width() as i32;
    let img_h = img.height() as i32;
    if img_w < 32 || img_h < 32 {
        return;
    }

    let chars: Vec<char> = trimmed.chars().take(80).collect();
    let scale = (img_w.max(img_h) / 520).clamp(2, 10);
    let glyph_w = 5 * scale;
    let glyph_h = 7 * scale;
    let spacing = scale;
    let total_w = (chars.len() as i32) * (glyph_w + spacing) - spacing;
    let margin = (scale * 8).max(16);

    let (origin_x, origin_y) = match position {
        "bottom-left" => (margin, img_h - glyph_h - margin),
        "top-right" => (img_w - total_w - margin, margin),
        "top-left" => (margin, margin),
        "center" => ((img_w - total_w) / 2, (img_h - glyph_h) / 2),
        _ => (img_w - total_w - margin, img_h - glyph_h - margin), // bottom-right default
    };

    let blend_pixel = |img: &mut RgbImage, px: i32, py: i32, color: u8, a: f32| {
        if px < 0 || py < 0 || px >= img_w || py >= img_h {
            return;
        }
        let existing = img.get_pixel(px as u32, py as u32).0;
        let inv = 1.0 - a;
        let nr = ((existing[0] as f32) * inv + (color as f32) * a).round() as u8;
        let ng = ((existing[1] as f32) * inv + (color as f32) * a).round() as u8;
        let nb = ((existing[2] as f32) * inv + (color as f32) * a).round() as u8;
        img.put_pixel(px as u32, py as u32, Rgb([nr, ng, nb]));
    };

    // Pass 1: subtle dark shadow (+scale/2 offset) for legibility on bright backgrounds
    let shadow_offset = (scale / 2).max(1);
    for (idx, &ch) in chars.iter().enumerate() {
        let bitmap = glyph_5x7(ch);
        let gx = origin_x + (idx as i32) * (glyph_w + spacing);
        for (row_idx, &row_bits) in bitmap.iter().enumerate() {
            for col_idx in 0..5 {
                if (row_bits & (1 << (4 - col_idx))) != 0 {
                    for dy in 0..scale {
                        for dx in 0..scale {
                            blend_pixel(
                                img,
                                gx + col_idx * scale + dx + shadow_offset,
                                origin_y + (row_idx as i32) * scale + dy + shadow_offset,
                                0,
                                alpha * 0.55,
                            );
                        }
                    }
                }
            }
        }
    }

    // Pass 2: crisp white foreground text
    for (idx, &ch) in chars.iter().enumerate() {
        let bitmap = glyph_5x7(ch);
        let gx = origin_x + (idx as i32) * (glyph_w + spacing);
        for (row_idx, &row_bits) in bitmap.iter().enumerate() {
            for col_idx in 0..5 {
                if (row_bits & (1 << (4 - col_idx))) != 0 {
                    for dy in 0..scale {
                        for dx in 0..scale {
                            blend_pixel(
                                img,
                                gx + col_idx * scale + dx,
                                origin_y + (row_idx as i32) * scale + dy,
                                250,
                                alpha,
                            );
                        }
                    }
                }
            }
        }
    }
}

fn resolve_unique_export_path(dest_dir: &Path, base_stem: &str, ext: &str) -> PathBuf {
    let first = dest_dir.join(format!("{base_stem}.{ext}"));
    if !first.exists() {
        return first;
    }
    let mut counter = 1usize;
    loop {
        let candidate = dest_dir.join(format!("{base_stem}_{counter}.{ext}"));
        if !candidate.exists() {
            return candidate;
        }
        counter += 1;
    }
}

fn format_export_stem(pattern: &str, original_stem: &str, index_one_based: usize) -> String {
    let trimmed = if pattern.trim().is_empty() {
        "{name}_edited"
    } else {
        pattern.trim()
    };
    let idx_padded = format!("{index_one_based:03}");
    let replaced = trimmed
        .replace("{name}", original_stem)
        .replace("{index}", &idx_padded);

    // Strip characters illegal on Windows filesystems
    let sanitized: String = replaced
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            _ => c,
        })
        .collect();
    if sanitized.trim().is_empty() {
        format!("{original_stem}_edited")
    } else {
        sanitized
    }
}

fn save_encoded_image(img: RgbImage, dest_path: &Path, format: &str, quality: u8) -> Result<(), String> {
    let file = File::create(dest_path)
        .map_err(|e| format!("Gagal membuat file tujuan '{}': {e}", dest_path.display()))?;
    let mut writer = BufWriter::new(file);

    match format {
        "png" => {
            let encoder = PngEncoder::new(&mut writer);
            img.write_with_encoder(encoder)
                .map_err(|e| format!("Gagal menyimpan PNG '{}': {e}", dest_path.display()))
        }
        "webp" => {
            let encoder = WebPEncoder::new_lossless(&mut writer);
            img.write_with_encoder(encoder)
                .map_err(|e| format!("Gagal menyimpan WebP '{}': {e}", dest_path.display()))
        }
        _ => {
            let q = quality.clamp(60, 100);
            let encoder = JpegEncoder::new_with_quality(&mut writer, q);
            img.write_with_encoder(encoder)
                .map_err(|e| format!("Gagal menyimpan JPEG '{}': {e}", dest_path.display()))
        }
    }
}

fn process_single_export(
    item: &ExportItem,
    index_one_based: usize,
    options: &ExportOptions,
    lut_cache: &HashMap<String, LutData>,
    path_reservation_lock: &Mutex<()>,
) -> Result<(), String> {
    let src_path = Path::new(&item.source_path);
    if !src_path.exists() {
        return Err(format!("File sumber tidak ditemukan: {}", item.source_path));
    }

    // 1. Decode original + apply EXIF auto-orientation
    let orientation = read_exif_orientation(src_path);
    let raw_img = ImageReader::open(src_path)
        .map_err(|e| format!("Gagal membuka '{}': {e}", item.source_path))?
        .with_guessed_format()
        .map_err(|e| format!("Gagal mendeteksi format '{}': {e}", item.source_path))?
        .decode()
        .map_err(|e| format!("Gagal mendecode '{}': {e}", item.source_path))?;
    let upright = apply_orientation(raw_img, orientation);

    // 2. Geometry: rotate90, flipH, flipV, straighten (bilinear + auto-zoom), and normalized crop
    let (crop_w, crop_h, float_buf) = apply_geometry_and_crop(upright, &item.recipe);

    // 3. 10-Stage Color Pipeline (WB, Exposure, Tones, Contrast, Vibrance/Sat, HSL, 3D LUT, Vignette, Sharpen, Grain)
    let lut_ref = item
        .recipe
        .lut_path
        .as_ref()
        .and_then(|lp| lut_cache.get(lp));
    let mut graded = apply_color_pipeline(crop_w, crop_h, float_buf, &item.recipe, lut_ref);

    // 4. Optional Lanczos3 Resize if maxLongEdge is specified and smaller than current long edge
    if let Some(max_edge) = options.max_long_edge {
        if max_edge > 0 && graded.width().max(graded.height()) > max_edge {
            graded = DynamicImage::ImageRgb8(graded)
                .resize(max_edge, max_edge, FilterType::Lanczos3)
                .to_rgb8();
        }
    }

    // 5. Optional Built-in Portable Bitmap Watermark
    if let Some(ref wm_text) = options.watermark_text {
        if !wm_text.trim().is_empty() {
            draw_watermark(
                &mut graded,
                wm_text,
                options.watermark_opacity,
                &options.watermark_position,
            );
        }
    }

    // 6. Thread-safe unique destination filename reservation + encode
    let orig_stem = src_path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| format!("photo_{index_one_based}"));
    let stem = format_export_stem(&options.naming_pattern, &orig_stem, index_one_based);
    let ext = match options.format.as_str() {
        "png" => "png",
        "webp" => "webp",
        _ => "jpg",
    };

    let dest_dir = Path::new(&options.dest_dir);
    let dest_path = {
        let _guard = path_reservation_lock
            .lock()
            .map_err(|_| "Mutex lock error".to_string())?;
        let reserved = resolve_unique_export_path(dest_dir, &stem, ext);
        // Touch placeholder atomically under lock so parallel threads never pick the same path
        File::create(&reserved)
            .map_err(|e| format!("Gagal mereservasi file '{}': {e}", reserved.display()))?;
        reserved
    };

    if let Err(err) = save_encoded_image(graded, &dest_path, &options.format, options.quality) {
        let _ = fs::remove_file(&dest_path);
        return Err(err);
    }

    Ok(())
}

#[tauri::command]
pub async fn export_photos(
    app: AppHandle,
    items: Vec<ExportItem>,
    options: ExportOptions,
) -> Result<BatchResult, String> {
    if items.is_empty() {
        return Ok(BatchResult {
            succeeded: 0,
            failed: Vec::new(),
        });
    }

    tokio::task::spawn_blocking(move || {
        let dest_dir = Path::new(&options.dest_dir);
        fs::create_dir_all(dest_dir).map_err(|e| {
            format!(
                "Gagal membuat folder tujuan ekspor '{}': {e}",
                options.dest_dir
            )
        })?;

        // Preload any referenced .cube LUTs once into memory so parallel workers share them read-only
        let mut lut_cache: HashMap<String, LutData> = HashMap::new();
        for item in &items {
            if let Some(ref lp) = item.recipe.lut_path {
                if !lp.is_empty() && !lut_cache.contains_key(lp) {
                    if let Ok((_title, data)) = parse_cube_file(Path::new(lp)) {
                        lut_cache.insert(lp.clone(), data);
                    }
                }
            }
        }

        let total = items.len();
        let completed = AtomicUsize::new(0);
        let path_lock = Mutex::new(());

        let outcomes: Vec<Result<(), (String, String)>> = items
            .par_iter()
            .enumerate()
            .map(|(idx, item)| {
                let res = process_single_export(item, idx + 1, &options, &lut_cache, &path_lock);
                let current = completed.fetch_add(1, Ordering::SeqCst) + 1;
                let current_file = Path::new(&item.source_path)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or(&item.source_path)
                    .to_string();

                let _ = app.emit(
                    "export-progress",
                    ProgressPayload {
                        current,
                        total,
                        current_file,
                    },
                );

                res.map_err(|err| (item.source_path.clone(), err))
            })
            .collect();

        let mut succeeded = 0usize;
        let mut failed = Vec::new();
        for outcome in outcomes {
            match outcome {
                Ok(()) => succeeded += 1,
                Err(pair) => failed.push(pair),
            }
        }

        Ok(BatchResult { succeeded, failed })
    })
    .await
    .map_err(|e| format!("Export task failed: {e}"))?
}
