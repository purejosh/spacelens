use std::collections::HashMap;
use std::time::Instant;

use crate::categories::{classify_extension, extract_extension};
use crate::models::{
    DiskNode, DriveInfo, ExtensionStat, FileCategory, FlatFileEntry, RawEntry, ScanMode, ScanResult,
};

/// Reconstruct a hierarchical [`ScanResult`] from flat [`RawEntry`] items in O(n).
pub fn build_scan_result(
    drive: DriveInfo,
    mode: ScanMode,
    root_record_id: u64,
    entries: Vec<RawEntry>,
    start: Instant,
    warning: Option<String>,
) -> ScanResult {
    build_scan_result_inner(drive, mode, root_record_id, entries, start, warning, usize::MAX, usize::MAX)
}

/// Lightweight capped tree snapshot used to stream partial results live during scanning.
pub fn build_scan_result_capped(
    drive: DriveInfo,
    mode: ScanMode,
    root_record_id: u64,
    entries: Vec<RawEntry>,
    start: Instant,
    warning: Option<String>,
    max_children_per_dir: usize,
    max_depth: usize,
) -> ScanResult {
    build_scan_result_inner(
        drive,
        mode,
        root_record_id,
        entries,
        start,
        warning,
        max_children_per_dir,
        max_depth,
    )
}

