use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow,
};

use spacelens_core::archive::{
    self, ArchiveProgress, ArchiveTarget, ArchivedItem, BandwidthLimiter, RestoreConflictMode,
    RestoreResponse,
};
use spacelens_core::models::{DriveInfo, ScanProgress, ScanResult};
use spacelens_core::trash::DeleteItemResult;

struct ScanState {
    active_cancel: Mutex<Option<Arc<AtomicBool>>>,
}

struct TransferControl {
    cancel: AtomicBool,
    pause: AtomicBool,
}

impl TransferControl {
    fn new() -> Self {
        Self {
            cancel: AtomicBool::new(false),
            pause: AtomicBool::new(false),
        }
    }
}

struct ArchiveState {
    db_path: PathBuf,
    active_transfers: Arc<Mutex<HashMap<String, Arc<TransferControl>>>>,
    limiter: Arc<BandwidthLimiter>,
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
    let active_ids: Vec<String> = state
        .active_transfers
        .lock()
        .map(|m| m.keys().cloned().collect())
        .unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || {
        archive::refresh_archive_health_with_active(&db, &active_ids)
    })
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
    let ctrl = Arc::new(TransferControl::new());
    let registered_id: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));

    if let Ok(mut map) = state.active_transfers.lock() {
        map.insert(source_path.clone(), Arc::clone(&ctrl));
    }

    let ctrl_worker = Arc::clone(&ctrl);
    let limiter_worker = Arc::clone(&state.limiter);
    let transfers_ref = Arc::clone(&state.active_transfers);
    let reg_id_worker = Arc::clone(&registered_id);
    let app_emit = app.clone();
    let src_for_worker = source_path.clone();

    let result = tauri::async_runtime::spawn_blocking(move || {
        archive::archive_item_resumable_limited(
            &db,
            &src_for_worker,
            &target_root_id,
            &ctrl_worker.cancel,
            &ctrl_worker.pause,
            Some(&limiter_worker),
            |progress: ArchiveProgress| {
                if let Ok(mut id_guard) = reg_id_worker.lock() {
                    if id_guard.is_none() {
                        *id_guard = Some(progress.item_id.clone());
                        if let Ok(mut map) = transfers_ref.lock() {
                            map.insert(progress.item_id.clone(), Arc::clone(&ctrl_worker));
                        }
                    }
                }
                let _ = app_emit.emit("archive-progress", &progress);
            },
        )
    })
    .await
    .map_err(|e| e.to_string())?;

    if let Ok(mut map) = state.active_transfers.lock() {
        if map.get(&source_path).is_some_and(|c| Arc::ptr_eq(c, &ctrl)) {
            map.remove(&source_path);
        }
        if let Ok(guard) = registered_id.lock() {
            if let Some(id) = guard.as_ref() {
                if map.get(id).is_some_and(|c| Arc::ptr_eq(c, &ctrl)) {
                    map.remove(id);
                }
            }
        }
    }

    result
}

#[tauri::command]
async fn resume_archive_item(
    app: AppHandle,
    state: State<'_, ArchiveState>,
    item_id: String,
) -> Result<ArchivedItem, String> {
    let db = state.db_path.clone();
    let ctrl = Arc::new(TransferControl::new());
    if let Ok(mut map) = state.active_transfers.lock() {
        map.insert(item_id.clone(), Arc::clone(&ctrl));
    }

    let ctrl_worker = Arc::clone(&ctrl);
    let limiter_worker = Arc::clone(&state.limiter);
    let item_id_worker = item_id.clone();

    let result = tauri::async_runtime::spawn_blocking(move || {
        archive::resume_archive_item_limited(
            &db,
            &item_id_worker,
            &ctrl_worker.cancel,
            &ctrl_worker.pause,
            Some(&limiter_worker),
            |progress: ArchiveProgress| {
                let _ = app.emit("archive-progress", &progress);
            },
        )
    })
    .await
    .map_err(|e| e.to_string())?;

    if let Ok(mut map) = state.active_transfers.lock() {
        if map.get(&item_id).is_some_and(|c| Arc::ptr_eq(c, &ctrl)) {
            map.remove(&item_id);
        }
    }

    result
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
    let ctrl = Arc::new(TransferControl::new());
    if let Ok(mut map) = state.active_transfers.lock() {
        map.insert(item_id.clone(), Arc::clone(&ctrl));
    }

    let ctrl_worker = Arc::clone(&ctrl);
    let limiter_worker = Arc::clone(&state.limiter);
    let item_id_worker = item_id.clone();

    let result = tauri::async_runtime::spawn_blocking(move || {
        archive::restore_item_resumable_limited(
            &db,
            &item_id_worker,
            conflict_mode,
            custom_dest_dir.as_deref(),
            &ctrl_worker.cancel,
            &ctrl_worker.pause,
            Some(&limiter_worker),
            |progress: ArchiveProgress| {
                let _ = app.emit("archive-progress", &progress);
            },
        )
    })
    .await
    .map_err(|e| e.to_string())?;

    if let Ok(mut map) = state.active_transfers.lock() {
        if map.get(&item_id).is_some_and(|c| Arc::ptr_eq(c, &ctrl)) {
            map.remove(&item_id);
        }
    }

    result
}

