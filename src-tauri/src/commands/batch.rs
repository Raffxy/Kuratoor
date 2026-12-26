use serde::{Deserialize, Serialize};
use std::ffi::OsStr;
use std::fs;
use std::path::{Component, Path, PathBuf, Prefix};
use tauri::Emitter;

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum SortAction {
    #[serde(rename_all = "camelCase")]
    Move {
        source: String,
        #[serde(alias = "dest_dir")]
        dest_dir: String,
    },
    Trash {
        source: String,
    },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressPayload {
    pub current: usize,
    pub total: usize,
    pub current_file: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchResult {
    pub succeeded: usize,
    pub failed: Vec<(String, String)>,
}

#[derive(Debug, PartialEq, Eq)]
enum DriveKey {
    Disk(u8),
    Unc(String, String),
    Other(String),
}

fn extract_drive_key(path_str: &str) -> Option<DriveKey> {
    let path = Path::new(path_str);
    if let Some(Component::Prefix(prefix_comp)) = path.components().next() {
        return Some(match prefix_comp.kind() {
            Prefix::Disk(letter) | Prefix::VerbatimDisk(letter) => {
                DriveKey::Disk(letter.to_ascii_uppercase())
            }
            Prefix::UNC(server, share) | Prefix::VerbatimUNC(server, share) => DriveKey::Unc(
                server.to_string_lossy().to_ascii_lowercase(),
                share.to_string_lossy().to_ascii_lowercase(),
            ),
            other => DriveKey::Other(format!("{other:?}")),
        });
    }

    // Fallback for relative paths: resolve against current working directory.
    let cwd = std::env::current_dir().ok()?;
    if let Some(Component::Prefix(prefix_comp)) = cwd.components().next() {
        return Some(match prefix_comp.kind() {
            Prefix::Disk(letter) | Prefix::VerbatimDisk(letter) => {
                DriveKey::Disk(letter.to_ascii_uppercase())
            }
            Prefix::UNC(server, share) | Prefix::VerbatimUNC(server, share) => DriveKey::Unc(
                server.to_string_lossy().to_ascii_lowercase(),
                share.to_string_lossy().to_ascii_lowercase(),
            ),
            other => DriveKey::Other(format!("{other:?}")),
        });
    }

    None
}

#[tauri::command]
pub fn check_same_drive(source_dir: String, dest_dir: String) -> bool {
    match (extract_drive_key(&source_dir), extract_drive_key(&dest_dir)) {
        (Some(a), Some(b)) => a == b,
        (None, None) => true,
        _ => false,
    }
}

fn unique_dest_path(dest_dir: &Path, file_name: &OsStr) -> PathBuf {
    let candidate = dest_dir.join(file_name);
    if !candidate.exists() {
        return candidate;
    }

    let name_path = Path::new(file_name);
    let stem = name_path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| file_name.to_string_lossy().into_owned());
    let ext = name_path
        .extension()
        .map(|e| e.to_string_lossy().into_owned());

    let mut counter: usize = 1;
    loop {
        let numbered_name = match &ext {
            Some(ext) => format!("{stem}_{counter}.{ext}"),
            None => format!("{stem}_{counter}"),
        };
        let next = dest_dir.join(numbered_name);
        if !next.exists() {
            return next;
        }
        counter += 1;
    }
}

fn move_file_safe(source: &str, dest_dir: &str) -> Result<(), String> {
    let src_path = Path::new(source);
    if !src_path.exists() {
        return Err(format!("Source file does not exist: {source}"));
    }

    let file_name = src_path
        .file_name()
        .ok_or_else(|| format!("Invalid source file name: {source}"))?;

    let dest_dir_path = Path::new(dest_dir);
    fs::create_dir_all(dest_dir_path)
        .map_err(|e| format!("Failed to create destination folder '{dest_dir}': {e}"))?;

    let dest_path = unique_dest_path(dest_dir_path, file_name);

    if fs::rename(src_path, &dest_path).is_ok() {
        return Ok(());
    }

    // Cross-partition fallback: copy then delete original.
    fs::copy(src_path, &dest_path)
        .map_err(|e| format!("Failed to copy '{source}' to '{}': {e}", dest_path.display()))?;

    if let Err(e) = fs::remove_file(src_path) {
        let _ = fs::remove_file(&dest_path);
        return Err(format!(
            "Copied to '{}' but failed to remove original '{source}': {e}",
            dest_path.display()
        ));
    }

    Ok(())
}

#[tauri::command]
pub async fn execute_batch(
    app: tauri::AppHandle,
    actions: Vec<SortAction>,
) -> Result<BatchResult, String> {
    tokio::task::spawn_blocking(move || {
        let total = actions.len();
        let mut succeeded = 0usize;
        let mut failed: Vec<(String, String)> = Vec::new();

        for (index, action) in actions.into_iter().enumerate() {
            let source_path = match &action {
                SortAction::Move { source, .. } => source.clone(),
                SortAction::Trash { source } => source.clone(),
            };

            let current_file = Path::new(&source_path)
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or(&source_path)
                .to_string();

            let _ = app.emit(
                "batch-progress",
                ProgressPayload {
                    current: index + 1,
                    total,
                    current_file,
                },
            );

            let outcome = match action {
                SortAction::Move { source, dest_dir } => move_file_safe(&source, &dest_dir),
                SortAction::Trash { source } => {
                    trash::delete(&source).map_err(|e| format!("Failed to trash '{source}': {e}"))
                }
            };

            match outcome {
                Ok(()) => succeeded += 1,
                Err(err) => failed.push((source_path, err)),
            }
        }

        BatchResult { succeeded, failed }
    })
    .await
    .map_err(|e| format!("Batch execution task failed: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn move_file_safe_creates_new_dest_folder_and_moves_file() {
        let root = tempdir().expect("create temp dir");
        let src_file = root.path().join("IMG_001.jpg");
        fs::write(&src_file, b"photo-bytes").unwrap();

        let new_dest_dir = root.path().join("01_Terpilih").join("2026");
        assert!(!new_dest_dir.exists());

        move_file_safe(
            &src_file.to_string_lossy(),
            &new_dest_dir.to_string_lossy(),
        )
        .expect("move_file_safe should succeed");

        assert!(!src_file.exists());
        let moved_file = new_dest_dir.join("IMG_001.jpg");
        assert!(moved_file.exists());
        assert_eq!(fs::read(moved_file).unwrap(), b"photo-bytes");
    }

    #[test]
    fn move_file_safe_adds_numeric_suffix_on_conflict_without_overwriting() {
        let root = tempdir().expect("create temp dir");
        let src_dir = root.path().join("src");
        let dest_dir = root.path().join("dest");
        fs::create_dir_all(&src_dir).unwrap();
        fs::create_dir_all(&dest_dir).unwrap();

        let existing = dest_dir.join("shot.jpg");
        fs::write(&existing, b"original-dest-content").unwrap();

        let src_first = src_dir.join("shot.jpg");
        fs::write(&src_first, b"incoming-1").unwrap();

        move_file_safe(
            &src_first.to_string_lossy(),
            &dest_dir.to_string_lossy(),
        )
        .expect("first conflict move should succeed");

        assert!(!src_first.exists());
        assert_eq!(fs::read(&existing).unwrap(), b"original-dest-content");
        let suffixed_1 = dest_dir.join("shot_1.jpg");
        assert!(suffixed_1.exists());
        assert_eq!(fs::read(&suffixed_1).unwrap(), b"incoming-1");

        // Second conflict produces _2
        let src_second = src_dir.join("shot.jpg");
        fs::write(&src_second, b"incoming-2").unwrap();

        move_file_safe(
            &src_second.to_string_lossy(),
            &dest_dir.to_string_lossy(),
        )
        .expect("second conflict move should succeed");

        let suffixed_2 = dest_dir.join("shot_2.jpg");
        assert!(suffixed_2.exists());
        assert_eq!(fs::read(&suffixed_2).unwrap(), b"incoming-2");
    }

    #[test]
    fn check_same_drive_detects_same_and_different_drives() {
        assert!(check_same_drive(
            r"C:\Users\Photos".to_string(),
            r"c:\Archive\2026".to_string()
        ));
        assert!(!check_same_drive(
            r"C:\Users\Photos".to_string(),
            r"D:\Backup\Photos".to_string()
        ));
        assert!(check_same_drive(
            r"\\Server\Share\FolderA".to_string(),
            r"\\server\share\FolderB".to_string()
        ));
        assert!(!check_same_drive(
            r"\\Server\ShareA\Photos".to_string(),
            r"\\Server\ShareB\Photos".to_string()
        ));
    }
}
