use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

const COPY_BUF_SIZE: usize = 1024 * 1024; // 1 MiB streaming buffer
const PART_SUFFIX: &str = ".spacelens_part";
const BAK_SUFFIX: &str = ".spacelens_bak";
pub const ARCHIVE_NAMESPACE_DIR: &str = "spacelens";
const ARCHIVE_README_FILE: &str = "README.txt";
const ARCHIVE_MARKER_FILE: &str = ".spacelens-target";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArchiveStatus {
    Healthy,
    OfflineRoot,
    Missing,
    InProgress,
}

impl ArchiveStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Healthy => "healthy",
            Self::OfflineRoot => "offline_root",
            Self::Missing => "missing",
            Self::InProgress => "in_progress",
        }
    }

    fn from_db(s: &str) -> Self {
        match s {
            "healthy" => Self::Healthy,
            "offline_root" => Self::OfflineRoot,
            "missing" => Self::Missing,
            "in_progress" => Self::InProgress,
            _ => Self::Missing,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveTarget {
    pub id: String,
    pub label: String,
    pub root_path: String,
    pub created_at: u64,
    pub online: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchivedItem {
    pub id: String,
    pub source_path: String,
    pub target_root_id: String,
    pub target_label: String,
    pub target_root_path: String,
    pub target_relative_path: String,
    pub target_full_path: String,
    pub item_type: String, // "file" | "folder"
    pub size_bytes: u64,
    pub file_count: u64,
    pub archived_at: u64,
    pub status: ArchiveStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveProgress {
    pub item_id: String,
    pub op: String, // "archive" | "restore"
    pub item_path: String,
    pub bytes_copied: u64,
    pub total_bytes: u64,
    pub files_copied: u64,
    pub total_files: u64,
    pub bytes_per_sec: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RestoreConflictMode {
    FailIfExists,
    Overwrite,
    Merge,
    RestoreElsewhere,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "outcome", rename_all = "snake_case")]
pub enum RestoreResponse {
    Restored {
        #[serde(rename = "itemId")]
        item_id: String,
        #[serde(rename = "restoredPath")]
        restored_path: String,
        #[serde(rename = "sizeBytes")]
        size_bytes: u64,
    },
    Conflict {
        #[serde(rename = "existingPath")]
        existing_path: String,
        #[serde(rename = "isDir")]
        is_dir: bool,
    },
}

/// Resolve the OS-appropriate SpaceLens SQLite database path.
pub fn default_db_path() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            return PathBuf::from(appdata).join("SpaceLens").join("spacelens.db");
        }
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            return PathBuf::from(local).join("SpaceLens").join("spacelens.db");
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(home) = std::env::var("HOME") {
            return PathBuf::from(home)
                .join("Library")
                .join("Application Support")
                .join("SpaceLens")
                .join("spacelens.db");
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Ok(xdg) = std::env::var("XDG_DATA_HOME") {
            if !xdg.is_empty() {
                return PathBuf::from(xdg).join("SpaceLens").join("spacelens.db");
            }
        }
        if let Ok(home) = std::env::var("HOME") {
            return PathBuf::from(home)
                .join(".local")
                .join("share")
                .join("SpaceLens")
                .join("spacelens.db");
        }
    }
    PathBuf::from("SpaceLens").join("spacelens.db")
}

/// Open (and initialize schema if needed) the app-scoped SpaceLens SQLite database.
pub fn open_db(db_path: &Path) -> Result<Connection, String> {
    if let Some(parent) = db_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create SpaceLens data directory: {e}"))?;
        }
    }
    let conn =
        Connection::open(db_path).map_err(|e| format!("Failed to open SpaceLens database: {e}"))?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA foreign_keys = ON;
         CREATE TABLE IF NOT EXISTS archive_targets (
             id TEXT PRIMARY KEY,
             label TEXT NOT NULL,
             root_path TEXT NOT NULL,
             created_at INTEGER NOT NULL
         );
         CREATE TABLE IF NOT EXISTS archived_items (
             id TEXT PRIMARY KEY,
             source_path TEXT NOT NULL,
             target_root_id TEXT NOT NULL,
             target_relative_path TEXT NOT NULL,
             item_type TEXT NOT NULL CHECK(item_type IN ('file','folder')),
             size_bytes INTEGER NOT NULL,
             file_count INTEGER NOT NULL,
             archived_at INTEGER NOT NULL,
             status TEXT NOT NULL CHECK(status IN ('healthy','offline_root','missing','in_progress')),
             FOREIGN KEY (target_root_id) REFERENCES archive_targets(id) ON DELETE CASCADE
         );",
    )
    .map_err(|e| format!("Failed to initialize archive schema: {e}"))?;
    Ok(conn)
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn make_id(prefix: &str) -> String {
    use std::sync::atomic::{AtomicU64, Ordering};
    static COUNTER: AtomicU64 = AtomicU64::new(1);
    let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("{prefix}_{}_{seq}", now_ms())
}

fn is_target_online(root_path: &str) -> bool {
    let p = Path::new(root_path);
    p.exists() && p.is_dir()
}

/// Convert a source path into a safe relative mirror path using forward slashes for DB storage.
/// Examples:
/// - `D:\Games\Title` -> `D/Games/Title`
/// - `\\server\share\Games\Title` -> `server/share/Games/Title`
/// - `/home/alex/Videos/clip.mp4` -> `home/alex/Videos/clip.mp4`
pub fn mirror_relative_path(source_path: &str) -> Result<String, String> {
    let trimmed = source_path.trim();
    if trimmed.is_empty() {
        return Err("Source path is empty".into());
    }

    let cleaned = if let Some(rest) = trimmed.strip_prefix(r"\\") {
        rest.to_string()
    } else if let Some(rest) = trimmed.strip_prefix("//") {
        rest.to_string()
    } else {
        trimmed.to_string()
    };

    let mut segments: Vec<String> = Vec::new();
    for raw_part in cleaned.split(['\\', '/']) {
        if raw_part.is_empty() || raw_part == "." {
            continue;
        }
        if raw_part == ".." {
            return Err("Source path must not contain '..' segments".into());
        }
        // Strip trailing colon on Windows drive letters ("D:" -> "D")
        let part = if raw_part.len() == 2
            && raw_part.as_bytes()[0].is_ascii_alphabetic()
            && raw_part.ends_with(':')
        {
            raw_part[..1].to_ascii_uppercase()
        } else {
            raw_part.to_string()
        };
        segments.push(part);
    }

    if segments.is_empty() {
        return Err("Cannot archive a drive root directory".into());
    }
    Ok(segments.join("/"))
}

