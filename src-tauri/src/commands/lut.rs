use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const LUTS_DIR_NAME: &str = "luts";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LutInfo {
    pub name: String,
    pub path: String,
    pub size: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LutData {
    pub size: usize,
    pub values: Vec<f32>,
}

fn luts_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
    Ok(base.join(LUTS_DIR_NAME))
}

/// Robust `.cube` 3D LUT parser supporting sizes up to 65 (e.g. 17, 32, 33, 64, 65),
/// custom `DOMAIN_MIN` / `DOMAIN_MAX` normalization, `TITLE`, comments, and empty lines.
pub(crate) fn parse_cube_file(path: &Path) -> Result<(Option<String>, LutData), String> {
    let content = fs::read_to_string(path)
        .map_err(|e| format!("Gagal membaca file LUT '{}': {e}", path.display()))?;

    let mut lut_size: Option<usize> = None;
    let mut title: Option<String> = None;
    let mut domain_min = [0.0f32, 0.0, 0.0];
    let mut domain_max = [1.0f32, 1.0, 1.0];
    let mut values: Vec<f32> = Vec::new();

    for (line_idx, raw_line) in content.lines().enumerate() {
        let trimmed = raw_line.split('#').next().unwrap_or("").trim();
        if trimmed.is_empty() {
            continue;
        }

        let upper = trimmed.to_ascii_uppercase();

        if upper.starts_with("TITLE") {
            let rest = trimmed[5..].trim().trim_matches('"').trim();
            if !rest.is_empty() {
                title = Some(rest.to_string());
            }
            continue;
        }

        if upper.starts_with("LUT_1D_SIZE") {
            return Err("Format LUT 1D tidak didukung; gunakan file 3D LUT (.cube).".to_string());
        }

        if upper.starts_with("LUT_3D_SIZE") {
            let parts: Vec<&str> = trimmed.split_whitespace().collect();
            if parts.len() < 2 {
                return Err(format!("LUT_3D_SIZE tidak valid pada baris {}", line_idx + 1));
            }
            let sz = parts[1]
                .parse::<usize>()
                .map_err(|_| format!("Nilai LUT_3D_SIZE tidak valid pada baris {}", line_idx + 1))?;
            if !(2..=129).contains(&sz) {
                return Err(format!(
                    "Ukuran LUT_3D_SIZE ({sz}) di luar batas wajar (didukung mis. 17, 33, 65)"
                ));
            }
            lut_size = Some(sz);
            values.reserve(sz * sz * sz * 3);
            continue;
        }

        if upper.starts_with("LUT_3D_INPUT_RANGE") {
            let parts: Vec<&str> = trimmed.split_whitespace().collect();
            if parts.len() >= 3 {
                if let (Ok(mn), Ok(mx)) = (parts[1].parse::<f32>(), parts[2].parse::<f32>()) {
                    domain_min = [mn, mn, mn];
                    domain_max = [mx, mx, mx];
                }
            }
            continue;
        }

        if upper.starts_with("DOMAIN_MIN") {
            let parts: Vec<&str> = trimmed.split_whitespace().collect();
            if parts.len() >= 4 {
                if let (Ok(r), Ok(g), Ok(b)) = (
                    parts[1].parse::<f32>(),
                    parts[2].parse::<f32>(),
                    parts[3].parse::<f32>(),
                ) {
                    domain_min = [r, g, b];
                }
            }
            continue;
        }

        if upper.starts_with("DOMAIN_MAX") {
            let parts: Vec<&str> = trimmed.split_whitespace().collect();
            if parts.len() >= 4 {
                if let (Ok(r), Ok(g), Ok(b)) = (
                    parts[1].parse::<f32>(),
                    parts[2].parse::<f32>(),
                    parts[3].parse::<f32>(),
                ) {
                    domain_max = [r, g, b];
                }
            }
            continue;
        }

        // Parse RGB float triplet
        let mut iter = trimmed.split_whitespace();
        let (Some(rs), Some(gs), Some(bs)) = (iter.next(), iter.next(), iter.next()) else {
            continue;
        };

        if let (Ok(r), Ok(g), Ok(b)) = (rs.parse::<f32>(), gs.parse::<f32>(), bs.parse::<f32>()) {
            values.push(r);
            values.push(g);
            values.push(b);
        }
    }

    let size = lut_size.ok_or_else(|| {
        format!(
            "Header LUT_3D_SIZE tidak ditemukan pada '{}'",
            path.display()
        )
    })?;

    let expected_floats = size * size * size * 3;
    if values.len() != expected_floats {
        return Err(format!(
            "Jumlah data RGB LUT tidak sesuai: ditemukan {} triplet, seharusnya {} ({size}^3)",
            values.len() / 3,
            size * size * size
        ));
    }

    // Normalize values into 0.0..1.0 respecting DOMAIN_MIN / DOMAIN_MAX
    let span = [
        (domain_max[0] - domain_min[0]).max(1e-6),
        (domain_max[1] - domain_min[1]).max(1e-6),
        (domain_max[2] - domain_min[2]).max(1e-6),
    ];

    for chunk in values.chunks_exact_mut(3) {
        chunk[0] = ((chunk[0] - domain_min[0]) / span[0]).clamp(0.0, 1.0);
        chunk[1] = ((chunk[1] - domain_min[1]) / span[1]).clamp(0.0, 1.0);
        chunk[2] = ((chunk[2] - domain_min[2]) / span[2]).clamp(0.0, 1.0);
    }

    Ok((title, LutData { size, values }))
}

