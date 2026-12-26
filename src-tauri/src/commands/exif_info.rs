use exif::{Exif, In, Reader, Tag, Value};
use serde::Serialize;
use std::fs::File;
use std::io::BufReader;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoExif {
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub orientation_label: String,
    pub camera: Option<String>,
    pub lens: Option<String>,
    pub focal_length: Option<String>,
    pub aperture: Option<String>,
    pub shutter_speed: Option<String>,
    pub iso: Option<String>,
    pub date_taken: Option<String>,
}

fn read_ascii_field(exif_data: &Exif, tag: Tag) -> Option<String> {
    let field = exif_data.get_field(tag, In::PRIMARY)?;
    if let Value::Ascii(ref items) = field.value {
        let joined = items
            .iter()
            .filter_map(|bytes| std::str::from_utf8(bytes).ok())
            .map(|s| s.trim_matches('\0').trim())
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(" ");
        if !joined.is_empty() {
            return Some(joined);
        }
    }

    let fallback = field
        .display_value()
        .to_string()
        .trim_matches('"')
        .trim()
        .to_string();
    if fallback.is_empty() {
        None
    } else {
        Some(fallback)
    }
}

fn read_rational_value(exif_data: &Exif, tag: Tag) -> Option<(u32, u32)> {
    let field = exif_data.get_field(tag, In::PRIMARY)?;
    if let Value::Rational(ref values) = field.value {
        let first = values.first()?;
        if first.denom != 0 {
            return Some((first.num, first.denom));
        }
    }
    None
}

fn format_camera(make: Option<String>, model: Option<String>) -> Option<String> {
    match (make, model) {
        (Some(mk), Some(md)) => {
            if md.to_ascii_lowercase().contains(&mk.to_ascii_lowercase()) {
                Some(md)
            } else {
                Some(format!("{mk} {md}"))
            }
        }
        (Some(mk), None) => Some(mk),
        (None, Some(md)) => Some(md),
        (None, None) => None,
    }
}

fn format_focal_length(num: u32, denom: u32) -> String {
    let val = num as f64 / denom as f64;
    if (val - val.round()).abs() < 0.05 {
        format!("{} mm", val.round() as u32)
    } else {
        format!("{val:.1} mm")
    }
}

fn format_aperture(num: u32, denom: u32) -> String {
    let val = num as f64 / denom as f64;
    let rounded_tenth = (val * 10.0).round() / 10.0;
    if (rounded_tenth - rounded_tenth.round()).abs() < 0.01 {
        format!("f/{}", rounded_tenth.round() as u32)
    } else {
        format!("f/{rounded_tenth:.1}")
    }
}

fn format_shutter_speed(num: u32, denom: u32) -> String {
    if num == 0 {
        return "0 s".to_string();
    }
    let secs = num as f64 / denom as f64;
    if secs < 1.0 {
        if num == 1 {
            format!("1/{denom} s")
        } else {
            let inv = (denom as f64 / num as f64).round() as u64;
            format!("1/{inv} s")
        }
    } else if (secs - secs.round()).abs() < 0.05 {
        format!("{} s", secs.round() as u64)
    } else {
        format!("{secs:.1} s")
    }
}

fn format_date_taken(raw: String) -> String {
    // Convert EXIF "YYYY:MM:DD HH:MM:SS" to "YYYY-MM-DD HH:MM:SS"
    if raw.len() >= 10 {
        let (date_part, rest) = raw.split_at(10);
        if date_part.chars().filter(|&c| c == ':').count() == 2 {
            return format!("{}{rest}", date_part.replace(':', "-"));
        }
    }
    raw
}

fn orientation_label_from_dims(width: Option<u32>, height: Option<u32>) -> String {
    match (width, height) {
        (Some(w), Some(h)) if h > w => "Portrait".to_string(),
        (Some(w), Some(h)) if w > h => "Landscape".to_string(),
        _ => "Square".to_string(),
    }
}

fn read_photo_exif_sync(path_str: &str) -> Result<PhotoExif, String> {
    let path = Path::new(path_str);
    if !path.exists() {
        return Err(format!("Photo file does not exist: {path_str}"));
    }

    let raw_dims = image::image_dimensions(path).ok();

    let exif_data = File::open(path).ok().and_then(|file| {
        let mut reader = BufReader::new(file);
        Reader::new().read_from_container(&mut reader).ok()
    });

    let orientation = exif_data
        .as_ref()
        .and_then(|e| e.get_field(Tag::Orientation, In::PRIMARY))
        .and_then(|f| f.value.get_uint(0))
        .unwrap_or(1);

    let (width, height) = match raw_dims {
        Some((w, h)) if matches!(orientation, 5..=8) => (Some(h), Some(w)),
        Some((w, h)) => (Some(w), Some(h)),
        None => (None, None),
    };

    let orientation_label = orientation_label_from_dims(width, height);

    let Some(exif) = exif_data else {
        return Ok(PhotoExif {
            width,
            height,
            orientation_label,
            camera: None,
            lens: None,
            focal_length: None,
            aperture: None,
            shutter_speed: None,
            iso: None,
            date_taken: None,
        });
    };

    let make = read_ascii_field(&exif, Tag::Make);
    let model = read_ascii_field(&exif, Tag::Model);
    let camera = format_camera(make, model);
    let lens = read_ascii_field(&exif, Tag::LensModel);

    let focal_length =
        read_rational_value(&exif, Tag::FocalLength).map(|(n, d)| format_focal_length(n, d));
    let aperture = read_rational_value(&exif, Tag::FNumber).map(|(n, d)| format_aperture(n, d));
    let shutter_speed =
        read_rational_value(&exif, Tag::ExposureTime).map(|(n, d)| format_shutter_speed(n, d));

    let iso = exif
        .get_field(Tag::PhotographicSensitivity, In::PRIMARY)
        .and_then(|f| f.value.get_uint(0))
        .map(|v| format!("ISO {v}"));

    let date_taken = read_ascii_field(&exif, Tag::DateTimeOriginal).map(format_date_taken);

    Ok(PhotoExif {
        width,
        height,
        orientation_label,
        camera,
        lens,
        focal_length,
        aperture,
        shutter_speed,
        iso,
        date_taken,
    })
}

#[tauri::command]
pub async fn get_photo_exif(path: String) -> Result<PhotoExif, String> {
    tokio::task::spawn_blocking(move || read_photo_exif_sync(&path))
        .await
        .map_err(|e| format!("EXIF read task failed: {e}"))?
}
