mod commands;

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            commands::scan::scan_photos,
            commands::batch::check_same_drive,
            commands::batch::execute_batch,
            commands::thumbnail::get_preview,
            commands::thumbnail::prefetch_previews,
            commands::thumbnail::clear_cache,
            commands::exif_info::get_photo_exif,
            commands::session::save_session,
            commands::session::load_session,
            commands::session::delete_session,
            commands::session::get_cache_size,
            commands::analysis::analyze_photo,
            commands::analysis::batch_analyze_blur,
            commands::burst::detect_bursts,
            commands::lut::import_lut,
            commands::lut::list_luts,
            commands::lut::delete_lut,
            commands::lut::load_lut_data,
            commands::export::export_photos
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
