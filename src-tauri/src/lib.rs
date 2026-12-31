use std::process::Command;
use tauri::{AppHandle, Emitter};

use canopy_core::models::{DriveInfo, ScanProgress, ScanResult};

#[tauri::command]
fn get_admin_status() -> bool {
    canopy_core::drives::is_elevated()
}

#[tauri::command]
fn list_drives() -> Vec<DriveInfo> {
    canopy_core::drives::list_drives()
}

#[tauri::command]
async fn scan_drive(app: AppHandle, drive: DriveInfo) -> Result<ScanResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        canopy_core::scan_drive(drive, |progress: ScanProgress| {
            let _ = app.emit("scan-progress", &progress);
        })
    })
    .await
    .map_err(|e| format!("Scan task panicked: {e}"))?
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
        .invoke_handler(tauri::generate_handler![
            get_admin_status,
            list_drives,
            scan_drive,
            reveal_in_explorer,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Canopy");
}
