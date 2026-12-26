use serde::Serialize;
use std::cmp::Ordering;
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

const SUPPORTED_EXTENSIONS: [&str; 5] = ["jpg", "jpeg", "png", "webp", "bmp"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoItem {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub modified_at: u64,
    pub extension: String,
}

fn is_supported_image(path: &Path) -> Option<String> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    if SUPPORTED_EXTENSIONS.contains(&ext.as_str()) {
        Some(ext)
    } else {
        None
    }
}

fn collect_photos(dir: &Path, recursive: bool, out: &mut Vec<PhotoItem>) -> Result<(), String> {
    let entries = fs::read_dir(dir)
        .map_err(|e| format!("Failed to read directory '{}': {}", dir.display(), e))?;

    for entry in entries {
        let entry = match entry {
            Ok(e) => e,
            Err(_) => continue,
        };
        let path = entry.path();

        if path.is_dir() {
            if recursive {
                collect_photos(&path, true, out)?;
            }
            continue;
        }

        if !path.is_file() {
            continue;
        }

        let Some(extension) = is_supported_image(&path) else {
            continue;
        };

        let metadata = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };

        let size = metadata.len();
        let modified_at = metadata
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        let name = entry.file_name().to_string_lossy().into_owned();
        let path_str = path.to_string_lossy().into_owned();

        out.push(PhotoItem {
            path: path_str,
            name,
            size,
            modified_at,
            extension,
        });
    }

    Ok(())
}

/// Natural/alphabetical comparison so `IMG_2.jpg` sorts before `IMG_10.jpg`.
fn natural_cmp(a: &str, b: &str) -> Ordering {
    let mut a_chars = a.chars().peekable();
    let mut b_chars = b.chars().peekable();

    while let (Some(&ac), Some(&bc)) = (a_chars.peek(), b_chars.peek()) {
        if ac.is_ascii_digit() && bc.is_ascii_digit() {
            let mut a_num = String::new();
            while let Some(&c) = a_chars.peek() {
                if c.is_ascii_digit() {
                    a_num.push(c);
                    a_chars.next();
                } else {
                    break;
                }
            }

            let mut b_num = String::new();
            while let Some(&c) = b_chars.peek() {
                if c.is_ascii_digit() {
                    b_num.push(c);
                    b_chars.next();
                } else {
                    break;
                }
            }

            let a_trimmed = a_num.trim_start_matches('0');
            let b_trimmed = b_num.trim_start_matches('0');

            match a_trimmed.len().cmp(&b_trimmed.len()) {
                Ordering::Equal => match a_trimmed.cmp(b_trimmed) {
                    Ordering::Equal => match a_num.len().cmp(&b_num.len()) {
                        Ordering::Equal => continue,
                        other => return other,
                    },
                    other => return other,
                },
                other => return other,
            }
        } else {
            let ac_lower = ac.to_ascii_lowercase();
            let bc_lower = bc.to_ascii_lowercase();
            match ac_lower.cmp(&bc_lower) {
                Ordering::Equal => {
                    a_chars.next();
                    b_chars.next();
                }
                other => return other,
            }
        }
    }

    a_chars.peek().is_some().cmp(&b_chars.peek().is_some())
}

#[tauri::command]
pub async fn scan_photos(folder_path: String, recursive: bool) -> Result<Vec<PhotoItem>, String> {
    tokio::task::spawn_blocking(move || {
        let root = Path::new(&folder_path);
        if !root.exists() {
            return Err(format!("Folder does not exist: {folder_path}"));
        }
        if !root.is_dir() {
            return Err(format!("Path is not a directory: {folder_path}"));
        }

        let mut items = Vec::new();
        collect_photos(root, recursive, &mut items)?;
        items.sort_by(|a, b| natural_cmp(&a.name, &b.name).then_with(|| a.path.cmp(&b.path)));
        Ok(items)
    })
    .await
    .map_err(|e| format!("Scan task failed: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::File;
    use tempfile::tempdir;

    #[test]
    fn scan_photos_filters_valid_extensions_and_ignores_non_images() {
        let dir = tempdir().expect("create temp dir");
        let root = dir.path();

        File::create(root.join("IMG_10.jpg")).unwrap();
        File::create(root.join("IMG_2.JPG")).unwrap();
        File::create(root.join("cover.png")).unwrap();
        File::create(root.join("banner.WebP")).unwrap();
        File::create(root.join("raw.bmp")).unwrap();
        File::create(root.join("notes.txt")).unwrap();
        File::create(root.join("manual.pdf")).unwrap();

        let sub = root.join("nested");
        fs::create_dir_all(&sub).unwrap();
        File::create(sub.join("sub_photo.jpeg")).unwrap();
        File::create(sub.join("ignore.doc")).unwrap();

        let rt = tokio::runtime::Runtime::new().unwrap();

        // Non-recursive scan
        let non_recursive = rt
            .block_on(scan_photos(root.to_string_lossy().into_owned(), false))
            .expect("scan_photos non-recursive");

        let names: Vec<&str> = non_recursive.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(
            names,
            vec!["banner.WebP", "cover.png", "IMG_2.JPG", "IMG_10.jpg", "raw.bmp"]
        );

        // Recursive scan includes nested valid image only
        let recursive = rt
            .block_on(scan_photos(root.to_string_lossy().into_owned(), true))
            .expect("scan_photos recursive");

        let rec_names: Vec<&str> = recursive.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(
            rec_names,
            vec![
                "banner.WebP",
                "cover.png",
                "IMG_2.JPG",
                "IMG_10.jpg",
                "raw.bmp",
                "sub_photo.jpeg"
            ]
        );
    }
}
