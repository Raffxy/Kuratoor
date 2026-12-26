use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const SESSIONS_DIR_NAME: &str = "sessions";
const CACHE_ROOT_DIR: &str = "kuratoor_cache";

fn sessions_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
    Ok(base.join(SESSIONS_DIR_NAME))
}

fn cache_root_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("Failed to resolve app cache directory: {e}"))?;
    Ok(base.join(CACHE_ROOT_DIR))
}

fn hash_source_dir(source_dir: &str) -> String {
    let normalized = source_dir
        .trim()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase();

    let mut hasher = Sha256::new();
    hasher.update(normalized.as_bytes());
    let digest = hasher.finalize();

    let mut hex = String::with_capacity(digest.len() * 2);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{byte:02x}");
    }
    hex
}

fn session_file_path(app: &AppHandle, source_dir: &str) -> Result<PathBuf, String> {
    let dir = sessions_dir(app)?;
    let hash = hash_source_dir(source_dir);
    Ok(dir.join(format!("{hash}.json")))
}

fn compute_dir_size(path: &Path) -> u64 {
    if !path.exists() {
        return 0;
    }
    let Ok(entries) = fs::read_dir(path) else {
        return 0;
    };

    let mut total = 0u64;
    for entry in entries.flatten() {
        let entry_path = entry.path();
        if entry_path.is_dir() {
            total = total.saturating_add(compute_dir_size(&entry_path));
        } else if let Ok(meta) = entry.metadata() {
            total = total.saturating_add(meta.len());
        }
    }
    total
}

#[tauri::command]
pub async fn save_session(
    app: AppHandle,
    source_dir: String,
    session_json: String,
) -> Result<(), String> {
    let target = session_file_path(&app, &source_dir)?;
    tokio::task::spawn_blocking(move || {
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| {
                format!("Failed to create sessions directory '{}': {e}", parent.display())
            })?;
        }
        let tmp_path = target.with_extension("json.tmp");
        fs::write(&tmp_path, session_json.as_bytes()).map_err(|e| {
            format!("Failed to write temp session file '{}': {e}", tmp_path.display())
        })?;
        fs::rename(&tmp_path, &target).map_err(|e| {
            let _ = fs::remove_file(&tmp_path);
            format!("Failed to finalize session file '{}': {e}", target.display())
        })?;
        Ok(())
    })
    .await
    .map_err(|e| format!("Save session task failed: {e}"))?
}

#[tauri::command]
pub async fn load_session(app: AppHandle, source_dir: String) -> Result<Option<String>, String> {
    let target = session_file_path(&app, &source_dir)?;
    tokio::task::spawn_blocking(move || {
        if !target.exists() {
            return Ok(None);
        }
        let content = fs::read_to_string(&target)
            .map_err(|e| format!("Failed to read session file '{}': {e}", target.display()))?;
        Ok(Some(content))
    })
    .await
    .map_err(|e| format!("Load session task failed: {e}"))?
}

#[tauri::command]
pub async fn delete_session(app: AppHandle, source_dir: String) -> Result<(), String> {
    let target = session_file_path(&app, &source_dir)?;
    tokio::task::spawn_blocking(move || {
        if target.exists() {
            fs::remove_file(&target)
                .map_err(|e| format!("Failed to delete session file '{}': {e}", target.display()))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Delete session task failed: {e}"))?
}

#[tauri::command]
pub async fn get_cache_size(app: AppHandle) -> Result<u64, String> {
    let root = cache_root_dir(&app)?;
    tokio::task::spawn_blocking(move || compute_dir_size(&root))
        .await
        .map_err(|e| format!("Cache size calculation failed: {e}"))
}
