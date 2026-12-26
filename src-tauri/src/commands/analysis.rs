use crate::commands::thumbnail::{cache_root_dir, find_cached_preview};
use image::imageops::FilterType;
use image::ImageReader;
use serde::Serialize;
use std::path::Path;
use tauri::{AppHandle, Emitter};
use tokio::sync::Semaphore;

const ANALYSIS_MAX_SIDE: u32 = 512;
const HIST_BINS: usize = 128;

static ANALYSIS_SEMAPHORE: Semaphore = Semaphore::const_new(2);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoAnalysis {
    pub hist_r: Vec<u32>,
    pub hist_g: Vec<u32>,
    pub hist_b: Vec<u32>,
    pub hist_luma: Vec<u32>,
    pub clipped_highlights_pct: f32,
    pub clipped_shadows_pct: f32,
    pub sharpness_score: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalysisProgressPayload {
    pub current: usize,
    pub total: usize,
    pub current_file: String,
}

fn load_resized_rgb(cache_root: Option<&Path>, src_path_str: &str) -> Result<image::RgbImage, String> {
    let src_path = Path::new(src_path_str);
    if !src_path.exists() {
        return Err(format!("Photo file does not exist: {src_path_str}"));
    }

    // Prefer 1600px cached preview over raw multi-megabyte original file when available.
    let read_target = cache_root
        .and_then(|root| find_cached_preview(root, src_path_str))
        .unwrap_or_else(|| src_path.to_path_buf());

    let decoded = match ImageReader::open(&read_target)
        .and_then(|r| r.with_guessed_format())
        .map_err(|e| e.to_string())
        .and_then(|r| r.decode().map_err(|e| e.to_string()))
    {
        Ok(img) => img,
        Err(_) if read_target != src_path => {
            // Fallback to original file if cache file was somehow unreadable.
            ImageReader::open(src_path)
                .map_err(|e| format!("Failed to open image '{src_path_str}': {e}"))?
                .with_guessed_format()
                .map_err(|e| format!("Failed to guess format for '{src_path_str}': {e}"))?
                .decode()
                .map_err(|e| format!("Failed to decode image '{src_path_str}': {e}"))?
        }
        Err(err) => {
            return Err(format!("Failed to decode image '{src_path_str}': {err}"));
        }
    };

    let small = if decoded.width().max(decoded.height()) > ANALYSIS_MAX_SIDE {
        decoded.resize(ANALYSIS_MAX_SIDE, ANALYSIS_MAX_SIDE, FilterType::Triangle)
    } else {
        decoded
    };

    Ok(small.to_rgb8())
}

fn laplacian_variance(gray: &[u8], width: u32, height: u32) -> f64 {
    if width < 3 || height < 3 {
        return 0.0;
    }

    let w = width as usize;
    let h = height as usize;
    let mut sum = 0.0f64;
    let mut sum_sq = 0.0f64;

    for y in 1..(h - 1) {
        let row_prev = (y - 1) * w;
        let row_curr = y * w;
        let row_next = (y + 1) * w;

        for x in 1..(w - 1) {
            let center = gray[row_curr + x] as i32;
            let top = gray[row_prev + x] as i32;
            let bottom = gray[row_next + x] as i32;
            let left = gray[row_curr + x - 1] as i32;
            let right = gray[row_curr + x + 1] as i32;

            // Standard 3x3 Laplacian kernel: [0, 1, 0; 1, -4, 1; 0, 1, 0]
            let lap = (top + bottom + left + right - 4 * center) as f64;
            sum += lap;
            sum_sq += lap * lap;
        }
    }

    let count = ((w - 2) * (h - 2)) as f64;
    if count <= 0.0 {
        return 0.0;
    }

    let mean = sum / count;
    let variance = (sum_sq / count - mean * mean).max(0.0);
    (variance * 10.0).round() / 10.0
}

pub(crate) fn analyze_photo_sync(
    cache_root: Option<&Path>,
    src_path_str: &str,
) -> Result<PhotoAnalysis, String> {
    let rgb = load_resized_rgb(cache_root, src_path_str)?;
    let width = rgb.width();
    let height = rgb.height();
    let total_pixels = (width as usize) * (height as usize);

    if total_pixels == 0 {
        return Ok(PhotoAnalysis {
            hist_r: vec![0; HIST_BINS],
            hist_g: vec![0; HIST_BINS],
            hist_b: vec![0; HIST_BINS],
            hist_luma: vec![0; HIST_BINS],
            clipped_highlights_pct: 0.0,
            clipped_shadows_pct: 0.0,
            sharpness_score: 0.0,
        });
    }

    let mut hist_r = vec![0u32; HIST_BINS];
    let mut hist_g = vec![0u32; HIST_BINS];
    let mut hist_b = vec![0u32; HIST_BINS];
    let mut hist_luma = vec![0u32; HIST_BINS];
    let mut gray = Vec::with_capacity(total_pixels);

    let mut clipped_shadows = 0u64;
    let mut clipped_highlights = 0u64;

    for pixel in rgb.pixels() {
        let [r, g, b] = pixel.0;
        hist_r[(r as usize) / 2] += 1;
        hist_g[(g as usize) / 2] += 1;
        hist_b[(b as usize) / 2] += 1;

        let luma_f = 0.299 * (r as f32) + 0.587 * (g as f32) + 0.114 * (b as f32);
        let luma = luma_f.round().clamp(0.0, 255.0) as u8;
        hist_luma[(luma as usize) / 2] += 1;

        if luma <= 2 {
            clipped_shadows += 1;
        }
        if luma >= 253 {
            clipped_highlights += 1;
        }

        gray.push(luma);
    }

    let denom = total_pixels as f32;
    let clipped_shadows_pct = ((clipped_shadows as f32 / denom) * 1000.0).round() / 10.0;
    let clipped_highlights_pct = ((clipped_highlights as f32 / denom) * 1000.0).round() / 10.0;
    let sharpness_score = laplacian_variance(&gray, width, height);

    Ok(PhotoAnalysis {
        hist_r,
        hist_g,
        hist_b,
        hist_luma,
        clipped_highlights_pct,
        clipped_shadows_pct,
        sharpness_score,
    })
}

pub(crate) fn compute_sharpness_sync(
    cache_root: Option<&Path>,
    src_path_str: &str,
) -> Result<f64, String> {
    let rgb = load_resized_rgb(cache_root, src_path_str)?;
    let width = rgb.width();
    let height = rgb.height();
    let total_pixels = (width as usize) * (height as usize);
    if total_pixels == 0 {
        return Ok(0.0);
    }

    let mut gray = Vec::with_capacity(total_pixels);
    for pixel in rgb.pixels() {
        let [r, g, b] = pixel.0;
        let luma = (0.299 * (r as f32) + 0.587 * (g as f32) + 0.114 * (b as f32))
            .round()
            .clamp(0.0, 255.0) as u8;
        gray.push(luma);
    }

    Ok(laplacian_variance(&gray, width, height))
}

#[tauri::command]
pub async fn analyze_photo(app: AppHandle, path: String) -> Result<PhotoAnalysis, String> {
    let _permit = ANALYSIS_SEMAPHORE
        .acquire()
        .await
        .map_err(|e| format!("Analysis semaphore closed: {e}"))?;

    let cache_root = cache_root_dir(&app).ok();
    tokio::task::spawn_blocking(move || analyze_photo_sync(cache_root.as_deref(), &path))
        .await
        .map_err(|e| format!("Photo analysis task failed: {e}"))?
}

#[tauri::command]
pub async fn batch_analyze_blur(
    app: AppHandle,
    paths: Vec<String>,
) -> Result<Vec<(String, f64)>, String> {
    let total = paths.len();
    let cache_root = cache_root_dir(&app).ok();
    let mut results = Vec::with_capacity(total);

    for (idx, path) in paths.into_iter().enumerate() {
        let current_file = Path::new(&path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&path)
            .to_string();

        let _ = app.emit(
            "analysis-progress",
            AnalysisProgressPayload {
                current: idx + 1,
                total,
                current_file,
            },
        );

        let _permit = ANALYSIS_SEMAPHORE
            .acquire()
            .await
            .map_err(|e| format!("Analysis semaphore closed: {e}"))?;

        let root_clone = cache_root.clone();
        let path_clone = path.clone();
        let score = tokio::task::spawn_blocking(move || {
            compute_sharpness_sync(root_clone.as_deref(), &path_clone).unwrap_or(0.0)
        })
        .await
        .map_err(|e| format!("Blur batch task failed: {e}"))?;

        results.push((path, score));
    }

    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn laplacian_variance_distinguishes_sharp_edges_from_flat_image() {
        let flat = vec![128u8; 32 * 32];
        let flat_score = laplacian_variance(&flat, 32, 32);
        assert_eq!(flat_score, 0.0);

        let mut checkerboard = Vec::with_capacity(32 * 32);
        for y in 0..32 {
            for x in 0..32 {
                checkerboard.push(if (x + y) % 2 == 0 { 240 } else { 15 });
            }
        }
        let sharp_score = laplacian_variance(&checkerboard, 32, 32);
        assert!(sharp_score > 10_000.0);
    }
}
