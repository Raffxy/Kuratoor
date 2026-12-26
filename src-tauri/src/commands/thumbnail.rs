use exif::{In, Reader, Tag};
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, ImageReader};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::BufWriter;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Manager};
use tokio::sync::Semaphore;

const CACHE_ROOT_DIR: &str = "kuratoor_cache";
const THUMB_SUBDIR: &str = "thumb";
const PREVIEW_SUBDIR: &str = "preview";

const THUMB_MAX_SIDE: u32 = 280;
const THUMB_JPEG_QUALITY: u8 = 75;

const PREVIEW_MAX_SIDE: u32 = 1600;
const PREVIEW_JPEG_QUALITY: u8 = 85;

static THUMB_SEMAPHORE: Semaphore = Semaphore::const_new(2);
static PREVIEW_SEMAPHORE: Semaphore = Semaphore::const_new(2);
static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Clone, Copy)]
enum PreviewMode {
    Thumb,
    Preview,
}

impl PreviewMode {
    fn from_str(mode: &str) -> Result<Self, String> {
        match mode {
            "thumb" => Ok(Self::Thumb),
            "preview" => Ok(Self::Preview),
            _ => Err(format!(
                "Invalid preview mode '{mode}': expected 'thumb' or 'preview'"
            )),
        }
    }

    fn subdir(self) -> &'static str {
        match self {
            Self::Thumb => THUMB_SUBDIR,
            Self::Preview => PREVIEW_SUBDIR,
        }
    }

    fn max_side(self) -> u32 {
        match self {
            Self::Thumb => THUMB_MAX_SIDE,
            Self::Preview => PREVIEW_MAX_SIDE,
        }
    }

    fn quality(self) -> u8 {
        match self {
            Self::Thumb => THUMB_JPEG_QUALITY,
            Self::Preview => PREVIEW_JPEG_QUALITY,
        }
    }

    fn semaphore(self) -> &'static Semaphore {
        match self {
            Self::Thumb => &THUMB_SEMAPHORE,
            Self::Preview => &PREVIEW_SEMAPHORE,
        }
    }
}

pub(crate) fn cache_root_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("Failed to resolve app cache directory: {e}"))?;
    Ok(base.join(CACHE_ROOT_DIR))
}

fn cache_key_for_file(path: &str) -> Option<String> {
    let metadata = fs::metadata(path).ok()?;
    let size = metadata.len();
    let modified_ms = metadata
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0);
    Some(build_cache_key(path, modified_ms, size))
}

/// Returns existing `preview` (1600px) cache file if already generated on disk.
pub(crate) fn find_cached_preview(cache_root: &Path, src_path: &str) -> Option<PathBuf> {
    let key = cache_key_for_file(src_path)?;
    let preview_path = cache_root.join(PREVIEW_SUBDIR).join(format!("v2_{key}.jpg"));
    if preview_path.exists() {
        Some(preview_path)
    } else {
        None
    }
}

/// Returns existing `thumb` (280px) or `preview` (1600px) cache file if available on disk.
pub(crate) fn find_cached_thumb_or_preview(cache_root: &Path, src_path: &str) -> Option<PathBuf> {
    let key = cache_key_for_file(src_path)?;
    let thumb_path = cache_root.join(THUMB_SUBDIR).join(format!("v2_{key}.jpg"));
    if thumb_path.exists() {
        return Some(thumb_path);
    }
    let preview_path = cache_root.join(PREVIEW_SUBDIR).join(format!("v2_{key}.jpg"));
    if preview_path.exists() {
        return Some(preview_path);
    }
    None
}

fn build_cache_key(path: &str, modified_ms: u128, size: u64) -> String {
    let mut hasher = Sha256::new();
    hasher.update(path.as_bytes());
    hasher.update(b"|");
    hasher.update(modified_ms.to_le_bytes());
    hasher.update(b"|");
    hasher.update(size.to_le_bytes());
    let digest = hasher.finalize();

    let mut hex = String::with_capacity(digest.len() * 2);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{byte:02x}");
    }
    hex
}

pub(crate) fn read_exif_orientation(path: &Path) -> u32 {
    let Ok(file) = File::open(path) else {
        return 1;
    };
    let mut bufreader = std::io::BufReader::new(file);
    let Ok(exif_data) = Reader::new().read_from_container(&mut bufreader) else {
        return 1;
    };
    exif_data
        .get_field(Tag::Orientation, In::PRIMARY)
        .and_then(|field| field.value.get_uint(0))
        .unwrap_or(1)
}

pub(crate) fn apply_orientation(img: DynamicImage, orientation: u32) -> DynamicImage {
    match orientation {
        2 => img.fliph(),
        3 => img.rotate180(),
        4 => img.flipv(),
        5 => img.rotate90().fliph(),
        6 => img.rotate90(),
        7 => img.rotate270().fliph(),
        8 => img.rotate270(),
        _ => img,
    }
}

