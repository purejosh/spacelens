use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Instant, UNIX_EPOCH};

use rayon::prelude::*;

use crate::models::{RawEntry, ScanProgress};

/// Fast parallel directory walker used when direct NTFS MFT access is unavailable
/// (non-NTFS drives, network shares, non-elevated Windows runs, or Unix dev hosts).
pub fn scan_path_parallel<F, P>(
    root: &Path,
    cancel: &std::sync::atomic::AtomicBool,
    mut on_progress: F,
    mut on_partial: P,
) -> Result<Vec<RawEntry>, String>
where
    F: FnMut(ScanProgress),
    P: FnMut(&[RawEntry]),
{
    if !root.exists() {
        return Err(format!("Path does not exist: {}", root.display()));
    }

    let start = Instant::now();
    let mut last_partial = Instant::now();
    let next_id = AtomicU64::new(1);
    let mut entries = Vec::with_capacity(16_384);
    let mut current_level: Vec<(u64, std::path::PathBuf)> = vec![(0, root.to_path_buf())];

    while !current_level.is_empty() {
        if cancel.load(Ordering::Relaxed) {
            return Err("Scan cancelled".into());
        }

        let level_results: Vec<(Vec<RawEntry>, Vec<(u64, std::path::PathBuf)>)> = current_level
            .par_iter()
            .map(|(parent_id, dir_path)| {
                let mut local_entries = Vec::new();
                let mut next_dirs = Vec::new();

                if cancel.load(Ordering::Relaxed) {
                    return (local_entries, next_dirs);
                }

                let Ok(read_dir) = fs::read_dir(dir_path) else {
                    return (local_entries, next_dirs);
                };

                for item in read_dir.flatten() {
                    if cancel.load(Ordering::Relaxed) {
                        break;
                    }
                    let path = item.path();
                    let name = item.file_name().to_string_lossy().into_owned();
                    if crate::protected::is_ntfs_internal_name(&name) {
                        continue;
                    }
                    let Ok(ft) = item.file_type() else {
                        continue;
                    };
                    let is_dir = ft.is_dir();
                    #[cfg(windows)]
                    let skip_entry = {
                        use std::os::windows::fs::MetadataExt;
                        const FILE_ATTRIBUTE_DIRECTORY: u32 = 0x10;
                        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
                        match fs::symlink_metadata(&path) {
                            Ok(sm) => {
                                let attrs = sm.file_attributes();
                                (attrs & FILE_ATTRIBUTE_REPARSE_POINT != 0)
                                    && (attrs & FILE_ATTRIBUTE_DIRECTORY != 0)
                            }
                            Err(_) => ft.is_symlink(),
                        }
                    };
                    #[cfg(not(windows))]
                    let skip_entry = ft.is_symlink();
                    if skip_entry {
                        continue;
                    }
                    let meta = item.metadata().ok();
                    let id = next_id.fetch_add(1, Ordering::Relaxed);
                    let size = if is_dir {
                        0
                    } else {
                        meta.as_ref().map(|m| m.len()).unwrap_or(0)
                    };
                    let allocated = if is_dir {
                        0
                    } else {
                        ((size + 4095) / 4096) * 4096
                    };
                    let modified = meta
                        .and_then(|m| m.modified().ok())
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                        .map(|d| d.as_millis() as u64)
                        .unwrap_or(0);

                    local_entries.push(RawEntry {
                        record_id: id,
                        parent_id: *parent_id,
                        name,
                        is_dir,
                        size,
                        allocated,
                        modified,
                    });

                    if is_dir {
                        next_dirs.push((id, path));
                    }
                }

                (local_entries, next_dirs)
            })
            .collect();

        if cancel.load(Ordering::Relaxed) {
            return Err("Scan cancelled".into());
        }

        let mut next_level = Vec::new();
        for (mut local, mut subdirs) in level_results {
            entries.append(&mut local);
            next_level.append(&mut subdirs);
        }
        current_level = next_level;

        on_progress(ScanProgress {
            phase: "Scanning directories".into(),
            records_scanned: entries.len() as u64,
            total_records_estimate: None,
            elapsed_ms: start.elapsed().as_millis() as u64,
            percent: 0.0,
        });

        if last_partial.elapsed().as_millis() >= 450 && !entries.is_empty() {
            on_partial(&entries);
            last_partial = Instant::now();
        }
    }

    Ok(entries)
}