fn join_target_path(root_path: &str, relative_slash_path: &str) -> PathBuf {
    let mut out = PathBuf::from(root_path);
    for seg in relative_slash_path.split('/') {
        if !seg.is_empty() && seg != "." && seg != ".." {
            out.push(seg);
        }
    }
    out
}

pub fn list_targets(db_path: &Path) -> Result<Vec<ArchiveTarget>, String> {
    let conn = open_db(db_path)?;
    let mut stmt = conn
        .prepare("SELECT id, label, root_path, created_at FROM archive_targets ORDER BY created_at ASC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            let root_path: String = row.get(2)?;
            Ok(ArchiveTarget {
                id: row.get(0)?,
                label: row.get(1)?,
                online: is_target_online(&root_path),
                root_path,
                created_at: row.get::<_, i64>(3)? as u64,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

fn escape_json_string(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '\\' => out.push_str(r"\\"),
            '"' => out.push_str(r#"\""#),
            '\n' => out.push_str(r"\n"),
            '\r' => out.push_str(r"\r"),
            '\t' => out.push_str(r"\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!(r"\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out
}

/// Ensure `<root_path>/spacelens/` exists with `README.txt` (created once, never overwritten)
/// and `.spacelens-target` JSON metadata marker (created or refreshed when label updates).
pub fn ensure_target_namespace(
    target_id: &str,
    label: &str,
    root_path: &str,
    created_at: u64,
) -> Result<PathBuf, String> {
    let ns_dir = Path::new(root_path).join(ARCHIVE_NAMESPACE_DIR);
    fs::create_dir_all(&ns_dir).map_err(|e| {
        format!(
            "Failed to create managed folder '{}': {e}",
            ns_dir.display()
        )
    })?;

    let readme_path = ns_dir.join(ARCHIVE_README_FILE);
    if !readme_path.exists() {
        let readme = format!(
            "SpaceLens Managed Archive Directory\r\n\
             ===================================\r\n\
             \r\n\
             This folder (\"spacelens\") is managed by SpaceLens for archived files and folders.\r\n\
             \r\n\
             IMPORTANT:\r\n\
             - Do not manually move, rename, or delete files inside this directory unless\r\n\
               you intend to break SpaceLens archive tracking and Restore links.\r\n\
             - To restore an item back to its original location or remove tracking cleanly,\r\n\
               open SpaceLens and go to the Archived tab.\r\n\
             - Removing this target from SpaceLens settings will NOT delete these files.\r\n\
             \r\n\
             Target Label: {label}\r\n\
             Target ID:    {target_id}\r\n"
        );
        fs::write(&readme_path, readme).map_err(|e| {
            format!(
                "Failed to write archive README '{}': {e}",
                readme_path.display()
            )
        })?;
    }

    let marker_path = ns_dir.join(ARCHIVE_MARKER_FILE);
    let marker_json = format!(
        "{{\n  \"schemaVersion\": 1,\n  \"app\": \"SpaceLens\",\n  \"targetId\": \"{}\",\n  \"label\": \"{}\",\n  \"createdAt\": {}\n}}\n",
        escape_json_string(target_id),
        escape_json_string(label),
        created_at
    );
    fs::write(&marker_path, marker_json).map_err(|e| {
        format!(
            "Failed to write target marker '{}': {e}",
            marker_path.display()
        )
    })?;

    Ok(ns_dir)
}

pub fn add_target(db_path: &Path, label: &str, root_path: &str) -> Result<ArchiveTarget, String> {
    let label = label.trim();
    let root_path = root_path.trim();
    if label.is_empty() {
        return Err("Target label is required".into());
    }
    if root_path.is_empty() {
        return Err("Target root path is required".into());
    }

    let conn = open_db(db_path)?;
    let dup: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM archive_targets WHERE lower(root_path) = lower(?1)",
            params![root_path],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if dup > 0 {
        return Err("An archive target with this root path already exists".into());
    }

    let online = is_target_online(root_path);
    let target = ArchiveTarget {
        id: make_id("tgt"),
        label: label.to_string(),
        root_path: root_path.to_string(),
        created_at: now_ms(),
        online,
    };
    if online {
        ensure_target_namespace(&target.id, &target.label, &target.root_path, target.created_at)?;
    }

    conn.execute(
        "INSERT INTO archive_targets (id, label, root_path, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![target.id, target.label, target.root_path, target.created_at as i64],
    )
    .map_err(|e| e.to_string())?;
    Ok(target)
}

pub fn update_target(
    db_path: &Path,
    id: &str,
    label: &str,
    root_path: &str,
) -> Result<ArchiveTarget, String> {
    let label = label.trim();
    let root_path = root_path.trim();
    if label.is_empty() || root_path.is_empty() {
        return Err("Label and root path are required".into());
    }
    let conn = open_db(db_path)?;
    let created_at: i64 = conn
        .query_row(
            "SELECT created_at FROM archive_targets WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .map_err(|_| "Archive target not found".to_string())?;
    let online = is_target_online(root_path);
    if online {
        ensure_target_namespace(id, label, root_path, created_at as u64)?;
    }
    let updated = conn
        .execute(
            "UPDATE archive_targets SET label = ?1, root_path = ?2 WHERE id = ?3",
            params![label, root_path, id],
        )
        .map_err(|e| e.to_string())?;
    if updated == 0 {
        return Err("Archive target not found".into());
    }
    Ok(ArchiveTarget {
        id: id.to_string(),
        label: label.to_string(),
        online,
        root_path: root_path.to_string(),
        created_at: created_at as u64,
    })
}

pub fn remove_target(db_path: &Path, id: &str) -> Result<(), String> {
    let conn = open_db(db_path)?;
    let item_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM archived_items WHERE target_root_id = ?1",
            params![id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if item_count > 0 {
        return Err(format!(
            "Cannot remove target while {item_count} archived item(s) still reference it. Restore or break their associations first."
        ));
    }
    conn.execute("DELETE FROM archive_targets WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_archived_items(db_path: &Path) -> Result<Vec<ArchivedItem>, String> {
    let conn = open_db(db_path)?;
    let mut stmt = conn
        .prepare(
            "SELECT i.id, i.source_path, i.target_root_id, t.label, t.root_path,
                    i.target_relative_path, i.item_type, i.size_bytes, i.file_count,
                    i.archived_at, i.status
             FROM archived_items i
             JOIN archive_targets t ON t.id = i.target_root_id
             ORDER BY i.archived_at DESC",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            let root_path: String = row.get(4)?;
            let rel: String = row.get(5)?;
            let full = join_target_path(&root_path, &rel).to_string_lossy().into_owned();
            let status_str: String = row.get(10)?;
            Ok(ArchivedItem {
                id: row.get(0)?,
                source_path: row.get(1)?,
                target_root_id: row.get(2)?,
                target_label: row.get(3)?,
                target_root_path: root_path,
                target_relative_path: rel,
                target_full_path: full,
                item_type: row.get(6)?,
                size_bytes: row.get::<_, i64>(7)? as u64,
                file_count: row.get::<_, i64>(8)? as u64,
                archived_at: row.get::<_, i64>(9)? as u64,
                status: ArchiveStatus::from_db(&status_str),
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

/// Check reachability of each target root once, then verify each tracked archived item exists.
/// Never scans unrelated files on target roots.
pub fn refresh_archive_health(db_path: &Path) -> Result<Vec<ArchivedItem>, String> {
    let conn = open_db(db_path)?;
    let mut root_online: HashMap<String, bool> = HashMap::new();

    let items: Vec<(String, String, String, String, String)> = {
        let mut stmt = conn
            .prepare(
                "SELECT i.id, i.target_root_id, t.root_path, i.target_relative_path, i.status
                 FROM archived_items i
                 JOIN archive_targets t ON t.id = i.target_root_id",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?
    };

    for (id, target_id, root_path, rel_path, current_status) in items {
        if current_status == ArchiveStatus::InProgress.as_str() {
            continue;
        }
        let online = *root_online
            .entry(target_id)
            .or_insert_with(|| is_target_online(&root_path));
        let next_status = if !online {
            ArchiveStatus::OfflineRoot
        } else {
            let full = join_target_path(&root_path, &rel_path);
            if full.exists() {
                ArchiveStatus::Healthy
            } else {
                ArchiveStatus::Missing
            }
        };
        if next_status.as_str() != current_status {
            conn.execute(
                "UPDATE archived_items SET status = ?1 WHERE id = ?2",
                params![next_status.as_str(), id],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    drop(conn);
    list_archived_items(db_path)
}

/// Remove only the DB tracking record for a `missing` item (never touches disk).
/// Refuses if the item's target root is currently offline.
pub fn break_association(db_path: &Path, item_id: &str) -> Result<(), String> {
    let conn = open_db(db_path)?;
    let (status_str, root_path): (String, String) = conn
        .query_row(
            "SELECT i.status, t.root_path
             FROM archived_items i
             JOIN archive_targets t ON t.id = i.target_root_id
             WHERE i.id = ?1",
            params![item_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| "Archived item not found".to_string())?;

    if status_str == ArchiveStatus::OfflineRoot.as_str() || !is_target_online(&root_path) {
        return Err("Cannot break association while the archive target root is offline".into());
    }
    conn.execute("DELETE FROM archived_items WHERE id = ?1", params![item_id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Remove empty mirrored parent folders created inside `<target_root>/spacelens/`
/// (or `<target_root>` for legacy items). Stops strictly at the namespace root so
/// `spacelens/`, `README.txt`, and `.spacelens-target` are never removed.
pub fn prune_empty_archive_parents(item_path: &Path, target_root: &str) {
    let root = Path::new(target_root);
    let ns_root = root.join(ARCHIVE_NAMESPACE_DIR);
    let stop_at = if item_path.starts_with(&ns_root) {
        ns_root
    } else {
        root.to_path_buf()
    };

    let mut cur = item_path.parent();
    while let Some(dir) = cur {
        if dir == stop_at || dir == root || !dir.starts_with(&stop_at) {
            break;
        }
        // `remove_dir` succeeds only when the directory is genuinely empty.
        if fs::remove_dir(dir).is_err() {
            break;
        }
        cur = dir.parent();
    }
}

/// After an archived file/folder has been deleted from disk, remove any empty mirrored
/// scaffold parent folders and delete its SQLite tracking record.
pub fn finalize_deleted_archive(db_path: &Path, item_id: &str) -> Result<(), String> {
    let conn = open_db(db_path)?;
    let (status_str, root_path, rel_path): (String, String, String) = conn
        .query_row(
            "SELECT i.status, t.root_path, i.target_relative_path
             FROM archived_items i
             JOIN archive_targets t ON t.id = i.target_root_id
             WHERE i.id = ?1",
            params![item_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(|_| "Archived item not found".to_string())?;

    if status_str == ArchiveStatus::OfflineRoot.as_str() || !is_target_online(&root_path) {
        return Err("Cannot finalize archive deletion while the target root is offline".into());
    }

    let full_path = join_target_path(&root_path, &rel_path);
    prune_empty_archive_parents(&full_path, &root_path);

    conn.execute("DELETE FROM archived_items WHERE id = ?1", params![item_id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn measure_tree(path: &Path) -> Result<(u64, u64, bool), String> {
    let meta = fs::symlink_metadata(path).map_err(|e| format!("Cannot read source metadata: {e}"))?;
    if !meta.is_dir() {
        return Ok((meta.len(), 1, false));
    }

    let mut total_bytes: u64 = 0;
    let mut total_files: u64 = 0;
    let mut stack = vec![path.to_path_buf()];

    while let Some(dir) = stack.pop() {
        let entries = fs::read_dir(&dir)
            .map_err(|e| format!("Failed to read directory {}: {e}", dir.display()))?;
        for entry in entries {
            let entry = entry.map_err(|e| e.to_string())?;
            let ep = entry.path();
            let em = fs::symlink_metadata(&ep)
                .map_err(|e| format!("Failed to stat {}: {e}", ep.display()))?;
            if em.file_type().is_symlink() {
                continue;
            }
            if em.is_dir() {
                stack.push(ep);
            } else {
                total_files += 1;
                total_bytes += em.len();
            }
        }
    }

    Ok((total_bytes, total_files, true))
}

struct CopyTracker<'a> {
    item_id: &'a str,
    op: &'a str,
    item_path: &'a str,
    total_bytes: u64,
    total_files: u64,
    bytes_copied: u64,
    files_copied: u64,
    last_emit: Instant,
    last_speed_at: Instant,
    last_speed_bytes: u64,
    speed_bps: f64,
    cancel: &'a AtomicBool,
    on_progress: &'a mut dyn FnMut(ArchiveProgress),
}

impl<'a> CopyTracker<'a> {
    fn is_cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }

    fn check_cancel(&self) -> Result<(), String> {
        if self.is_cancelled() {
            let label = if self.op == "archive" { "Archive" } else { "Restore" };
            Err(format!("{label} cancelled"))
        } else {
            Ok(())
        }
    }

    fn emit(&mut self, force: bool) {
        if force || self.last_emit.elapsed().as_millis() >= 120 {
            let dt = self.last_speed_at.elapsed().as_secs_f64();
            if dt >= 0.08 && self.bytes_copied >= self.last_speed_bytes {
                let delta = (self.bytes_copied - self.last_speed_bytes) as f64;
                let instant_bps = delta / dt;
                self.speed_bps = if self.speed_bps <= 0.0 {
                    instant_bps
                } else {
                    self.speed_bps * 0.65 + instant_bps * 0.35
                };
                self.last_speed_bytes = self.bytes_copied;
                self.last_speed_at = Instant::now();
            }
            (self.on_progress)(ArchiveProgress {
                item_id: self.item_id.to_string(),
                op: self.op.to_string(),
                item_path: self.item_path.to_string(),
                bytes_copied: self.bytes_copied,
                total_bytes: self.total_bytes,
                files_copied: self.files_copied,
                total_files: self.total_files,
                bytes_per_sec: self.speed_bps.max(0.0).round() as u64,
            });
            self.last_emit = Instant::now();
        }
    }
}

fn copy_file_streaming(src: &Path, dst: &Path, tracker: &mut CopyTracker<'_>) -> Result<(), String> {
    tracker.check_cancel()?;
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create destination folder {}: {e}", parent.display()))?;
    }
    let mut reader =
        File::open(src).map_err(|e| format!("Failed to open {}: {e}", src.display()))?;
    let mut writer =
        File::create(dst).map_err(|e| format!("Failed to create {}: {e}", dst.display()))?;
    let mut buf = vec![0u8; COPY_BUF_SIZE];

    loop {
        tracker.check_cancel()?;
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("Read error on {}: {e}", src.display()))?;
        if n == 0 {
            break;
        }
        writer
            .write_all(&buf[..n])
            .map_err(|e| format!("Write error on {}: {e}", dst.display()))?;
        tracker.bytes_copied += n as u64;
        tracker.emit(false);
    }
    writer
        .sync_all()
        .map_err(|e| format!("Failed to flush {}: {e}", dst.display()))?;
    tracker.files_copied += 1;
    tracker.emit(false);
    Ok(())
}

fn copy_tree_streaming(src: &Path, dst: &Path, tracker: &mut CopyTracker<'_>) -> Result<(), String> {
    tracker.check_cancel()?;
    let meta = fs::symlink_metadata(src).map_err(|e| e.to_string())?;
    if !meta.is_dir() {
        return copy_file_streaming(src, dst, tracker);
    }
    fs::create_dir_all(dst)
        .map_err(|e| format!("Failed to create folder {}: {e}", dst.display()))?;
    let mut stack = vec![(src.to_path_buf(), dst.to_path_buf())];

    while let Some((cur_src, cur_dst)) = stack.pop() {
        tracker.check_cancel()?;
        let entries = fs::read_dir(&cur_src)
            .map_err(|e| format!("Failed to read {}: {e}", cur_src.display()))?;
        for entry in entries {
            tracker.check_cancel()?;
            let entry = entry.map_err(|e| e.to_string())?;
            let sp = entry.path();
            let dp = cur_dst.join(entry.file_name());
            let em = fs::symlink_metadata(&sp).map_err(|e| e.to_string())?;
            if em.file_type().is_symlink() {
                continue;
            }
            if em.is_dir() {
                fs::create_dir_all(&dp)
                    .map_err(|e| format!("Failed to create {}: {e}", dp.display()))?;
                stack.push((sp, dp));
            } else {
                copy_file_streaming(&sp, &dp, tracker)?;
            }
        }
    }
    Ok(())
}

fn merge_tree_verified(src: &Path, dst: &Path, tracker: &mut CopyTracker<'_>) -> Result<(), String> {
    tracker.check_cancel()?;
    fs::create_dir_all(dst).map_err(|e| format!("Failed to create {}: {e}", dst.display()))?;
    let mut stack = vec![(src.to_path_buf(), dst.to_path_buf())];

    while let Some((cur_src, cur_dst)) = stack.pop() {
        tracker.check_cancel()?;
        let entries = fs::read_dir(&cur_src)
            .map_err(|e| format!("Failed to read {}: {e}", cur_src.display()))?;
        for entry in entries {
            tracker.check_cancel()?;
            let entry = entry.map_err(|e| e.to_string())?;
            let sp = entry.path();
            let dp = cur_dst.join(entry.file_name());
            let em = fs::symlink_metadata(&sp).map_err(|e| e.to_string())?;
            if em.file_type().is_symlink() {
                continue;
            }
            if em.is_dir() {
                fs::create_dir_all(&dp).map_err(|e| e.to_string())?;
                stack.push((sp, dp));
            } else {
                let part = part_sibling(&dp);
                let _ = remove_path_if_exists(&part);
                let copy_res = copy_file_streaming(&sp, &part, tracker);
                if let Err(err) = copy_res {
                    let _ = remove_path_if_exists(&part);
                    return Err(err);
                }
                let src_len = em.len();
                let part_len = fs::metadata(&part).map(|m| m.len()).unwrap_or(0);
                if part_len != src_len {
                    let _ = remove_path_if_exists(&part);
                    return Err(format!(
                        "Verification failed while merging {}: expected {src_len} bytes, got {part_len}",
                        sp.display()
                    ));
                }
                if dp.exists() {
                    let _ = remove_path_if_exists(&dp);
                }
                if let Err(e) = fs::rename(&part, &dp) {
                    let _ = remove_path_if_exists(&part);
                    return Err(format!("Failed to commit merged file {}: {e}", dp.display()));
                }
            }
        }
    }
    Ok(())
}

fn part_sibling(path: &Path) -> PathBuf {
    let mut os = path.as_os_str().to_os_string();
    os.push(PART_SUFFIX);
    PathBuf::from(os)
}

fn bak_sibling(path: &Path) -> PathBuf {
    let mut os = path.as_os_str().to_os_string();
    os.push(BAK_SUFFIX);
    PathBuf::from(os)
}

fn remove_path_if_exists(path: &Path) -> Result<(), String> {
    if !path.exists() && path.symlink_metadata().is_err() {
        return Ok(());
    }
    let meta = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    if meta.is_dir() {
        fs::remove_dir_all(path).map_err(|e| e.to_string())
    } else {
        fs::remove_file(path).map_err(|e| e.to_string())
    }
}

fn ensure_not_nested(src: &Path, dst: &Path) -> Result<(), String> {
    let src_canon = src.canonicalize().unwrap_or_else(|_| src.to_path_buf());
    let dst_parent = dst.parent().unwrap_or(dst);
    let dst_canon = dst_parent
        .canonicalize()
        .unwrap_or_else(|_| dst_parent.to_path_buf());
    if dst_canon.starts_with(&src_canon) && src_canon.components().any(|c| !matches!(c, Component::RootDir)) {
        return Err("Archive destination cannot be inside the source folder".into());
    }
    Ok(())
}

/// Safely archive a file or folder to a configured target root:
/// 1. Mirror relative path inside target root (`D:\Games\Title` -> `<root>\D\Games\Title`).
/// 2. Record `in_progress` row in SQLite.
/// 3. Stream-copy to `.spacelens_part`.
/// 4. Verify exact file count + byte size.
/// 5. Rename `.spacelens_part` -> final destination.
/// 6. Delete source and mark row `healthy`.
/// On failure before commit, remove `.spacelens_part` and delete the `in_progress` row.
pub fn archive_item<F>(
    db_path: &Path,
    source_path: &str,
    target_root_id: &str,
    cancel: &AtomicBool,
    mut on_progress: F,
) -> Result<ArchivedItem, String>
where
    F: FnMut(ArchiveProgress),
{
    let src = Path::new(source_path);
    if !src.exists() {
        return Err(format!("Source path does not exist: {source_path}"));
    }

    let conn = open_db(db_path)?;
    let (target_label, target_root, target_created_at): (String, String, i64) = conn
        .query_row(
            "SELECT label, root_path, created_at FROM archive_targets WHERE id = ?1",
            params![target_root_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(|_| "Archive target not found".to_string())?;

    if !is_target_online(&target_root) {
        return Err(format!(
            "Archive target '{target_label}' ({target_root}) is currently offline or unreachable"
        ));
    }

    ensure_target_namespace(
        target_root_id,
        &target_label,
        &target_root,
        target_created_at as u64,
    )?;

    let mirrored = mirror_relative_path(source_path)?;
    let rel = format!("{ARCHIVE_NAMESPACE_DIR}/{mirrored}");
    let dest = join_target_path(&target_root, &rel);
    ensure_not_nested(src, &dest)?;

    if dest.exists() {
        return Err(format!(
            "Archive destination already exists: {}",
            dest.display()
        ));
    }

    if cancel.load(Ordering::Relaxed) {
        return Err("Archive cancelled".into());
    }

    let (expected_bytes, expected_files, is_dir) = measure_tree(src)?;
    let item_type = if is_dir { "folder" } else { "file" };
    let item_id = make_id("arc");
    let archived_at = now_ms();

    conn.execute(
        "INSERT INTO archived_items
         (id, source_path, target_root_id, target_relative_path, item_type, size_bytes, file_count, archived_at, status)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            item_id,
            source_path,
            target_root_id,
            rel,
            item_type,
            expected_bytes as i64,
            expected_files as i64,
            archived_at as i64,
            ArchiveStatus::InProgress.as_str()
        ],
    )
    .map_err(|e| format!("Failed to record archive job: {e}"))?;

    let part_dest = part_sibling(&dest);
    let _ = remove_path_if_exists(&part_dest);
    if let Some(parent) = dest.parent() {
        if let Err(e) = fs::create_dir_all(parent) {
            let _ = conn.execute("DELETE FROM archived_items WHERE id = ?1", params![item_id]);
            return Err(format!("Failed to create target subfolder: {e}"));
        }
    }

    let now = Instant::now();
    let mut tracker = CopyTracker {
        item_id: &item_id,
        op: "archive",
        item_path: source_path,
        total_bytes: expected_bytes,
        total_files: expected_files,
        bytes_copied: 0,
        files_copied: 0,
        last_emit: now,
        last_speed_at: now,
        last_speed_bytes: 0,
        speed_bps: 0.0,
        cancel,
        on_progress: &mut on_progress,
    };
    tracker.emit(true);

    if let Err(err) = copy_tree_streaming(src, &part_dest, &mut tracker) {
        let _ = remove_path_if_exists(&part_dest);
        prune_empty_archive_parents(&dest, &target_root);
        let _ = conn.execute("DELETE FROM archived_items WHERE id = ?1", params![item_id]);
        return Err(err);
    }

    if let Err(err) = tracker.check_cancel() {
        let _ = remove_path_if_exists(&part_dest);
        prune_empty_archive_parents(&dest, &target_root);
        let _ = conn.execute("DELETE FROM archived_items WHERE id = ?1", params![item_id]);
        return Err(err);
    }

    let (copied_bytes, copied_files, _) = match measure_tree(&part_dest) {
        Ok(v) => v,
        Err(err) => {
            let _ = remove_path_if_exists(&part_dest);
            prune_empty_archive_parents(&dest, &target_root);
            let _ = conn.execute("DELETE FROM archived_items WHERE id = ?1", params![item_id]);
            return Err(err);
        }
    };

    if copied_files != expected_files || copied_bytes != expected_bytes {
        let _ = remove_path_if_exists(&part_dest);
        prune_empty_archive_parents(&dest, &target_root);
        let _ = conn.execute("DELETE FROM archived_items WHERE id = ?1", params![item_id]);
        return Err(format!(
            "Archive verification failed (expected {expected_files} files / {expected_bytes} bytes, got {copied_files} files / {copied_bytes} bytes). Source was left untouched."
        ));
    }

    if let Err(e) = fs::rename(&part_dest, &dest) {
        let _ = remove_path_if_exists(&part_dest);
        prune_empty_archive_parents(&dest, &target_root);
        let _ = conn.execute("DELETE FROM archived_items WHERE id = ?1", params![item_id]);
        return Err(format!(
            "Failed to finalize archive rename ({}): {e}. Source was left untouched.",
            dest.display()
        ));
    }

    tracker.emit(true);

    // Commit DB record as healthy before removing source so a source-lock never loses tracking.
    conn.execute(
        "UPDATE archived_items SET status = ?1 WHERE id = ?2",
        params![ArchiveStatus::Healthy.as_str(), item_id],
    )
    .map_err(|e| format!("Failed to update archive status: {e}"))?;

    if let Err(err) = remove_path_if_exists(src) {
        return Err(format!(
            "Archived and verified successfully at {}, but could not remove source ({err}).",
            dest.display()
        ));
    }

    Ok(ArchivedItem {
        id: item_id,
        source_path: source_path.to_string(),
        target_root_id: target_root_id.to_string(),
        target_label,
        target_root_path: target_root,
        target_relative_path: rel,
        target_full_path: dest.to_string_lossy().into_owned(),
        item_type: item_type.to_string(),
        size_bytes: expected_bytes,
        file_count: expected_files,
        archived_at,
        status: ArchiveStatus::Healthy,
    })
}

/// Safely restore a tracked archived item via copy -> verify -> rename -> delete archive -> remove DB record.
pub fn restore_item<F>(
    db_path: &Path,
    item_id: &str,
    conflict_mode: RestoreConflictMode,
    custom_dest_dir: Option<&str>,
    cancel: &AtomicBool,
    mut on_progress: F,
) -> Result<RestoreResponse, String>
where
    F: FnMut(ArchiveProgress),
{
    let conn = open_db(db_path)?;
    let (source_path, target_label, target_root, rel, item_type): (
        String,
        String,
        String,
        String,
        String,
    ) = conn
        .query_row(
            "SELECT i.source_path, t.label, t.root_path, i.target_relative_path, i.item_type
             FROM archived_items i
             JOIN archive_targets t ON t.id = i.target_root_id
             WHERE i.id = ?1",
            params![item_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )
        .map_err(|_| "Archived item not found".to_string())?;

    if !is_target_online(&target_root) {
        conn.execute(
            "UPDATE archived_items SET status = ?1 WHERE id = ?2",
            params![ArchiveStatus::OfflineRoot.as_str(), item_id],
        )
        .ok();
        return Err(format!(
            "Cannot restore while archive target '{target_label}' ({target_root}) is offline"
        ));
    }

    let archive_src = join_target_path(&target_root, &rel);
    if !archive_src.exists() {
        conn.execute(
            "UPDATE archived_items SET status = ?1 WHERE id = ?2",
            params![ArchiveStatus::Missing.as_str(), item_id],
        )
        .ok();
        return Err("Archived data is missing from the target root".into());
    }

    let dest = match conflict_mode {
        RestoreConflictMode::RestoreElsewhere => {
            let dir = custom_dest_dir
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Destination folder is required for Restore Elsewhere".to_string())?;
            let base_name = archive_src
                .file_name()
                .ok_or_else(|| "Invalid archived filename".to_string())?;
            PathBuf::from(dir).join(base_name)
        }
        _ => PathBuf::from(&source_path),
    };

    let dest_exists = dest.exists();
    if dest_exists && matches!(conflict_mode, RestoreConflictMode::FailIfExists | RestoreConflictMode::RestoreElsewhere) {
        return Ok(RestoreResponse::Conflict {
            existing_path: dest.to_string_lossy().into_owned(),
            is_dir: item_type == "folder",
        });
    }

    if conflict_mode == RestoreConflictMode::Merge && dest_exists && !dest.is_dir() {
        return Err("Merge is only supported for folders".into());
    }

    let (expected_bytes, expected_files, _) = measure_tree(&archive_src)?;
    let now = Instant::now();
    let mut tracker = CopyTracker {
        item_id,
        op: "restore",
        item_path: &source_path,
        total_bytes: expected_bytes,
        total_files: expected_files,
        bytes_copied: 0,
        files_copied: 0,
        last_emit: now,
        last_speed_at: now,
        last_speed_bytes: 0,
        speed_bps: 0.0,
        cancel,
        on_progress: &mut on_progress,
    };
    tracker.emit(true);

    if conflict_mode == RestoreConflictMode::Merge && dest_exists {
        merge_tree_verified(&archive_src, &dest, &mut tracker)?;
    } else {
        let part_dest = part_sibling(&dest);
        let _ = remove_path_if_exists(&part_dest);
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create restore parent folder: {e}"))?;
        }
        if let Err(err) = copy_tree_streaming(&archive_src, &part_dest, &mut tracker) {
            let _ = remove_path_if_exists(&part_dest);
            return Err(err);
        }
        if let Err(err) = tracker.check_cancel() {
            let _ = remove_path_if_exists(&part_dest);
            return Err(err);
        }
        let (copied_bytes, copied_files, _) = match measure_tree(&part_dest) {
            Ok(v) => v,
            Err(err) => {
                let _ = remove_path_if_exists(&part_dest);
                return Err(err);
            }
        };
        if copied_files != expected_files || copied_bytes != expected_bytes {
            let _ = remove_path_if_exists(&part_dest);
            return Err(format!(
                "Restore verification failed (expected {expected_files} files / {expected_bytes} bytes, got {copied_files} files / {copied_bytes} bytes). Archive copy was preserved."
            ));
        }

        if dest_exists && conflict_mode == RestoreConflictMode::Overwrite {
            let bak = bak_sibling(&dest);
            let _ = remove_path_if_exists(&bak);
            fs::rename(&dest, &bak)
                .map_err(|e| {
                    let _ = remove_path_if_exists(&part_dest);
                    format!("Failed to stage existing destination for overwrite: {e}")
                })?;
            if let Err(e) = fs::rename(&part_dest, &dest) {
                let _ = fs::rename(&bak, &dest);
                let _ = remove_path_if_exists(&part_dest);
                return Err(format!("Failed to commit restored item: {e}"));
            }
            let _ = remove_path_if_exists(&bak);
        } else if let Err(e) = fs::rename(&part_dest, &dest) {
            let _ = remove_path_if_exists(&part_dest);
            return Err(format!("Failed to commit restored item: {e}"));
        }
    }

    tracker.emit(true);

    // Delete archived copy, prune empty scaffold folders, and remove tracking DB record.
    let _ = remove_path_if_exists(&archive_src);
    prune_empty_archive_parents(&archive_src, &target_root);
    conn.execute("DELETE FROM archived_items WHERE id = ?1", params![item_id])
        .map_err(|e| format!("Restored files, but failed to remove DB record: {e}"))?;

    Ok(RestoreResponse::Restored {
        item_id: item_id.to_string(),
        restored_path: dest.to_string_lossy().into_owned(),
        size_bytes: expected_bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_workspace(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("spacelens_archive_{name}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn mirrors_windows_unix_and_unc_paths_safely() {
        assert_eq!(mirror_relative_path(r"D:\Games\Title").unwrap(), "D/Games/Title");
        assert_eq!(
            mirror_relative_path("/home/alex/Videos/clip.mp4").unwrap(),
            "home/alex/Videos/clip.mp4"
        );
        assert_eq!(
            mirror_relative_path(r"\\nas\cold\Projects\Film").unwrap(),
            "nas/cold/Projects/Film"
        );
        assert!(mirror_relative_path(r"D:\Games\..\secret").is_err());
    }

    #[test]
    fn archives_verifies_restores_and_handles_conflicts() {
        let ws = temp_workspace("roundtrip");
        let db = ws.join("spacelens.db");
        let cold = ws.join("cold_drive");
        let src_dir = ws.join("Games").join("FH6");
        let cancel = AtomicBool::new(false);
        fs::create_dir_all(&cold).unwrap();
        fs::create_dir_all(&src_dir).unwrap();
        fs::write(src_dir.join("pak0.bin"), b"0123456789abcdef").unwrap();
        fs::write(src_dir.join("readme.txt"), b"hello").unwrap();

        let tgt = add_target(&db, "Cold NAS", &cold.to_string_lossy()).unwrap();
        let archived =
            archive_item(&db, &src_dir.to_string_lossy(), &tgt.id, &cancel, |_| {}).unwrap();

        assert!(!src_dir.exists(), "source should be deleted after verify+rename");
        assert!(Path::new(&archived.target_full_path).exists());
        assert_eq!(archived.status, ArchiveStatus::Healthy);
        assert_eq!(archived.file_count, 2);
        assert_eq!(archived.size_bytes, 21);

        // Create conflicting folder at source_path before restoring
        fs::create_dir_all(&src_dir).unwrap();
        fs::write(src_dir.join("extra.txt"), b"keep-on-merge").unwrap();

        let conflict = restore_item(
            &db,
            &archived.id,
            RestoreConflictMode::FailIfExists,
            None,
            &cancel,
            |_| {},
        )
        .unwrap();
        assert!(matches!(conflict, RestoreResponse::Conflict { is_dir: true, .. }));

        // Merge should keep extra.txt AND restore pak0.bin + readme.txt, removing archive & DB row
        let restored = restore_item(
            &db,
            &archived.id,
            RestoreConflictMode::Merge,
            None,
            &cancel,
            |_| {},
        )
        .unwrap();
        assert!(matches!(restored, RestoreResponse::Restored { .. }));
        assert!(src_dir.join("pak0.bin").exists());
        assert!(src_dir.join("extra.txt").exists());
        assert!(!Path::new(&archived.target_full_path).exists());
        assert!(list_archived_items(&db).unwrap().is_empty());

        let _ = fs::remove_dir_all(&ws);
    }

    #[test]
    fn health_check_distinguishes_offline_root_and_missing_item() {
        let ws = temp_workspace("health");
        let db = ws.join("spacelens.db");
        let cold = ws.join("cold_drive");
        let src_file = ws.join("clip.mp4");
        let cancel = AtomicBool::new(false);
        fs::create_dir_all(&cold).unwrap();
        fs::write(&src_file, b"video-data").unwrap();

        let tgt = add_target(&db, "Backup HDD", &cold.to_string_lossy()).unwrap();
        let archived =
            archive_item(&db, &src_file.to_string_lossy(), &tgt.id, &cancel, |_| {}).unwrap();

        // Externally delete archived file while target root remains online -> missing
        fs::remove_file(&archived.target_full_path).unwrap();
        let checked = refresh_archive_health(&db).unwrap();
        assert_eq!(checked[0].status, ArchiveStatus::Missing);

        // Unplug target root -> offline_root; break_association must refuse!
        fs::remove_dir_all(&cold).unwrap();
        let offline = refresh_archive_health(&db).unwrap();
        assert_eq!(offline[0].status, ArchiveStatus::OfflineRoot);
        assert!(break_association(&db, &archived.id).is_err());

        // Bring root back online -> missing again; break_association succeeds
        fs::create_dir_all(&cold).unwrap();
        let missing = refresh_archive_health(&db).unwrap();
        assert_eq!(missing[0].status, ArchiveStatus::Missing);
        break_association(&db, &archived.id).unwrap();
        assert!(list_archived_items(&db).unwrap().is_empty());

        let _ = fs::remove_dir_all(&ws);
    }

    #[test]
    fn creates_managed_namespace_readme_and_marker() {
        let ws = temp_workspace("namespace");
        let db = ws.join("spacelens.db");
        let root = ws.join("archive_drive");
        let src_file = ws.join("movie.mkv");
        let cancel = AtomicBool::new(false);
        fs::create_dir_all(&root).unwrap();
        fs::write(&src_file, b"payload").unwrap();

        let tgt = add_target(&db, "Media Vault", &root.to_string_lossy()).unwrap();
        let ns_dir = root.join(ARCHIVE_NAMESPACE_DIR);
        let readme_path = ns_dir.join(ARCHIVE_README_FILE);
        let marker_path = ns_dir.join(ARCHIVE_MARKER_FILE);

        assert!(ns_dir.is_dir());
        assert!(readme_path.is_file());
        assert!(marker_path.is_file());
        let marker = fs::read_to_string(&marker_path).unwrap();
        assert!(marker.contains("\"app\": \"SpaceLens\""));
        assert!(marker.contains(&tgt.id));
        assert!(marker.contains("Media Vault"));

        // Customizing README.txt must not be overwritten on update_target
        fs::write(&readme_path, "Custom note").unwrap();
        update_target(&db, &tgt.id, "Renamed \"Vault\"", &root.to_string_lossy()).unwrap();
        assert_eq!(fs::read_to_string(&readme_path).unwrap(), "Custom note");
        let updated_marker = fs::read_to_string(&marker_path).unwrap();
        assert!(updated_marker.contains(r#"Renamed \"Vault\""#));

        // Archived items must live inside spacelens/
        let archived =
            archive_item(&db, &src_file.to_string_lossy(), &tgt.id, &cancel, |_| {}).unwrap();
        assert!(archived.target_relative_path.starts_with("spacelens/"));
        assert!(Path::new(&archived.target_full_path).starts_with(&ns_dir));

        // Removing target after clearing tracking leaves spacelens/ untouched
        break_association(&db, &archived.id).unwrap();
        remove_target(&db, &tgt.id).unwrap();
        assert!(ns_dir.is_dir());
        assert!(readme_path.is_file());

        let _ = fs::remove_dir_all(&ws);
    }

    #[test]
    fn cancels_archive_cleanly_leaving_source_intact() {
        let ws = temp_workspace("cancel");
        let db = ws.join("spacelens.db");
        let root = ws.join("archive_drive");
        let src_file = ws.join("huge.bin");
        let cancel = AtomicBool::new(false);
        fs::create_dir_all(&root).unwrap();
        fs::write(&src_file, b"keep-me-safe").unwrap();

        let tgt = add_target(&db, "Backup", &root.to_string_lossy()).unwrap();
        let res = archive_item(&db, &src_file.to_string_lossy(), &tgt.id, &cancel, |p| {
            assert!(!p.item_id.is_empty());
            cancel.store(true, Ordering::Relaxed);
        });
        assert_eq!(res.unwrap_err(), "Archive cancelled");
        assert!(src_file.exists(), "source must remain intact on cancel");
        assert!(list_archived_items(&db).unwrap().is_empty(), "in_progress row must be removed");

        let _ = fs::remove_dir_all(&ws);
    }

    #[test]
    fn prunes_empty_scaffold_dirs_on_delete_and_preserves_namespace() {
        let ws = temp_workspace("prune");
        let db = ws.join("spacelens.db");
        let root = ws.join("smb_root");
        let nested_src = ws.join("deep").join("models").join("diffusion_models");
        let src_file = nested_src.join("model.safetensors");
        let cancel = AtomicBool::new(false);
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(&nested_src).unwrap();
        fs::write(&src_file, b"weights").unwrap();

        let tgt = add_target(&db, "SMB Share", &root.to_string_lossy()).unwrap();
        let archived =
            archive_item(&db, &src_file.to_string_lossy(), &tgt.id, &cancel, |_| {}).unwrap();
        let ns_dir = root.join(ARCHIVE_NAMESPACE_DIR);
        let archived_parent = Path::new(&archived.target_full_path).parent().unwrap().to_path_buf();
        assert!(archived_parent.is_dir());

        // Simulate OS delete of the archived file, then finalize
        fs::remove_file(&archived.target_full_path).unwrap();
        finalize_deleted_archive(&db, &archived.id).unwrap();

        assert!(!archived_parent.exists(), "empty scaffold dirs should be pruned");
        assert!(ns_dir.is_dir(), "spacelens namespace dir must remain");
        assert!(ns_dir.join(ARCHIVE_README_FILE).is_file());
        assert!(ns_dir.join(ARCHIVE_MARKER_FILE).is_file());
        assert!(list_archived_items(&db).unwrap().is_empty());

        let _ = fs::remove_dir_all(&ws);
    }
}
