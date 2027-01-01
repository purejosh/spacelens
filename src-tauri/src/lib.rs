use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

use spacelens_core::archive::{
    self, ArchiveProgress, ArchiveTarget, ArchivedItem, RestoreConflictMode, RestoreResponse,
};
use spacelens_core::models::{DriveInfo, ScanProgress, ScanResult};
use spacelens_core::trash::DeleteItemResult;

struct ScanState {
    active_cancel: Mutex<Option<Arc<AtomicBool>>>,
}

struct ArchiveState {
    db_path: PathBuf,
}

#[tauri::command]
fn get_platform() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    }
}

#[tauri::command]
async fn get_admin_status() -> bool {
    tauri::async_runtime::spawn_blocking(spacelens_core::drives::is_elevated)
        .await
        .unwrap_or(false)
}

#[tauri::command]
async fn get_system_accent_color() -> Option<String> {
    tauri::async_runtime::spawn_blocking(spacelens_core::theme::get_system_accent_color)
        .await
        .ok()
        .flatten()
}

#[tauri::command]
async fn list_drives() -> Vec<DriveInfo> {
    tauri::async_runtime::spawn_blocking(spacelens_core::drives::list_drives)
        .await
        .unwrap_or_default()
}

#[tauri::command]
fn cancel_scan(state: State<'_, ScanState>) {
    if let Ok(guard) = state.active_cancel.lock() {
        if let Some(flag) = guard.as_ref() {
            flag.store(true, Ordering::Relaxed);
        }
    }
}

#[tauri::command]
async fn scan_drive(
    app: AppHandle,
    state: State<'_, ScanState>,
    drive: DriveInfo,
) -> Result<ScanResult, String> {
    // Cancel any previous in-flight scan before starting a new one.
    let cancel = Arc::new(AtomicBool::new(false));
    {
        if let Ok(mut guard) = state.active_cancel.lock() {
            if let Some(prev) = guard.take() {
                prev.store(true, Ordering::Relaxed);
            }
            *guard = Some(Arc::clone(&cancel));
        }
    }

    let cancel_worker = Arc::clone(&cancel);
    let app_progress = app.clone();
    let app_partial = app.clone();

    let result = tauri::async_runtime::spawn_blocking(move || {
        spacelens_core::scan_drive_streaming(
            drive,
            &cancel_worker,
            |progress: ScanProgress| {
                let _ = app_progress.emit("scan-progress", &progress);
            },
            |partial: ScanResult| {
                let _ = app_partial.emit("scan-partial", &partial);
            },
        )
    })
    .await
    .map_err(|e| format!("Scan task panicked: {e}"))?;

    // Clear active token only if it still belongs to this scan.
    if let Ok(mut guard) = state.active_cancel.lock() {
        if let Some(current) = guard.as_ref() {
            if Arc::ptr_eq(current, &cancel) {
                guard.take();
            }
        }
    }

    result
}

#[tauri::command]
async fn trash_items(paths: Vec<String>) -> Vec<DeleteItemResult> {
    tauri::async_runtime::spawn_blocking(move || spacelens_core::trash::trash_items(paths))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn permanently_delete_items(paths: Vec<String>) -> Vec<DeleteItemResult> {
    tauri::async_runtime::spawn_blocking(move || {
        spacelens_core::trash::permanently_delete_items(paths)
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
async fn list_archive_targets(state: State<'_, ArchiveState>) -> Result<Vec<ArchiveTarget>, String> {
    let db = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || archive::list_targets(&db))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn add_archive_target(
    state: State<'_, ArchiveState>,
    label: String,
    root_path: String,
) -> Result<ArchiveTarget, String> {
    let db = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || archive::add_target(&db, &label, &root_path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn update_archive_target(
    state: State<'_, ArchiveState>,
    id: String,
    label: String,
    root_path: String,
) -> Result<ArchiveTarget, String> {
    let db = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || archive::update_target(&db, &id, &label, &root_path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn remove_archive_target(
    state: State<'_, ArchiveState>,
    id: String,
) -> Result<(), String> {
    let db = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || archive::remove_target(&db, &id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_archived_items(state: State<'_, ArchiveState>) -> Result<Vec<ArchivedItem>, String> {
    let db = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || archive::list_archived_items(&db))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn refresh_archive_health(state: State<'_, ArchiveState>) -> Result<Vec<ArchivedItem>, String> {
    let db = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || archive::refresh_archive_health(&db))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn archive_item(
    app: AppHandle,
    state: State<'_, ArchiveState>,
    source_path: String,
    target_root_id: String,
) -> Result<ArchivedItem, String> {
    let db = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        archive::archive_item(&db, &source_path, &target_root_id, |progress: ArchiveProgress| {
            let _ = app.emit("archive-progress", &progress);
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn restore_item(
    app: AppHandle,
    state: State<'_, ArchiveState>,
    item_id: String,
    conflict_mode: RestoreConflictMode,
    custom_dest_dir: Option<String>,
) -> Result<RestoreResponse, String> {
    let db = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        archive::restore_item(
            &db,
            &item_id,
            conflict_mode,
            custom_dest_dir.as_deref(),
            |progress: ArchiveProgress| {
                let _ = app.emit("archive-progress", &progress);
            },
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn break_archive_association(
    state: State<'_, ArchiveState>,
    item_id: String,
) -> Result<(), String> {
    let db = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || archive::break_association(&db, &item_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn reveal_in_explorer(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer.exe")
            .args(["/select,", &path])
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .args(["-R", &path])
            .spawn()
            .map_err(|e| format!("Failed to open Finder: {e}"))?;
        return Ok(());
    }
    #[cfg(target_os = "linux")]
    {
        let target = std::path::Path::new(&path)
            .parent()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or(path);
        Command::new("xdg-open")
            .arg(target)
            .spawn()
            .map_err(|e| format!("Failed to open file manager: {e}"))?;
        Ok(())
    }
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("Only http/https links are allowed".into());
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", &url])
            .spawn()
            .map_err(|e| format!("Failed to open URL: {e}"))?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&url)
            .spawn()
            .map_err(|e| format!("Failed to open URL: {e}"))?;
        return Ok(());
    }
    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open")
            .arg(&url)
            .spawn()
            .map_err(|e| format!("Failed to open URL: {e}"))?;
        Ok(())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(ScanState {
            active_cancel: Mutex::new(None),
        })
        .manage(ArchiveState {
            db_path: archive::default_db_path(),
        })
        .setup(|app| {
            let handle = app.handle().clone();
            std::thread::Builder::new()
                .name("spacelens-drive-watcher".into())
                .spawn(move || {
                    let mut last_sig = spacelens_core::drives::drive_watch_signature();
                    loop {
                        std::thread::sleep(std::time::Duration::from_millis(1000));
                        let sig = spacelens_core::drives::drive_watch_signature();
                        if sig != last_sig {
                            // Debounce bursty USB arrival/removal events so volume labels settle.
                            std::thread::sleep(std::time::Duration::from_millis(350));
                            last_sig = spacelens_core::drives::drive_watch_signature();
                            let _ = handle.emit("drives-changed", ());
                        }
                    }
                })
                .ok();
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_platform,
            get_admin_status,
            get_system_accent_color,
            list_drives,
            cancel_scan,
            scan_drive,
            trash_items,
            permanently_delete_items,
            list_archive_targets,
            add_archive_target,
            update_archive_target,
            remove_archive_target,
            list_archived_items,
            refresh_archive_health,
            archive_item,
            restore_item,
            break_archive_association,
            reveal_in_explorer,
            open_external_url,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SpaceLens");
}