#[tauri::command]
async fn discard_restore_partial(
    state: State<'_, ArchiveState>,
    item_id: String,
    custom_dest_dir: Option<String>,
) -> Result<(), String> {
    let db = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        archive::discard_restore_partial(&db, &item_id, custom_dest_dir.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn cancel_archive_transfer(state: State<'_, ArchiveState>, key: String) -> bool {
    if let Ok(map) = state.active_transfers.lock() {
        if let Some(ctrl) = map.get(&key) {
            ctrl.cancel.store(true, Ordering::Relaxed);
            return true;
        }
    }
    false
}

#[tauri::command]
fn pause_archive_transfer(state: State<'_, ArchiveState>, key: String) -> bool {
    if let Ok(map) = state.active_transfers.lock() {
        if let Some(ctrl) = map.get(&key) {
            ctrl.pause.store(true, Ordering::Relaxed);
            return true;
        }
    }
    false
}

#[tauri::command]
async fn discard_interrupted_archive(
    state: State<'_, ArchiveState>,
    item_id: String,
) -> Result<(), String> {
    let db = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || archive::discard_interrupted_archive(&db, &item_id))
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
async fn finalize_deleted_archive(
    state: State<'_, ArchiveState>,
    item_id: String,
) -> Result<(), String> {
    let db = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || archive::finalize_deleted_archive(&db, &item_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn reveal_in_explorer(path: String) -> Result<(), String> {
    let p = std::path::Path::new(&path);
    let fallback_dir = if p.exists() {
        None
    } else {
        let mut cur = p.parent();
        while let Some(dir) = cur {
            if dir.exists() {
                break;
            }
            cur = dir.parent();
        }
        cur.map(|d| d.to_string_lossy().into_owned())
    };
    #[cfg(target_os = "windows")]
    {
        if let Some(dir) = fallback_dir {
            Command::new("explorer.exe")
                .arg(&dir)
                .spawn()
                .map_err(|e| format!("Failed to open Explorer: {e}"))?;
        } else {
            Command::new("explorer.exe")
                .args(["/select,", &path])
                .spawn()
                .map_err(|e| format!("Failed to open Explorer: {e}"))?;
        }
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        if let Some(dir) = fallback_dir {
            Command::new("open")
                .arg(&dir)
                .spawn()
                .map_err(|e| format!("Failed to open Finder: {e}"))?;
        } else {
            Command::new("open")
                .args(["-R", &path])
                .spawn()
                .map_err(|e| format!("Failed to open Finder: {e}"))?;
        }
        return Ok(());
    }
    #[cfg(target_os = "linux")]
    {
        let target = fallback_dir.unwrap_or_else(|| {
            p.parent()
                .map(|d| d.to_string_lossy().into_owned())
                .unwrap_or(path)
        });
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

fn fit_window_to_work_area(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    let monitor = win
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| win.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else {
        return;
    };

    let wa = monitor.work_area();
    let scale = monitor.scale_factor().max(1.0);
    let max_w = (1440.0 * scale).round() as u32;
    let max_h = (920.0 * scale).round() as u32;
    let safe_w = wa.size.width.saturating_sub((16.0 * scale).round() as u32);
    let safe_h = wa.size.height.saturating_sub((16.0 * scale).round() as u32);
    let min_w = ((960.0 * scale).round() as u32).min(safe_w);
    let min_h = ((620.0 * scale).round() as u32).min(safe_h);
    let target_w = ((wa.size.width as f64) * 0.85).round() as u32;
    let target_h = ((wa.size.height as f64) * 0.85).round() as u32;

    let w = target_w.min(max_w).min(safe_w).max(min_w);
    let h = target_h.min(max_h).min(safe_h).max(min_h);
    let x = wa.position.x + ((wa.size.width.saturating_sub(w)) / 2) as i32;
    let y = wa.position.y + ((wa.size.height.saturating_sub(h)) / 2) as i32;

    let _ = win.set_min_size(Some(LogicalSize::new(
        (min_w as f64) / scale,
        (min_h as f64) / scale,
    )));
    let _ = win.set_size(PhysicalSize::new(w, h));
    let _ = win.set_position(PhysicalPosition::new(x, y));
}

#[tauri::command]
fn set_ui_zoom(window: WebviewWindow, factor: f64) -> Result<f64, String> {
    let clamped = (factor.clamp(0.6, 2.0) * 10.0).round() / 10.0;
    window
        .set_zoom(clamped)
        .map_err(|e| format!("Failed to update UI scale: {e}"))?;
    Ok(clamped)
}

#[tauri::command]
fn get_os_scale(window: WebviewWindow) -> f64 {
    window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())
        .map(|m| m.scale_factor())
        .unwrap_or(1.0)
}

#[tauri::command]
fn set_bandwidth_limit(state: State<'_, ArchiveState>, mb_per_sec: u64) -> u64 {
    let clamped = mb_per_sec.min(1000);
    // Use binary MiB/s to match SpaceLens's transfer speed display (`formatSpeed`).
    state.limiter.set_bytes_per_sec(clamped.saturating_mul(1024 * 1024));
    clamped
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(ScanState {
            active_cancel: Mutex::new(None),
        })
        .manage(ArchiveState {
            db_path: archive::default_db_path(),
            active_transfers: Arc::new(Mutex::new(HashMap::new())),
            limiter: Arc::new(BandwidthLimiter::new(0)),
        })
        .setup(|app| {
            fit_window_to_work_area(app.handle());
            let db_path = archive::default_db_path();
            let _ = archive::recover_interrupted_transfers(&db_path);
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
            get_os_scale,
            set_ui_zoom,
            set_bandwidth_limit,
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
            resume_archive_item,
            restore_item,
            cancel_archive_transfer,
            pause_archive_transfer,
            discard_interrupted_archive,
            discard_restore_partial,
            break_archive_association,
            finalize_deleted_archive,
            reveal_in_explorer,
            open_external_url,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SpaceLens");
}