fn read_lut_header_size_and_name(path: &Path) -> Result<LutInfo, String> {
    let (_title, data) = parse_cube_file(path)?;
    let fallback_name = path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "Custom LUT".to_string());

    Ok(LutInfo {
        name: fallback_name,
        path: path.to_string_lossy().into_owned(),
        size: data.size,
    })
}

fn unique_lut_dest(dir: &Path, stem: &str) -> PathBuf {
    let base = dir.join(format!("{stem}.cube"));
    if !base.exists() {
        return base;
    }
    let mut counter = 1usize;
    loop {
        let candidate = dir.join(format!("{stem}_{counter}.cube"));
        if !candidate.exists() {
            return candidate;
        }
        counter += 1;
    }
}

#[tauri::command]
pub async fn import_lut(app: AppHandle, source_path: String) -> Result<LutInfo, String> {
    let target_dir = luts_dir(&app)?;
    tokio::task::spawn_blocking(move || {
        let src = Path::new(&source_path);
        if !src.exists() {
            return Err(format!("File LUT tidak ditemukan: {source_path}"));
        }

        // Validate full .cube integrity before copying into app storage
        let (_title, parsed) = parse_cube_file(src)?;

        fs::create_dir_all(&target_dir).map_err(|e| {
            format!(
                "Gagal membuat direktori penyimpanan LUT '{}': {e}",
                target_dir.display()
            )
        })?;

        let stem = src
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| "LUT".to_string());

        let dest = unique_lut_dest(&target_dir, &stem);
        fs::copy(src, &dest)
            .map_err(|e| format!("Gagal menyalin file LUT ke '{}': {e}", dest.display()))?;

        let final_name = dest
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or(stem);

        Ok(LutInfo {
            name: final_name,
            path: dest.to_string_lossy().into_owned(),
            size: parsed.size,
        })
    })
    .await
    .map_err(|e| format!("Import LUT task failed: {e}"))?
}

#[tauri::command]
pub async fn list_luts(app: AppHandle) -> Result<Vec<LutInfo>, String> {
    let target_dir = luts_dir(&app)?;
    tokio::task::spawn_blocking(move || {
        if !target_dir.exists() {
            return Ok(Vec::new());
        }
        let entries = fs::read_dir(&target_dir)
            .map_err(|e| format!("Gagal membaca direktori LUT: {e}"))?;

        let mut list = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            let is_cube = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("cube"))
                .unwrap_or(false);
            if !is_cube || !path.is_file() {
                continue;
            }
            if let Ok(info) = read_lut_header_size_and_name(&path) {
                list.push(info);
            }
        }

        list.sort_by(|a, b| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()));
        Ok(list)
    })
    .await
    .map_err(|e| format!("List LUTs task failed: {e}"))?
}

#[tauri::command]
pub async fn delete_lut(app: AppHandle, lut_path: String) -> Result<(), String> {
    let allowed_dir = luts_dir(&app)?;
    tokio::task::spawn_blocking(move || {
        let target = Path::new(&lut_path);
        if !target.exists() {
            return Ok(());
        }
        // Safety check: only delete files inside the app's luts directory
        if let (Ok(canon_dir), Ok(canon_file)) = (allowed_dir.canonicalize(), target.canonicalize())
        {
            if !canon_file.starts_with(&canon_dir) {
                return Err("Path LUT berada di luar folder penyimpanan aplikasi.".to_string());
            }
        }
        fs::remove_file(target)
            .map_err(|e| format!("Gagal menghapus file LUT '{lut_path}': {e}"))?;
        Ok(())
    })
    .await
    .map_err(|e| format!("Delete LUT task failed: {e}"))?
}

#[tauri::command]
pub async fn load_lut_data(lut_path: String) -> Result<LutData, String> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&lut_path);
        let (_title, data) = parse_cube_file(path)?;
        Ok(data)
    })
    .await
    .map_err(|e| format!("Load LUT data task failed: {e}"))?
}
