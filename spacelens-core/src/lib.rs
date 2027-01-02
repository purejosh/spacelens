pub mod archive;
pub mod categories;
pub mod drives;
pub mod models;
pub mod ntfs_mft;
pub mod protected;
pub mod theme;
pub mod trash;
pub mod tree_builder;
pub mod walk_fallback;

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;

use models::{DriveInfo, ScanMode, ScanProgress, ScanResult};

/// Scan a drive or folder with cooperative cancellation and throttled partial snapshots.
/// Prefers direct NTFS `$MFT` reads on Windows when eligible and falls back cleanly otherwise.
pub fn scan_drive_streaming<F, P>(
    drive: DriveInfo,
    cancel: &AtomicBool,
    mut on_progress: F,
    mut on_partial: P,
) -> Result<ScanResult, String>
where
    F: FnMut(ScanProgress),
    P: FnMut(ScanResult),
{
    let start = Instant::now();
    let is_ntfs = drive.fs_type.eq_ignore_ascii_case("NTFS");
    let drive_letter = drive
        .path
        .chars()
        .next()
        .filter(|c| c.is_ascii_alphabetic() && drive.path.contains(':'));

    if cfg!(windows) && is_ntfs {
        if let Some(letter) = drive_letter {
            let mft_res = ntfs_mft::scan_volume_mft(
                letter,
                cancel,
                &mut on_progress,
                |parts| {
                    if !cancel.load(Ordering::Relaxed) {
                        let preview_entries = ntfs_mft::assemble_mft_entries(parts.to_vec());
                        let snap = tree_builder::build_scan_result_capped(
                            drive.clone(),
                            ScanMode::Mft,
                            ntfs_mft::MFT_RECORD_ROOT_DIR,
                            preview_entries,
                            start,
                            None,
                            24,
                            3,
                        );
                        on_partial(snap);
                    }
                },
            );
            match mft_res {
                Ok(entries) => {
                    if cancel.load(Ordering::Relaxed) {
                        return Err("Scan cancelled".into());
                    }
                    return Ok(tree_builder::build_scan_result(
                        drive,
                        ScanMode::Mft,
                        ntfs_mft::MFT_RECORD_ROOT_DIR,
                        entries,
                        start,
                        None,
                    ));
                }
                Err(err) => {
                    if cancel.load(Ordering::Relaxed) || err == "Scan cancelled" {
                        return Err("Scan cancelled".into());
                    }
                    let entries = walk_fallback::scan_path_parallel(
                        Path::new(&drive.path),
                        cancel,
                        &mut on_progress,
                        |raw| {
                            if !cancel.load(Ordering::Relaxed) {
                                let snap = tree_builder::build_scan_result_capped(
                                    drive.clone(),
                                    ScanMode::Fallback,
                                    0,
                                    raw.to_vec(),
                                    start,
                                    Some(err.clone()),
                                    24,
                                    3,
                                );
                                on_partial(snap);
                            }
                        },
                    )?;
                    return Ok(tree_builder::build_scan_result(
                        drive,
                        ScanMode::Fallback,
                        0,
                        entries,
                        start,
                        Some(err),
                    ));
                }
            }
        }
    }

    let entries = walk_fallback::scan_path_parallel(
        Path::new(&drive.path),
        cancel,
        &mut on_progress,
        |raw| {
            if !cancel.load(Ordering::Relaxed) {
                let snap = tree_builder::build_scan_result_capped(
                    drive.clone(),
                    ScanMode::Fallback,
                    0,
                    raw.to_vec(),
                    start,
                    None,
                    24,
                    3,
                );
                on_partial(snap);
            }
        },
    )?;
    Ok(tree_builder::build_scan_result(
        drive,
        ScanMode::Fallback,
        0,
        entries,
        start,
        None,
    ))
}

/// Non-streaming convenience wrapper.
pub fn scan_drive<F>(drive: DriveInfo, on_progress: F) -> Result<ScanResult, String>
where
    F: FnMut(ScanProgress),
{
    let cancel = AtomicBool::new(false);
    scan_drive_streaming(drive, &cancel, on_progress, |_| {})
}
