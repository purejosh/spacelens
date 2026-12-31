pub mod categories;
pub mod drives;
pub mod models;
pub mod ntfs_mft;
pub mod tree_builder;
pub mod walk_fallback;

use std::path::Path;
use std::time::Instant;

use models::{DriveInfo, ScanMode, ScanProgress, ScanResult};

/// Scan a drive or folder, preferring direct NTFS `$MFT` reads on Windows when eligible
/// and transparently falling back to the parallel directory walker otherwise.
pub fn scan_drive<F>(drive: DriveInfo, mut on_progress: F) -> Result<ScanResult, String>
where
    F: FnMut(ScanProgress),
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
            match ntfs_mft::scan_volume_mft(letter, &mut on_progress) {
                Ok(entries) => {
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
                    let entries = walk_fallback::scan_path_parallel(
                        Path::new(&drive.path),
                        &mut on_progress,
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

    let entries = walk_fallback::scan_path_parallel(Path::new(&drive.path), &mut on_progress)?;
    Ok(tree_builder::build_scan_result(
        drive,
        ScanMode::Fallback,
        0,
        entries,
        start,
        None,
    ))
}
