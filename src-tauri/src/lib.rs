use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

use spacelens_core::models::{DriveInfo, ScanProgress, ScanResult};
use spacelens_core::trash::DeleteItemResult;

struct ScanState {
    active_cancel: Mutex<Option<Arc<AtomicBool>>>,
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(ScanState {
            active_cancel: Mutex::new(None),
        })
        .invoke_handler(tauri::generate_handler![
            get_admin_status,
            get_system_accent_color,
            list_drives,
            cancel_scan,
            scan_drive,
            trash_items,
            permanently_delete_items,
            reveal_in_explorer,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SpaceLens");
}