fn generate_cache_blocking(
    src_path_str: &str,
    cache_path: &Path,
    mode: PreviewMode,
) -> Result<String, String> {
    // Double-check after acquiring semaphore in case an earlier task just finished it.
    if cache_path.exists() {
        return Ok(cache_path.to_string_lossy().into_owned());
    }

    let src_path = Path::new(src_path_str);
    let max_side = mode.max_side();
    let orientation = read_exif_orientation(src_path);

    // Only skip full decode via header dimensions when orientation is already upright (1).
    if orientation == 1 {
        if let Ok(reader) = ImageReader::open(src_path).and_then(|r| r.with_guessed_format()) {
            if let Ok((w, h)) = reader.into_dimensions() {
                if w.max(h) <= max_side {
                    return Ok(src_path_str.to_string());
                }
            }
        }
    }

    let img = ImageReader::open(src_path)
        .map_err(|e| format!("Failed to open image '{src_path_str}': {e}"))?
        .with_guessed_format()
        .map_err(|e| format!("Failed to detect format for '{src_path_str}': {e}"))?
        .decode()
        .map_err(|e| format!("Failed to decode image '{src_path_str}': {e}"))?;

    // Apply EXIF orientation BEFORE checking size or resizing so rotated images are saved upright.
    let oriented = apply_orientation(img, orientation);

    if orientation == 1 && oriented.width().max(oriented.height()) <= max_side {
        return Ok(src_path_str.to_string());
    }

    let processed = if oriented.width().max(oriented.height()) > max_side {
        oriented.resize(max_side, max_side, FilterType::Triangle)
    } else {
        oriented
    };
    let rgb = processed.to_rgb8();

    if let Some(parent) = cache_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create cache directory '{}': {e}", parent.display()))?;
    }

    let tmp_id = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let tmp_path = cache_path.with_extension(format!("tmp.{tmp_id}.jpg"));

    {
        let out_file = File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temp cache file '{}': {e}", tmp_path.display()))?;
        let mut writer = BufWriter::new(out_file);
        let encoder = JpegEncoder::new_with_quality(&mut writer, mode.quality());
        rgb.write_with_encoder(encoder)
            .map_err(|e| format!("Failed to encode JPEG cache for '{src_path_str}': {e}"))?;
    }

    if let Err(err) = fs::rename(&tmp_path, cache_path) {
        let _ = fs::remove_file(&tmp_path);
        if cache_path.exists() {
            return Ok(cache_path.to_string_lossy().into_owned());
        }
        return Err(format!(
            "Failed to finalize cache file '{}': {err}",
            cache_path.display()
        ));
    }

    Ok(cache_path.to_string_lossy().into_owned())
}

async fn resolve_preview(app: AppHandle, path: String, mode: PreviewMode) -> Result<String, String> {
    let metadata = fs::metadata(&path)
        .map_err(|e| format!("Failed to read metadata for '{path}': {e}"))?;

    let size = metadata.len();
    let modified_ms = metadata
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0);

    let cache_key = build_cache_key(&path, modified_ms, size);
    let cache_dir = cache_root_dir(&app)?.join(mode.subdir());
    let cache_path = cache_dir.join(format!("v2_{cache_key}.jpg"));

    if cache_path.exists() {
        return Ok(cache_path.to_string_lossy().into_owned());
    }

    let _permit = mode
        .semaphore()
        .acquire()
        .await
        .map_err(|e| format!("Cache semaphore closed: {e}"))?;

    tokio::task::spawn_blocking(move || generate_cache_blocking(&path, &cache_path, mode))
        .await
        .map_err(|e| format!("Cache task failed: {e}"))?
}

#[tauri::command]
pub async fn get_preview(app: AppHandle, path: String, mode: String) -> Result<String, String> {
    let parsed_mode = PreviewMode::from_str(&mode)?;
    resolve_preview(app, path, parsed_mode).await
}

#[tauri::command]
pub async fn prefetch_previews(app: AppHandle, paths: Vec<String>) -> Result<(), String> {
    for path in paths {
        let app_handle = app.clone();
        tauri::async_runtime::spawn(async move {
            let _ = resolve_preview(app_handle, path, PreviewMode::Preview).await;
        });
    }
    Ok(())
}

#[tauri::command]
pub async fn clear_cache(app: AppHandle) -> Result<(), String> {
    let root = cache_root_dir(&app)?;
    tokio::task::spawn_blocking(move || {
        if root.exists() {
            fs::remove_dir_all(&root)
                .map_err(|e| format!("Failed to clear cache directory '{}': {e}", root.display()))?;
        }
        fs::create_dir_all(root.join(THUMB_SUBDIR))
            .map_err(|e| format!("Failed to recreate thumb cache directory: {e}"))?;
        fs::create_dir_all(root.join(PREVIEW_SUBDIR))
            .map_err(|e| format!("Failed to recreate preview cache directory: {e}"))?;
        Ok(())
    })
    .await
    .map_err(|e| format!("Clear cache task failed: {e}"))?
}
