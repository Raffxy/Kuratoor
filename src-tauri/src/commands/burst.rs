use crate::commands::analysis::compute_sharpness_sync;
use crate::commands::thumbnail::{
    apply_orientation, cache_root_dir, find_cached_thumb_or_preview, read_exif_orientation,
};
use exif::{In, Reader, Tag, Value};
use image::imageops::FilterType;
use image::ImageReader;
use serde::Serialize;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::BufReader;
use std::path::Path;
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BurstGroup {
    pub group_id: usize,
    pub paths: Vec<String>,
    pub best_shot_path: Option<String>,
    pub scores: HashMap<String, f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BurstProgressPayload {
    pub current: usize,
    pub total: usize,
}

#[derive(Debug)]
struct PhotoFingerprint {
    path: String,
    timestamp: u64,
    has_exif_time: bool,
    dhash: u64,
}

pub fn hamming_distance(a: u64, b: u64) -> u32 {
    (a ^ b).count_ones()
}

/// Compute 64-bit perceptual difference hash (9x8 grayscale horizontal gradient).
fn compute_dhash(cache_root: Option<&Path>, src_path_str: &str) -> Result<u64, String> {
    let src_path = Path::new(src_path_str);

    // Prioritize 280px thumb cache (already upright v2_) so hashing thousands of photos is near-instant.
    let cached_path = cache_root.and_then(|root| find_cached_thumb_or_preview(root, src_path_str));

    let img = if let Some(ref cache_file) = cached_path {
        match ImageReader::open(cache_file)
            .and_then(|r| r.with_guessed_format())
            .map_err(|e| e.to_string())
            .and_then(|r| r.decode().map_err(|e| e.to_string()))
        {
            Ok(decoded) => decoded,
            Err(_) => {
                let raw = ImageReader::open(src_path)
                    .map_err(|e| format!("Failed to open '{src_path_str}': {e}"))?
                    .with_guessed_format()
                    .map_err(|e| format!("Failed to detect format '{src_path_str}': {e}"))?
                    .decode()
                    .map_err(|e| format!("Failed to decode '{src_path_str}': {e}"))?;
                apply_orientation(raw, read_exif_orientation(src_path))
            }
        }
    } else {
        let raw = ImageReader::open(src_path)
            .map_err(|e| format!("Failed to open '{src_path_str}': {e}"))?
            .with_guessed_format()
            .map_err(|e| format!("Failed to detect format '{src_path_str}': {e}"))?
            .decode()
            .map_err(|e| format!("Failed to decode '{src_path_str}': {e}"))?;
        apply_orientation(raw, read_exif_orientation(src_path))
    };

    let tiny_gray = img.resize_exact(9, 8, FilterType::Triangle).to_luma8();

    let mut hash = 0u64;
    for y in 0..8u32 {
        for x in 0..8u32 {
            let left = tiny_gray.get_pixel(x, y)[0];
            let right = tiny_gray.get_pixel(x + 1, y)[0];
            if left > right {
                let bit_index = y * 8 + x;
                hash |= 1u64 << bit_index;
            }
        }
    }

    Ok(hash)
}

/// Convert civil date (YYYY-MM-DD) to days since 1970-01-01 (Howard Hinnant algorithm).
fn days_from_civil(year: i64, month: u32, day: u32) -> i64 {
    let y = year - if month <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = month as u64;
    let d = day as u64;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + (doe as i64) - 719468
}

/// Parse EXIF datetime string ("YYYY:MM:DD HH:MM:SS" or "YYYY-MM-DD HH:MM:SS") into UNIX seconds.
fn parse_datetime_to_epoch_secs(raw: &str) -> Option<u64> {
    let nums: Vec<u64> = raw
        .split(|c: char| !c.is_ascii_digit())
        .filter(|s| !s.is_empty())
        .take(6)
        .filter_map(|s| s.parse::<u64>().ok())
        .collect();

    if nums.len() < 6 {
        return None;
    }

    let (year, month, day, hour, minute, second) = (
        nums[0] as i64,
        nums[1] as u32,
        nums[2] as u32,
        nums[3],
        nums[4],
        nums[5],
    );

    if !(1..=12).contains(&month)
        || !(1..=31).contains(&day)
        || hour > 23
        || minute > 59
        || second > 60
    {
        return None;
    }

    let days = days_from_civil(year, month, day);
    if days < 0 {
        return None;
    }

    Some((days as u64) * 86_400 + hour * 3_600 + minute * 60 + second)
}

fn read_photo_timestamp(path: &Path) -> (u64, bool) {
    if let Ok(file) = File::open(path) {
        let mut reader = BufReader::new(file);
        if let Ok(exif_data) = Reader::new().read_from_container(&mut reader) {
            if let Some(field) = exif_data.get_field(Tag::DateTimeOriginal, In::PRIMARY) {
                let raw_str = if let Value::Ascii(ref vecs) = field.value {
                    vecs.iter()
                        .filter_map(|b| std::str::from_utf8(b).ok())
                        .map(|s| s.trim_matches('\0').trim())
                        .find(|s| !s.is_empty())
                        .map(|s| s.to_string())
                } else {
                    Some(
                        field
                            .display_value()
                            .to_string()
                            .trim_matches('"')
                            .trim()
                            .to_string(),
                    )
                };

                if let Some(s) = raw_str {
                    if let Some(epoch) = parse_datetime_to_epoch_secs(&s) {
                        return (epoch, true);
                    }
                }
            }
        }
    }

    let fallback = fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);

    (fallback, false)
}