fn build_scan_result_inner(
    drive: DriveInfo,
    mode: ScanMode,
    root_record_id: u64,
    entries: Vec<RawEntry>,
    start: Instant,
    warning: Option<String>,
    max_children_per_dir: usize,
    max_depth: usize,
) -> ScanResult {
    let mut children_map: HashMap<u64, Vec<usize>> = HashMap::new();
    let mut record_to_idx: HashMap<u64, usize> = HashMap::with_capacity(entries.len());

    for (idx, entry) in entries.iter().enumerate() {
        record_to_idx.insert(entry.record_id, idx);
    }

    for (idx, entry) in entries.iter().enumerate() {
        if entry.record_id == root_record_id || entry.parent_id == entry.record_id {
            continue;
        }
        let parent = if record_to_idx.contains_key(&entry.parent_id) {
            entry.parent_id
        } else {
            root_record_id
        };
        children_map.entry(parent).or_default().push(idx);
    }

    let mut ext_stats: HashMap<String, (FileCategory, u64, u64, u64)> = HashMap::new();
    let mut top_files: Vec<FlatFileEntry> = Vec::new();
    let mut next_id: u32 = 1;

    struct BuildCtx<'a> {
        entries: &'a [RawEntry],
        children_map: &'a HashMap<u64, Vec<usize>>,
        ext_stats: &'a mut HashMap<String, (FileCategory, u64, u64, u64)>,
        top_files: &'a mut Vec<FlatFileEntry>,
        next_id: &'a mut u32,
        total_files: u64,
        total_folders: u64,
        max_children_per_dir: usize,
        max_depth: usize,
    }

    fn build_node(
        record_id: u64,
        name: String,
        is_dir: bool,
        size: u64,
        allocated: u64,
        modified: u64,
        path: &str,
        depth: usize,
        ctx: &mut BuildCtx<'_>,
    ) -> DiskNode {
        let id = *ctx.next_id;
        *ctx.next_id = ctx.next_id.wrapping_add(1);

        if !is_dir {
            ctx.total_files += 1;
            let ext = extract_extension(&name);
            let category = ext
                .as_deref()
                .map(classify_extension)
                .unwrap_or(FileCategory::Other);
            let ext_key = ext.as_deref().unwrap_or("(no ext)").to_string();
            let stat = ctx
                .ext_stats
                .entry(ext_key.clone())
                .or_insert((category, 0, 0, 0));
            stat.1 += size;
            stat.2 += allocated;
            stat.3 += 1;

            if ctx.top_files.len() < 400 {
                ctx.top_files.push(FlatFileEntry {
                    id,
                    name: name.clone(),
                    path: path.to_string(),
                    size,
                    allocated,
                    modified,
                    ext: ext_key,
                    category,
                    is_dir: false,
                });
            } else if size > ctx.top_files.last().map(|f| f.size).unwrap_or(0) {
                ctx.top_files.pop();
                ctx.top_files.push(FlatFileEntry {
                    id,
                    name: name.clone(),
                    path: path.to_string(),
                    size,
                    allocated,
                    modified,
                    ext: ext_key,
                    category,
                    is_dir: false,
                });
                ctx.top_files.sort_unstable_by(|a, b| b.size.cmp(&a.size));
            }

            return DiskNode {
                id,
                name,
                is_dir: false,
                size,
                allocated,
                files: 1,
                folders: 0,
                modified,
                ext,
                category,
                children: Vec::new(),
            };
        }

        ctx.total_folders += 1;
        let child_indices = ctx.children_map.get(&record_id).cloned().unwrap_or_default();
        let mut children = Vec::with_capacity(child_indices.len().min(ctx.max_children_per_dir));
        let mut sum_size: u64 = 0;
        let mut sum_alloc: u64 = 0;
        let mut sum_files: u64 = 0;
        let mut sum_folders: u64 = 0;
        let mut latest_mod = modified;
        let mut cat_weights: HashMap<FileCategory, u64> = HashMap::new();

        let sep = if path.ends_with('\\') || path.ends_with('/') {
            ""
        } else if cfg!(windows) {
            "\\"
        } else {
            "/"
        };

        for child_idx in child_indices {
            let entry = &ctx.entries[child_idx];
            let child_path = format!("{path}{sep}{}", entry.name);
            let child_node = build_node(
                entry.record_id,
                entry.name.clone(),
                entry.is_dir,
                entry.size,
                entry.allocated,
                entry.modified,
                &child_path,
                depth + 1,
                ctx,
            );
            sum_size += child_node.size;
            sum_alloc += child_node.allocated;
            sum_files += child_node.files;
            sum_folders += if child_node.is_dir {
                child_node.folders + 1
            } else {
                0
            };
            latest_mod = latest_mod.max(child_node.modified);
            *cat_weights.entry(child_node.category).or_insert(0) += child_node.size;
            if depth < ctx.max_depth {
                children.push(child_node);
            }
        }

        children.sort_unstable_by(|a, b| b.size.cmp(&a.size));
        if children.len() > ctx.max_children_per_dir {
            children.truncate(ctx.max_children_per_dir);
        }

        let dominant_category = cat_weights
            .into_iter()
            .max_by_key(|(_, weight)| *weight)
            .map(|(cat, _)| cat)
            .unwrap_or(FileCategory::Other);

        DiskNode {
            id,
            name,
            is_dir: true,
            size: sum_size,
            allocated: sum_alloc,
            files: sum_files,
            folders: sum_folders,
            modified: latest_mod,
            ext: None,
            category: dominant_category,
            children,
        }
    }

    let mut ctx = BuildCtx {
        entries: &entries,
        children_map: &children_map,
        ext_stats: &mut ext_stats,
        top_files: &mut top_files,
        next_id: &mut next_id,
        total_files: 0,
        total_folders: 0,
        max_children_per_dir,
        max_depth,
    };

    let root = build_node(
        root_record_id,
        drive.path.clone(),
        true,
        0,
        0,
        0,
        &drive.path,
        0,
        &mut ctx,
    );

    ctx.top_files.sort_unstable_by(|a, b| b.size.cmp(&a.size));
    let total_files = ctx.total_files;
    let total_folders = ctx.total_folders.saturating_sub(1);
    let total_size = root.size.max(1) as f64;
    let mut extensions: Vec<ExtensionStat> = ext_stats
        .into_iter()
        .map(|(ext, (category, size, allocated, count))| ExtensionStat {
            ext,
            category,
            size,
            allocated,
            count,
            percent: (size as f64 / total_size) * 100.0,
        })
        .collect();
    extensions.sort_unstable_by(|a, b| b.size.cmp(&a.size));

    ScanResult {
        drive,
        mode,
        elapsed_ms: start.elapsed().as_millis() as u64,
        total_files,
        total_folders,
        root,
        extensions,
        top_files,
        warning,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rolls_up_folder_sizes_and_extensions() {
        let drive = DriveInfo {
            id: "test".into(),
            path: "C:\\".into(),
            label: "Windows".into(),
            fs_type: "NTFS".into(),
            total_bytes: 1000,
            used_bytes: 600,
            free_bytes: 400,
            supports_mft: true,
            is_removable: false,
            drive_kind: "NVMe SSD".into(),
            volume_serial: None,
        };
        let entries = vec![
            RawEntry {
                record_id: 10,
                parent_id: 5,
                name: "Videos".into(),
                is_dir: true,
                size: 0,
                allocated: 0,
                modified: 100,
            },
            RawEntry {
                record_id: 11,
                parent_id: 10,
                name: "trip.mp4".into(),
                is_dir: false,
                size: 400,
                allocated: 4096,
                modified: 200,
            },
            RawEntry {
                record_id: 12,
                parent_id: 5,
                name: "notes.md".into(),
                is_dir: false,
                size: 50,
                allocated: 0,
                modified: 150,
            },
        ];

        let res = build_scan_result(drive, ScanMode::Mft, 5, entries, Instant::now(), None);
        assert_eq!(res.root.size, 450);
        assert_eq!(res.total_files, 2);
        assert_eq!(res.total_folders, 1);
        assert_eq!(res.extensions[0].ext, "mp4");
        assert_eq!(res.extensions[0].category, FileCategory::Video);
        assert_eq!(res.top_files[0].name, "trip.mp4");
    }
}