fn build_burst_group(
    group_id: usize,
    items: Vec<PhotoFingerprint>,
    cache_root: Option<&Path>,
) -> BurstGroup {
    let mut scores = HashMap::with_capacity(items.len());
    let mut paths = Vec::with_capacity(items.len());
    let mut best_shot_path: Option<String> = None;
    let mut best_score = f64::NEG_INFINITY;

    for item in items {
        let score = compute_sharpness_sync(cache_root, &item.path).unwrap_or(0.0);
        if score > best_score {
            best_score = score;
            best_shot_path = Some(item.path.clone());
        }
        scores.insert(item.path.clone(), score);
        paths.push(item.path);
    }

    BurstGroup {
        group_id,
        paths,
        best_shot_path,
        scores,
    }
}

#[tauri::command]
pub async fn detect_bursts(
    app: AppHandle,
    paths: Vec<String>,
    max_gap_seconds: u64,
    similarity_threshold: u32,
) -> Result<Vec<BurstGroup>, String> {
    if paths.len() < 2 {
        return Ok(Vec::new());
    }

    let cache_root = cache_root_dir(&app).ok();

    tokio::task::spawn_blocking(move || {
        let total = paths.len();
        let mut fingerprints = Vec::with_capacity(total);

        for (idx, path_str) in paths.into_iter().enumerate() {
            let _ = app.emit(
                "burst-progress",
                BurstProgressPayload {
                    current: idx + 1,
                    total,
                },
            );

            let path = Path::new(&path_str);
            if !path.exists() {
                continue;
            }

            let Ok(dhash) = compute_dhash(cache_root.as_deref(), &path_str) else {
                continue;
            };
            let (timestamp, has_exif_time) = read_photo_timestamp(path);

            fingerprints.push(PhotoFingerprint {
                path: path_str,
                timestamp,
                has_exif_time,
                dhash,
            });
        }

        if fingerprints.len() < 2 {
            return Ok(Vec::new());
        }

        fingerprints.sort_by(|a, b| {
            a.timestamp
                .cmp(&b.timestamp)
                .then_with(|| a.path.cmp(&b.path))
        });

        let mut raw_groups: Vec<Vec<PhotoFingerprint>> = Vec::new();
        let mut current_group: Vec<PhotoFingerprint> = Vec::new();

        for item in fingerprints {
            if let Some(prev) = current_group.last() {
                let time_gap = item.timestamp.abs_diff(prev.timestamp);
                let dist = hamming_distance(prev.dhash, item.dhash);

                let close_in_time_and_scene = (item.has_exif_time || prev.has_exif_time
                    || (item.timestamp > 0 && prev.timestamp > 0))
                    && time_gap <= max_gap_seconds
                    && dist <= similarity_threshold.saturating_add(6);

                let visually_near_identical = dist <= similarity_threshold;

                if close_in_time_and_scene || visually_near_identical {
                    current_group.push(item);
                    continue;
                }
            }

            if current_group.len() >= 2 {
                raw_groups.push(std::mem::take(&mut current_group));
            } else {
                current_group.clear();
            }
            current_group.push(item);
        }

        if current_group.len() >= 2 {
            raw_groups.push(current_group);
        }

        let mut groups = Vec::with_capacity(raw_groups.len());
        for (idx, group_items) in raw_groups.into_iter().enumerate() {
            groups.push(build_burst_group(
                idx + 1,
                group_items,
                cache_root.as_deref(),
            ));
        }

        Ok(groups)
    })
    .await
    .map_err(|e| format!("Burst detection task failed: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hamming_distance_counts_differing_bits_accurately() {
        assert_eq!(hamming_distance(0b1010, 0b1010), 0);
        assert_eq!(hamming_distance(0b1010, 0b0101), 4);
        assert_eq!(hamming_distance(0, u64::MAX), 64);
    }

    #[test]
    fn parse_datetime_supports_exif_colon_and_dash_formats() {
        let t1 = parse_datetime_to_epoch_secs("2026:12:26 11:30:00").unwrap();
        let t2 = parse_datetime_to_epoch_secs("2026-12-26 11:30:02").unwrap();
        assert_eq!(t2 - t1, 2);
    }
}
