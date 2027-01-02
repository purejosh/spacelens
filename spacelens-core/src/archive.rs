use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

const COPY_BUF_SIZE: usize = 1024 * 1024; // 1 MiB streaming buffer
const TAIL_HASH_SIZE: u64 = 4 * 1024 * 1024; // 4 MiB tail chunk verification
const HEAD_HASH_SIZE: u64 = 64 * 1024; // 64 KiB head chunk verification (when file > tail)
const CHECKPOINT_INTERVAL_MS: u128 = 2000;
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
    Interrupted,
}

impl ArchiveStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Healthy => "healthy",
            Self::OfflineRoot => "offline_root",
            Self::Missing => "missing",
            Self::InProgress => "in_progress",
            Self::Interrupted => "interrupted",
        }
    }

    fn from_db(s: &str) -> Self {
        match s {
            "healthy" => Self::Healthy,
            "offline_root" => Self::OfflineRoot,
            "missing" => Self::Missing,
            "in_progress" => Self::InProgress,
            "interrupted" => Self::Interrupted,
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
    pub bytes_copied: Option<u64>,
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
    pub resumed_from_bytes: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub phase: Option<String>,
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
    let _ = conn.busy_timeout(std::time::Duration::from_secs(5));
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
             status TEXT NOT NULL CHECK(status IN ('healthy','offline_root','missing','in_progress','interrupted')),
             FOREIGN KEY (target_root_id) REFERENCES archive_targets(id) ON DELETE CASCADE
         );",
    )
    .map_err(|e| format!("Failed to initialize archive schema: {e}"))?;

    // Migrate pre-0.6.0 databases whose status CHECK constraint lacks 'interrupted'.
    let table_sql: String = conn
        .query_row(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'archived_items'",
            [],
            |r| r.get(0),
        )
        .unwrap_or_default();
    if !table_sql.contains("'interrupted'") {
        conn.execute_batch(
            "PRAGMA foreign_keys = OFF;
             BEGIN TRANSACTION;
             CREATE TABLE archived_items_v2 (
                 id TEXT PRIMARY KEY,
                 source_path TEXT NOT NULL,
                 target_root_id TEXT NOT NULL,
                 target_relative_path TEXT NOT NULL,
                 item_type TEXT NOT NULL CHECK(item_type IN ('file','folder')),
                 size_bytes INTEGER NOT NULL,
                 file_count INTEGER NOT NULL,
                 archived_at INTEGER NOT NULL,
                 status TEXT NOT NULL CHECK(status IN ('healthy','offline_root','missing','in_progress','interrupted')),
                 FOREIGN KEY (target_root_id) REFERENCES archive_targets(id) ON DELETE CASCADE
             );
             INSERT INTO archived_items_v2
                 (id, source_path, target_root_id, target_relative_path, item_type, size_bytes, file_count, archived_at, status)
             SELECT id, source_path, target_root_id, target_relative_path, item_type, size_bytes, file_count, archived_at, status
             FROM archived_items;
             DROP TABLE archived_items;
             ALTER TABLE archived_items_v2 RENAME TO archived_items;
             COMMIT;
             PRAGMA foreign_keys = ON;",
        )
        .map_err(|e| format!("Failed to migrate archive schema: {e}"))?;
    }

    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS transfer_checkpoints (
             item_id TEXT PRIMARY KEY,
             source_size INTEGER NOT NULL,
             source_mtime_ms INTEGER NOT NULL,
             bytes_copied INTEGER NOT NULL,
             files_copied INTEGER NOT NULL,
             tail_sha256 TEXT,
             updated_at INTEGER NOT NULL,
             FOREIGN KEY (item_id) REFERENCES archived_items(id) ON DELETE CASCADE
         );
         CREATE TABLE IF NOT EXISTS transfer_files (
             item_id TEXT NOT NULL,
             rel_path TEXT NOT NULL,
             size_bytes INTEGER NOT NULL,
             mtime_ms INTEGER NOT NULL,
             completed INTEGER NOT NULL DEFAULT 0,
             PRIMARY KEY (item_id, rel_path),
             FOREIGN KEY (item_id) REFERENCES archived_items(id) ON DELETE CASCADE
         );",
    )
    .map_err(|e| format!("Failed to initialize checkpoint schema: {e}"))?;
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
                    i.archived_at, i.status, c.bytes_copied
             FROM archived_items i
             JOIN archive_targets t ON t.id = i.target_root_id
             LEFT JOIN transfer_checkpoints c ON c.item_id = i.id
             ORDER BY i.archived_at DESC",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            let root_path: String = row.get(4)?;
            let rel: String = row.get(5)?;
            let full = join_target_path(&root_path, &rel).to_string_lossy().into_owned();
            let status_str: String = row.get(10)?;
            let bytes_copied: Option<i64> = row.get(11)?;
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
                bytes_copied: bytes_copied.map(|b| b.max(0) as u64),
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

/// Transition any orphaned `in_progress` rows (left behind after a crash or forced close)
/// to `interrupted` so the UI offers Resume or Cancel & Clean Up instead of a stuck spinner.
pub fn recover_interrupted_transfers(db_path: &Path) -> Result<usize, String> {
    let conn = open_db(db_path)?;
    let changed = conn
        .execute(
            "UPDATE archived_items SET status = ?1 WHERE status = ?2",
            params![
                ArchiveStatus::Interrupted.as_str(),
                ArchiveStatus::InProgress.as_str()
            ],
        )
        .map_err(|e| e.to_string())?;
    Ok(changed)
}

/// Check reachability of each target root once, then verify each tracked archived item exists.
/// Never scans unrelated files on target roots.
pub fn refresh_archive_health(db_path: &Path) -> Result<Vec<ArchivedItem>, String> {
    refresh_archive_health_with_active(db_path, &[])
}

/// Same as `refresh_archive_health`, but converts any `in_progress` item whose ID is not in
/// `active_ids` into `interrupted`.
pub fn refresh_archive_health_with_active(
    db_path: &Path,
    active_ids: &[String],
) -> Result<Vec<ArchivedItem>, String> {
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
            if !active_ids.iter().any(|a| a == &id) {
                conn.execute(
                    "UPDATE archived_items SET status = ?1 WHERE id = ?2",
                    params![ArchiveStatus::Interrupted.as_str(), id],
                )
                .map_err(|e| e.to_string())?;
            }
            continue;
        }
        if current_status == ArchiveStatus::Interrupted.as_str() {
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

/// Remove an interrupted transfer's `.spacelens_part` staging file/folder, prune empty
/// scaffold parent folders, and delete its SQLite tracking record + checkpoints.
/// Never touches the original source file.
pub fn discard_interrupted_archive(db_path: &Path, item_id: &str) -> Result<(), String> {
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

    if status_str != ArchiveStatus::Interrupted.as_str()
        && status_str != ArchiveStatus::InProgress.as_str()
    {
        return Err("Only interrupted transfers can be discarded".into());
    }

    if is_target_online(&root_path) {
        let dest = join_target_path(&root_path, &rel_path);
        let part_dest = part_sibling(&dest);
        let _ = remove_path_if_exists(&part_dest);
        prune_empty_archive_parents(&dest, &root_path);
    }

    conn.execute("DELETE FROM archived_items WHERE id = ?1", params![item_id])
        .map_err(|e| e.to_string())?;
    Ok(())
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

const SHA256_K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

struct Sha256 {
    state: [u32; 8],
    buf: [u8; 64],
    buf_len: usize,
    total_len: u64,
}

impl Sha256 {
    fn new() -> Self {
        Self {
            state: [
                0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
                0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
            ],
            buf: [0u8; 64],
            buf_len: 0,
            total_len: 0,
        }
    }

    fn compress(state: &mut [u32; 8], block: &[u8; 64]) {
        let mut w = [0u32; 64];
        for (i, word) in w[..16].iter_mut().enumerate() {
            let j = i * 4;
            *word = u32::from_be_bytes([block[j], block[j + 1], block[j + 2], block[j + 3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = *state;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = h
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(SHA256_K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);
            h = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }
        state[0] = state[0].wrapping_add(a);
        state[1] = state[1].wrapping_add(b);
        state[2] = state[2].wrapping_add(c);
        state[3] = state[3].wrapping_add(d);
        state[4] = state[4].wrapping_add(e);
        state[5] = state[5].wrapping_add(f);
        state[6] = state[6].wrapping_add(g);
        state[7] = state[7].wrapping_add(h);
    }

    fn update(&mut self, mut data: &[u8]) {
        self.total_len += data.len() as u64;
        if self.buf_len > 0 {
            let need = 64 - self.buf_len;
            let take = need.min(data.len());
            self.buf[self.buf_len..self.buf_len + take].copy_from_slice(&data[..take]);
            self.buf_len += take;
            data = &data[take..];
            if self.buf_len == 64 {
                Self::compress(&mut self.state, &self.buf);
                self.buf_len = 0;
            }
        }
        while data.len() >= 64 {
            let block: &[u8; 64] = data[..64].try_into().unwrap();
            Self::compress(&mut self.state, block);
            data = &data[64..];
        }
        if !data.is_empty() {
            self.buf[..data.len()].copy_from_slice(data);
            self.buf_len = data.len();
        }
    }

    fn finalize(mut self) -> [u8; 32] {
        let bit_len = self.total_len.wrapping_mul(8);
        self.buf[self.buf_len] = 0x80;
        self.buf_len += 1;
        if self.buf_len > 56 {
            self.buf[self.buf_len..].fill(0);
            Self::compress(&mut self.state, &self.buf);
            self.buf_len = 0;
        }
        self.buf[self.buf_len..56].fill(0);
        self.buf[56..64].copy_from_slice(&bit_len.to_be_bytes());
        Self::compress(&mut self.state, &self.buf);
        let mut out = [0u8; 32];
        for (i, word) in self.state.iter().enumerate() {
            out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
        }
        out
    }
}

fn sha256_hex(bytes: &[u8; 32]) -> String {
    let mut s = String::with_capacity(64);
    for b in bytes {
        s.push_str(&format!("{b:02x}"));
    }
    s
}

fn file_mtime_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn hash_file_slice(file: &mut File, offset: u64, len: u64) -> Result<[u8; 32], String> {
    file.seek(SeekFrom::Start(offset))
        .map_err(|e| format!("Failed to seek for hash verification: {e}"))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; COPY_BUF_SIZE.min(len.max(1) as usize)];
    let mut remaining = len;
    while remaining > 0 {
        let want = (buf.len() as u64).min(remaining) as usize;
        let n = file
            .read(&mut buf[..want])
            .map_err(|e| format!("Failed to read for hash verification: {e}"))?;
        if n == 0 {
            return Err("Unexpected EOF during resume hash verification".into());
        }
        hasher.update(&buf[..n]);
        remaining -= n as u64;
    }
    Ok(hasher.finalize())
}

/// Verify that the existing bytes `[0..existing_len]` of `dst` match `src` using:
/// - SHA-256 of the trailing chunk (up to 4 MiB ending at `existing_len`)
/// - SHA-256 of the leading 64 KiB (when `existing_len > TAIL_HASH_SIZE`)
/// - Optional stored checkpoint SHA-256 when `stored_bytes == Some(existing_len)`
fn verify_partial_offset(
    src: &mut File,
    src_len: u64,
    dst: &mut File,
    existing_len: u64,
    stored_checkpoint: Option<(u64, &str)>,
) -> Result<bool, String> {
    if existing_len == 0 || existing_len > src_len {
        return Ok(false);
    }

    let tail_len = existing_len.min(TAIL_HASH_SIZE);
    let tail_offset = existing_len - tail_len;
    let src_tail = hash_file_slice(src, tail_offset, tail_len)?;
    let dst_tail = hash_file_slice(dst, tail_offset, tail_len)?;
    if src_tail != dst_tail {
        return Ok(false);
    }
    if let Some((stored_bytes, stored_hex)) = stored_checkpoint {
        if stored_bytes == existing_len && sha256_hex(&dst_tail) != stored_hex {
            return Ok(false);
        }
    }

    if existing_len > TAIL_HASH_SIZE {
        let head_len = existing_len.min(HEAD_HASH_SIZE);
        let src_head = hash_file_slice(src, 0, head_len)?;
        let dst_head = hash_file_slice(dst, 0, head_len)?;
        if src_head != dst_head {
            return Ok(false);
        }
    }

    Ok(true)
}

#[derive(Debug, Clone)]
struct StoredCheckpoint {
    source_size: u64,
    source_mtime_ms: u64,
    bytes_copied: u64,
    tail_sha256: Option<String>,
}

struct ResumeCtx<'a> {
    conn: &'a Connection,
    item_id: &'a str,
    is_single_file: bool,
    source_size: u64,
    source_mtime_ms: u64,
    checkpoint: Option<StoredCheckpoint>,
    last_db_save: Instant,
    paused_tail_hex: Option<String>,
}

impl<'a> ResumeCtx<'a> {
    fn save_progress(&mut self, bytes_copied: u64, files_copied: u64, tail_hex: Option<&str>) {
        let _ = self.conn.execute(
            "INSERT INTO transfer_checkpoints
             (item_id, source_size, source_mtime_ms, bytes_copied, files_copied, tail_sha256, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(item_id) DO UPDATE SET
               source_size = excluded.source_size,
               source_mtime_ms = excluded.source_mtime_ms,
               bytes_copied = excluded.bytes_copied,
               files_copied = excluded.files_copied,
               tail_sha256 = COALESCE(excluded.tail_sha256, transfer_checkpoints.tail_sha256),
               updated_at = excluded.updated_at",
            params![
                self.item_id,
                self.source_size as i64,
                self.source_mtime_ms as i64,
                bytes_copied as i64,
                files_copied as i64,
                tail_hex,
                now_ms() as i64
            ],
        );
        self.last_db_save = Instant::now();
    }

    fn is_file_completed(&self, rel_path: &str, size_bytes: u64, mtime_ms: u64) -> bool {
        self.conn
            .query_row(
                "SELECT size_bytes, mtime_ms, completed FROM transfer_files
                 WHERE item_id = ?1 AND rel_path = ?2",
                params![self.item_id, rel_path],
                |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?)),
            )
            .map(|(sz, mt, done)| done == 1 && sz as u64 == size_bytes && mt as u64 == mtime_ms)
            .unwrap_or(false)
    }

    fn mark_file_completed(&self, rel_path: &str, size_bytes: u64, mtime_ms: u64) {
        let _ = self.conn.execute(
            "INSERT INTO transfer_files (item_id, rel_path, size_bytes, mtime_ms, completed)
             VALUES (?1, ?2, ?3, ?4, 1)
             ON CONFLICT(item_id, rel_path) DO UPDATE SET
               size_bytes = excluded.size_bytes,
               mtime_ms = excluded.mtime_ms,
               completed = 1",
            params![self.item_id, rel_path, size_bytes as i64, mtime_ms as i64],
        );
    }
}

/// Live, thread-safe aggregate bandwidth limiter shared across active transfers.
/// Setting `bytes_per_sec` to `0` disables throttling immediately (including for
/// transfers that are already in flight).
pub struct BandwidthLimiter {
    bytes_per_sec: AtomicU64,
    next_slot: Mutex<Instant>,
}

impl BandwidthLimiter {
    pub fn new(bytes_per_sec: u64) -> Self {
        Self {
            bytes_per_sec: AtomicU64::new(bytes_per_sec),
            next_slot: Mutex::new(Instant::now()),
        }
    }

    pub fn set_bytes_per_sec(&self, bytes_per_sec: u64) {
        self.bytes_per_sec.store(bytes_per_sec, Ordering::Relaxed);
        if bytes_per_sec == 0 {
            if let Ok(mut next) = self.next_slot.lock() {
                *next = Instant::now();
            }
        }
    }

    pub fn bytes_per_sec(&self) -> u64 {
        self.bytes_per_sec.load(Ordering::Relaxed)
    }

    pub fn throttle(&self, bytes: u64, cancel: &AtomicBool, pause: &AtomicBool) {
        if bytes == 0 {
            return;
        }
        let limit = self.bytes_per_sec.load(Ordering::Relaxed);
        if limit == 0 {
            return;
        }
        let slice_dur = Duration::from_secs_f64((bytes as f64) / (limit as f64));
        let wait_until = {
            let mut next = self.next_slot.lock().unwrap_or_else(|e| e.into_inner());
            let now = Instant::now();
            let base = if *next > now { *next } else { now };
            // Cap accumulated sleep debt so live limit increases respond promptly.
            let target = (base + slice_dur).min(now + Duration::from_millis(500));
            *next = target;
            target
        };
        loop {
            if cancel.load(Ordering::Relaxed)
                || pause.load(Ordering::Relaxed)
                || self.bytes_per_sec.load(Ordering::Relaxed) == 0
            {
                break;
            }
            let now = Instant::now();
            if now >= wait_until {
                break;
            }
            let rem = wait_until - now;
            std::thread::sleep(rem.min(Duration::from_millis(35)));
        }
    }
}

struct CopyTracker<'a> {
    item_id: &'a str,
    op: &'a str,
    item_path: &'a str,
    total_bytes: u64,
    total_files: u64,
    bytes_copied: u64,
    files_copied: u64,
    resumed_from_bytes: u64,
    last_emit: Instant,
    last_speed_at: Instant,
    last_speed_bytes: u64,
    speed_bps: f64,
    cancel: &'a AtomicBool,
    pause: &'a AtomicBool,
    limiter: Option<&'a BandwidthLimiter>,
    on_progress: &'a mut dyn FnMut(ArchiveProgress),
}

impl<'a> CopyTracker<'a> {
    fn is_cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }

    fn is_paused(&self) -> bool {
        self.pause.load(Ordering::Relaxed)
    }

    fn check_cancel(&self) -> Result<(), String> {
        let label = if self.op == "archive" { "Archive" } else { "Restore" };
        if self.is_cancelled() {
            Err(format!("{label} cancelled"))
        } else if self.is_paused() {
            Err(format!("{label} paused"))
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
                resumed_from_bytes: self.resumed_from_bytes,
                phase: None,
            });
            self.last_emit = Instant::now();
        }
    }

    fn emit_verifying(&mut self, estimated_bytes: u64) {
        (self.on_progress)(ArchiveProgress {
            item_id: self.item_id.to_string(),
            op: self.op.to_string(),
            item_path: self.item_path.to_string(),
            bytes_copied: estimated_bytes,
            total_bytes: self.total_bytes,
            files_copied: self.files_copied,
            total_files: self.total_files,
            bytes_per_sec: 0,
            resumed_from_bytes: 0,
            phase: Some("verifying".to_string()),
        });
        self.last_emit = Instant::now();
    }
}

fn copy_file_streaming(src: &Path, dst: &Path, tracker: &mut CopyTracker<'_>) -> Result<(), String> {
    copy_file_resumable(src, dst, "", tracker, None)
}

fn copy_file_resumable(
    src: &Path,
    dst: &Path,
    rel_key: &str,
    tracker: &mut CopyTracker<'_>,
    mut resume_ctx: Option<&mut ResumeCtx<'_>>,
) -> Result<(), String> {
    tracker.check_cancel()?;
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create destination folder {}: {e}", parent.display()))?;
    }

    let src_meta = fs::metadata(src).map_err(|e| format!("Failed to stat {}: {e}", src.display()))?;
    let src_len = src_meta.len();
    let src_mtime = file_mtime_ms(&src_meta);

    // Fast skip for already-verified completed files in a resumed folder archive.
    if let Some(ctx) = resume_ctx.as_deref() {
        if !ctx.is_single_file && !rel_key.is_empty() && ctx.is_file_completed(rel_key, src_len, src_mtime) {
            if let Ok(dst_meta) = fs::metadata(dst) {
                if dst_meta.len() == src_len {
                    tracker.bytes_copied += src_len;
                    tracker.resumed_from_bytes += src_len;
                    tracker.last_speed_bytes = tracker.bytes_copied;
                    tracker.last_speed_at = Instant::now();
                    tracker.files_copied += 1;
                    tracker.emit(true);
                    return Ok(());
                }
            }
        }
    }

    let mut reader =
        File::open(src).map_err(|e| format!("Failed to open {}: {e}", src.display()))?;

    let mut writer: Option<File> = None;

    if src_len > 0 && dst.exists() {
        let can_try_resume = match resume_ctx.as_deref() {
            Some(ctx) => {
                if ctx.is_single_file {
                    match &ctx.checkpoint {
                        Some(cp) => cp.source_size == src_len && cp.source_mtime_ms == src_mtime,
                        None => true, // Legacy 0.5.x partial file: still verify head+tail SHA-256!
                    }
                } else {
                    true
                }
            }
            None => false,
        };

        if can_try_resume {
            if let Ok(mut existing) = OpenOptions::new().read(true).write(true).open(dst) {
                let existing_len = existing.metadata().map(|m| m.len()).unwrap_or(0);
                let stored_tail = resume_ctx.as_deref().and_then(|ctx| {
                    if ctx.is_single_file {
                        ctx.checkpoint
                            .as_ref()
                            .and_then(|cp| cp.tail_sha256.as_deref().map(|h| (cp.bytes_copied, h)))
                    } else {
                        None
                    }
                });
                tracker.emit_verifying(tracker.bytes_copied.saturating_add(existing_len));
                let verified = verify_partial_offset(
                    &mut reader,
                    src_len,
                    &mut existing,
                    existing_len,
                    stored_tail,
                )
                .unwrap_or(false);

                if verified {
                    if existing_len == src_len {
                        tracker.bytes_copied += src_len;
                        tracker.resumed_from_bytes += src_len;
                        tracker.last_speed_bytes = tracker.bytes_copied;
                        tracker.last_speed_at = Instant::now();
                        tracker.files_copied += 1;
                        if let Some(ctx) = resume_ctx.as_deref_mut() {
                            if !ctx.is_single_file && !rel_key.is_empty() {
                                ctx.mark_file_completed(rel_key, src_len, src_mtime);
                            }
                            ctx.save_progress(tracker.bytes_copied, tracker.files_copied, None);
                        }
                        tracker.emit(true);
                        return Ok(());
                    }
                    if reader.seek(SeekFrom::Start(existing_len)).is_ok()
                        && existing.seek(SeekFrom::Start(existing_len)).is_ok()
                    {
                        tracker.bytes_copied += existing_len;
                        tracker.resumed_from_bytes += existing_len;
                        tracker.last_speed_bytes = tracker.bytes_copied;
                        tracker.last_speed_at = Instant::now();
                        tracker.emit(true);
                        writer = Some(existing);
                    }
                }
            }
        }
    }

    let mut writer = match writer {
        Some(f) => f,
        None => {
            reader
                .seek(SeekFrom::Start(0))
                .map_err(|e| format!("Failed to rewind {}: {e}", src.display()))?;
            File::create(dst).map_err(|e| format!("Failed to create {}: {e}", dst.display()))?
        }
    };

    const WRITE_SLICE_SIZE: usize = 256 * 1024;
    let mut buf = vec![0u8; COPY_BUF_SIZE];

    loop {
        if let Err(err) = tracker.check_cancel() {
            if tracker.is_cancelled() {
                // Truncating to 0 lets SMB clients discard unflushed dirty writes before unlink.
                let _ = writer.set_len(0);
                drop(writer);
                drop(reader);
            } else if tracker.is_paused() {
                // Drop handles immediately without stalling on sync_all or tail read-back;
                // resume always verifies head+tail SHA-256 directly between source and partial file.
                drop(writer);
                drop(reader);
                if let Some(ctx) = resume_ctx.as_deref_mut() {
                    ctx.paused_tail_hex = None;
                    ctx.save_progress(tracker.bytes_copied, tracker.files_copied, None);
                }
            }
            return Err(err);
        }

        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("Read error on {}: {e}", src.display()))?;
        if n == 0 {
            break;
        }
        let mut written = 0usize;
        while written < n {
            if let Err(err) = tracker.check_cancel() {
                if tracker.is_cancelled() {
                    let _ = writer.set_len(0);
                    drop(writer);
                    drop(reader);
                } else if tracker.is_paused() {
                    drop(writer);
                    drop(reader);
                    if let Some(ctx) = resume_ctx.as_deref_mut() {
                        ctx.paused_tail_hex = None;
                        ctx.save_progress(tracker.bytes_copied, tracker.files_copied, None);
                    }
                }
                return Err(err);
            }
            let end = (written + WRITE_SLICE_SIZE).min(n);
            writer
                .write_all(&buf[written..end])
                .map_err(|e| format!("Write error on {}: {e}", dst.display()))?;
            let delta = (end - written) as u64;
            written = end;
            tracker.bytes_copied += delta;
            if let Some(limiter) = tracker.limiter {
                limiter.throttle(delta, tracker.cancel, tracker.pause);
            }
            if let Some(ctx) = resume_ctx.as_deref_mut() {
                if ctx.last_db_save.elapsed().as_millis() >= CHECKPOINT_INTERVAL_MS {
                    ctx.save_progress(tracker.bytes_copied, tracker.files_copied, None);
                }
            }
            tracker.emit(false);
        }
    }

    writer
        .sync_all()
        .map_err(|e| format!("Failed to flush {}: {e}", dst.display()))?;
    tracker.files_copied += 1;
    if let Some(ctx) = resume_ctx.as_deref_mut() {
        if !ctx.is_single_file && !rel_key.is_empty() {
            ctx.mark_file_completed(rel_key, src_len, src_mtime);
        }
        ctx.save_progress(tracker.bytes_copied, tracker.files_copied, None);
    }
    tracker.emit(false);
    Ok(())
}

fn copy_tree_resumable(
    src: &Path,
    dst: &Path,
    tracker: &mut CopyTracker<'_>,
    mut resume_ctx: Option<&mut ResumeCtx<'_>>,
) -> Result<(), String> {
    tracker.check_cancel()?;
    let meta = fs::symlink_metadata(src).map_err(|e| e.to_string())?;
    if !meta.is_dir() {
        return copy_file_resumable(src, dst, "", tracker, resume_ctx);
    }
    fs::create_dir_all(dst)
        .map_err(|e| format!("Failed to create folder {}: {e}", dst.display()))?;
    let mut stack = vec![(src.to_path_buf(), dst.to_path_buf(), String::new())];

    while let Some((cur_src, cur_dst, cur_rel)) = stack.pop() {
        tracker.check_cancel()?;
        let entries = fs::read_dir(&cur_src)
            .map_err(|e| format!("Failed to read {}: {e}", cur_src.display()))?;
        for entry in entries {
            tracker.check_cancel()?;
            let entry = entry.map_err(|e| e.to_string())?;
            let fname = entry.file_name();
            let sp = entry.path();
            let dp = cur_dst.join(&fname);
            let rel_key = if cur_rel.is_empty() {
                fname.to_string_lossy().into_owned()
            } else {
                format!("{cur_rel}/{}", fname.to_string_lossy())
            };
            let em = fs::symlink_metadata(&sp).map_err(|e| e.to_string())?;
            if em.file_type().is_symlink() {
                continue;
            }
            if em.is_dir() {
                fs::create_dir_all(&dp)
                    .map_err(|e| format!("Failed to create {}: {e}", dp.display()))?;
                stack.push((sp, dp, rel_key));
            } else {
                copy_file_resumable(&sp, &dp, &rel_key, tracker, resume_ctx.as_deref_mut())?;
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
    on_progress: F,
) -> Result<ArchivedItem, String>
where
    F: FnMut(ArchiveProgress),
{
    let pause = AtomicBool::new(false);
    archive_item_resumable(db_path, source_path, target_root_id, cancel, &pause, on_progress)
}

pub fn archive_item_resumable<F>(
    db_path: &Path,
    source_path: &str,
    target_root_id: &str,
    cancel: &AtomicBool,
    pause: &AtomicBool,
    on_progress: F,
) -> Result<ArchivedItem, String>
where
    F: FnMut(ArchiveProgress),
{
    archive_item_resumable_limited(
        db_path,
        source_path,
        target_root_id,
        cancel,
        pause,
        None,
        on_progress,
    )
}

pub fn archive_item_resumable_limited<F>(
    db_path: &Path,
    source_path: &str,
    target_root_id: &str,
    cancel: &AtomicBool,
    pause: &AtomicBool,
    limiter: Option<&BandwidthLimiter>,
    mut on_progress: F,
) -> Result<ArchivedItem, String>
where
    F: FnMut(ArchiveProgress),
{
    let src = Path::new(source_path);
    if let Some(reason) = crate::protected::protected_path_reason(source_path) {
        return Err(reason.to_string());
    }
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
    if pause.load(Ordering::Relaxed) {
        return Err("Archive paused".into());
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

    run_archive_transfer(
        &conn,
        ArchiveJob {
            item_id,
            source_path: source_path.to_string(),
            target_root_id: target_root_id.to_string(),
            target_label,
            target_root,
            rel,
            item_type: item_type.to_string(),
            expected_bytes,
            expected_files,
            is_dir,
            archived_at,
            checkpoint: None,
        },
        cancel,
        pause,
        limiter,
        &mut on_progress,
    )
}

/// Resume an `interrupted` (or orphaned `in_progress`) archive transfer in place.
/// Single files resume mid-file from the verified byte offset after checking tail-chunk
/// (up to 4 MiB) + head-chunk (64 KiB) SHA-256 against the source. Folders skip completed
/// verified files and mid-file resume any partial file.
pub fn resume_archive_item<F>(
    db_path: &Path,
    item_id: &str,
    cancel: &AtomicBool,
    pause: &AtomicBool,
    on_progress: F,
) -> Result<ArchivedItem, String>
where
    F: FnMut(ArchiveProgress),
{
    resume_archive_item_limited(db_path, item_id, cancel, pause, None, on_progress)
}

pub fn resume_archive_item_limited<F>(
    db_path: &Path,
    item_id: &str,
    cancel: &AtomicBool,
    pause: &AtomicBool,
    limiter: Option<&BandwidthLimiter>,
    mut on_progress: F,
) -> Result<ArchivedItem, String>
where
    F: FnMut(ArchiveProgress),
{
    let conn = open_db(db_path)?;
    let (source_path, target_root_id, target_label, target_root, target_created_at, rel, archived_at, status_str): (
        String,
        String,
        String,
        String,
        i64,
        String,
        i64,
        String,
    ) = conn
        .query_row(
            "SELECT i.source_path, i.target_root_id, t.label, t.root_path, t.created_at,
                    i.target_relative_path, i.archived_at, i.status
             FROM archived_items i
             JOIN archive_targets t ON t.id = i.target_root_id
             WHERE i.id = ?1",
            params![item_id],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                    r.get(7)?,
                ))
            },
        )
        .map_err(|_| "Archived item not found".to_string())?;

    if status_str != ArchiveStatus::Interrupted.as_str()
        && status_str != ArchiveStatus::InProgress.as_str()
    {
        return Err("Only interrupted transfers can be resumed".into());
    }

    let src = Path::new(&source_path);
    if !src.exists() {
        return Err(format!("Source path no longer exists: {source_path}"));
    }

    if !is_target_online(&target_root) {
        return Err(format!(
            "Archive target '{target_label}' ({target_root}) is currently offline or unreachable"
        ));
    }

    ensure_target_namespace(
        &target_root_id,
        &target_label,
        &target_root,
        target_created_at as u64,
    )?;

    let dest = join_target_path(&target_root, &rel);
    if dest.exists() {
        return Err(format!(
            "Archive destination already exists: {}",
            dest.display()
        ));
    }

    let checkpoint: Option<StoredCheckpoint> = conn
        .query_row(
            "SELECT source_size, source_mtime_ms, bytes_copied, tail_sha256
             FROM transfer_checkpoints WHERE item_id = ?1",
            params![item_id],
            |r| {
                Ok(StoredCheckpoint {
                    source_size: r.get::<_, i64>(0)?.max(0) as u64,
                    source_mtime_ms: r.get::<_, i64>(1)?.max(0) as u64,
                    bytes_copied: r.get::<_, i64>(2)?.max(0) as u64,
                    tail_sha256: r.get(3)?,
                })
            },
        )
        .ok();

    let (expected_bytes, expected_files, is_dir) = measure_tree(src)?;
    let item_type = if is_dir { "folder" } else { "file" };

    conn.execute(
        "UPDATE archived_items SET size_bytes = ?1, file_count = ?2, status = ?3 WHERE id = ?4",
        params![
            expected_bytes as i64,
            expected_files as i64,
            ArchiveStatus::InProgress.as_str(),
            item_id
        ],
    )
    .map_err(|e| format!("Failed to mark transfer in progress: {e}"))?;

    run_archive_transfer(
        &conn,
        ArchiveJob {
            item_id: item_id.to_string(),
            source_path,
            target_root_id,
            target_label,
            target_root,
            rel,
            item_type: item_type.to_string(),
            expected_bytes,
            expected_files,
            is_dir,
            archived_at: archived_at.max(0) as u64,
            checkpoint,
        },
        cancel,
        pause,
        limiter,
        &mut on_progress,
    )
}

struct ArchiveJob {
    item_id: String,
    source_path: String,
    target_root_id: String,
    target_label: String,
    target_root: String,
    rel: String,
    item_type: String,
    expected_bytes: u64,
    expected_files: u64,
    is_dir: bool,
    archived_at: u64,
    checkpoint: Option<StoredCheckpoint>,
}

fn run_archive_transfer(
    conn: &Connection,
    job: ArchiveJob,
    cancel: &AtomicBool,
    pause: &AtomicBool,
    limiter: Option<&BandwidthLimiter>,
    on_progress: &mut dyn FnMut(ArchiveProgress),
) -> Result<ArchivedItem, String> {
    let src = Path::new(&job.source_path);
    let dest = join_target_path(&job.target_root, &job.rel);
    let part_dest = part_sibling(&dest);

    if let Some(parent) = dest.parent() {
        if let Err(e) = fs::create_dir_all(parent) {
            let _ = conn.execute("DELETE FROM archived_items WHERE id = ?1", params![job.item_id]);
            return Err(format!("Failed to create target subfolder: {e}"));
        }
    }

    let source_mtime_ms = fs::metadata(src).map(|m| file_mtime_ms(&m)).unwrap_or(0);
    let mut resume_ctx = ResumeCtx {
        conn,
        item_id: &job.item_id,
        is_single_file: !job.is_dir,
        source_size: job.expected_bytes,
        source_mtime_ms,
        checkpoint: job.checkpoint,
        last_db_save: Instant::now(),
        paused_tail_hex: None,
    };

    let now = Instant::now();
    let mut tracker = CopyTracker {
        item_id: &job.item_id,
        op: "archive",
        item_path: &job.source_path,
        total_bytes: job.expected_bytes,
        total_files: job.expected_files,
        bytes_copied: 0,
        files_copied: 0,
        resumed_from_bytes: 0,
        last_emit: now,
        last_speed_at: now,
        last_speed_bytes: 0,
        speed_bps: 0.0,
        cancel,
        pause,
        limiter,
        on_progress,
    };
    if let Some(cp) = resume_ctx.checkpoint.as_ref().filter(|c| c.bytes_copied > 0) {
        tracker.emit_verifying(cp.bytes_copied);
    } else {
        tracker.emit(true);
    }

    if let Err(err) = copy_tree_resumable(src, &part_dest, &mut tracker, Some(&mut resume_ctx)) {
        if tracker.is_cancelled() {
            let _ = remove_path_if_exists(&part_dest);
            prune_empty_archive_parents(&dest, &job.target_root);
            let _ = conn.execute("DELETE FROM archived_items WHERE id = ?1", params![job.item_id]);
        } else if tracker.is_paused() || tracker.bytes_copied > 0 {
            // Preserve .spacelens_part and checkpoint so the user can resume seamlessly.
            let tail_hex = resume_ctx.paused_tail_hex.clone();
            resume_ctx.save_progress(
                tracker.bytes_copied,
                tracker.files_copied,
                tail_hex.as_deref(),
            );
            let _ = conn.execute(
                "UPDATE archived_items SET status = ?1 WHERE id = ?2",
                params![ArchiveStatus::Interrupted.as_str(), job.item_id],
            );
        } else {
            let _ = remove_path_if_exists(&part_dest);
            prune_empty_archive_parents(&dest, &job.target_root);
            let _ = conn.execute("DELETE FROM archived_items WHERE id = ?1", params![job.item_id]);
        }
        return Err(err);
    }

    if let Err(err) = tracker.check_cancel() {
        if tracker.is_cancelled() {
            let _ = remove_path_if_exists(&part_dest);
            prune_empty_archive_parents(&dest, &job.target_root);
            let _ = conn.execute("DELETE FROM archived_items WHERE id = ?1", params![job.item_id]);
        } else {
            let _ = conn.execute(
                "UPDATE archived_items SET status = ?1 WHERE id = ?2",
                params![ArchiveStatus::Interrupted.as_str(), job.item_id],
            );
        }
        return Err(err);
    }

    let (copied_bytes, copied_files, _) = match measure_tree(&part_dest) {
        Ok(v) => v,
        Err(err) => {
            let _ = remove_path_if_exists(&part_dest);
            prune_empty_archive_parents(&dest, &job.target_root);
            let _ = conn.execute("DELETE FROM archived_items WHERE id = ?1", params![job.item_id]);
            return Err(err);
        }
    };

    if copied_files != job.expected_files || copied_bytes != job.expected_bytes {
        let _ = remove_path_if_exists(&part_dest);
        prune_empty_archive_parents(&dest, &job.target_root);
        let _ = conn.execute("DELETE FROM archived_items WHERE id = ?1", params![job.item_id]);
        return Err(format!(
            "Archive verification failed (expected {} files / {} bytes, got {copied_files} files / {copied_bytes} bytes). Source was left untouched.",
            job.expected_files, job.expected_bytes
        ));
    }

    if let Err(e) = fs::rename(&part_dest, &dest) {
        let _ = remove_path_if_exists(&part_dest);
        prune_empty_archive_parents(&dest, &job.target_root);
        let _ = conn.execute("DELETE FROM archived_items WHERE id = ?1", params![job.item_id]);
        return Err(format!(
            "Failed to finalize archive rename ({}): {e}. Source was left untouched.",
            dest.display()
        ));
    }

    tracker.emit(true);

    // Commit DB record as healthy & clear checkpoint manifest before removing source.
    conn.execute(
        "UPDATE archived_items SET status = ?1 WHERE id = ?2",
        params![ArchiveStatus::Healthy.as_str(), job.item_id],
    )
    .map_err(|e| format!("Failed to update archive status: {e}"))?;
    let _ = conn.execute(
        "DELETE FROM transfer_checkpoints WHERE item_id = ?1",
        params![job.item_id],
    );
    let _ = conn.execute(
        "DELETE FROM transfer_files WHERE item_id = ?1",
        params![job.item_id],
    );

    if let Err(err) = remove_path_if_exists(src) {
        return Err(format!(
            "Archived and verified successfully at {}, but could not remove source ({err}).",
            dest.display()
        ));
    }

    Ok(ArchivedItem {
        id: job.item_id,
        source_path: job.source_path,
        target_root_id: job.target_root_id,
        target_label: job.target_label,
        target_root_path: job.target_root,
        target_relative_path: job.rel,
        target_full_path: dest.to_string_lossy().into_owned(),
        item_type: job.item_type,
        size_bytes: job.expected_bytes,
        file_count: job.expected_files,
        archived_at: job.archived_at,
        status: ArchiveStatus::Healthy,
        bytes_copied: None,
    })
}

/// Safely restore a tracked archived item via copy -> verify -> rename -> delete archive -> remove DB record.
pub fn restore_item<F>(
    db_path: &Path,
    item_id: &str,
    conflict_mode: RestoreConflictMode,
    custom_dest_dir: Option<&str>,
    cancel: &AtomicBool,
    on_progress: F,
) -> Result<RestoreResponse, String>
where
    F: FnMut(ArchiveProgress),
{
    let pause = AtomicBool::new(false);
    restore_item_resumable(
        db_path,
        item_id,
        conflict_mode,
        custom_dest_dir,
        cancel,
        &pause,
        on_progress,
    )
}

/// Remove a paused restore's local `.spacelens_part` staging path and checkpoint rows
/// while leaving the archived copy untouched on the target root.
pub fn discard_restore_partial(
    db_path: &Path,
    item_id: &str,
    custom_dest_dir: Option<&str>,
) -> Result<(), String> {
    let conn = open_db(db_path)?;
    let (source_path, rel): (String, String) = conn
        .query_row(
            "SELECT source_path, target_relative_path FROM archived_items WHERE id = ?1",
            params![item_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| "Archived item not found".to_string())?;

    let dest = if let Some(dir) = custom_dest_dir.map(str::trim).filter(|s| !s.is_empty()) {
        let base_name = Path::new(&rel)
            .file_name()
            .ok_or_else(|| "Invalid archived filename".to_string())?;
        PathBuf::from(dir).join(base_name)
    } else {
        PathBuf::from(&source_path)
    };
    let part_dest = part_sibling(&dest);
    let _ = remove_path_if_exists(&part_dest);
    let _ = conn.execute("DELETE FROM transfer_checkpoints WHERE item_id = ?1", params![item_id]);
    let _ = conn.execute("DELETE FROM transfer_files WHERE item_id = ?1", params![item_id]);
    Ok(())
}

/// Pause/resume-capable restore. Reuses `transfer_checkpoints`, `transfer_files`, and
/// `<dest>.spacelens_part` so large restores can pause safely while the archive copy stays intact.
pub fn restore_item_resumable<F>(
    db_path: &Path,
    item_id: &str,
    conflict_mode: RestoreConflictMode,
    custom_dest_dir: Option<&str>,
    cancel: &AtomicBool,
    pause: &AtomicBool,
    on_progress: F,
) -> Result<RestoreResponse, String>
where
    F: FnMut(ArchiveProgress),
{
    restore_item_resumable_limited(
        db_path,
        item_id,
        conflict_mode,
        custom_dest_dir,
        cancel,
        pause,
        None,
        on_progress,
    )
}

pub fn restore_item_resumable_limited<F>(
    db_path: &Path,
    item_id: &str,
    conflict_mode: RestoreConflictMode,
    custom_dest_dir: Option<&str>,
    cancel: &AtomicBool,
    pause: &AtomicBool,
    limiter: Option<&BandwidthLimiter>,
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

    let (expected_bytes, expected_files, is_dir) = measure_tree(&archive_src)?;
    let source_mtime_ms = fs::metadata(&archive_src).map(|m| file_mtime_ms(&m)).unwrap_or(0);
    let checkpoint: Option<StoredCheckpoint> = conn
        .query_row(
            "SELECT source_size, source_mtime_ms, bytes_copied, tail_sha256
             FROM transfer_checkpoints WHERE item_id = ?1",
            params![item_id],
            |r| {
                Ok(StoredCheckpoint {
                    source_size: r.get::<_, i64>(0)?.max(0) as u64,
                    source_mtime_ms: r.get::<_, i64>(1)?.max(0) as u64,
                    bytes_copied: r.get::<_, i64>(2)?.max(0) as u64,
                    tail_sha256: r.get(3)?,
                })
            },
        )
        .ok();

    let now = Instant::now();
    let mut tracker = CopyTracker {
        item_id,
        op: "restore",
        item_path: &source_path,
        total_bytes: expected_bytes,
        total_files: expected_files,
        bytes_copied: 0,
        files_copied: 0,
        resumed_from_bytes: 0,
        last_emit: now,
        last_speed_at: now,
        last_speed_bytes: 0,
        speed_bps: 0.0,
        cancel,
        pause,
        limiter,
        on_progress: &mut on_progress,
    };
    if let Some(cp) = checkpoint.as_ref().filter(|c| c.bytes_copied > 0) {
        tracker.emit_verifying(cp.bytes_copied);
    } else {
        tracker.emit(true);
    }

    if conflict_mode == RestoreConflictMode::Merge && dest_exists {
        merge_tree_verified(&archive_src, &dest, &mut tracker)?;
    } else {
        let part_dest = part_sibling(&dest);
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create restore parent folder: {e}"))?;
        }
        let mut resume_ctx = ResumeCtx {
            conn: &conn,
            item_id,
            is_single_file: !is_dir,
            source_size: expected_bytes,
            source_mtime_ms,
            checkpoint,
            last_db_save: Instant::now(),
            paused_tail_hex: None,
        };
        if let Err(err) = copy_tree_resumable(&archive_src, &part_dest, &mut tracker, Some(&mut resume_ctx)) {
            if tracker.is_cancelled() {
                let _ = remove_path_if_exists(&part_dest);
                let _ = conn.execute("DELETE FROM transfer_checkpoints WHERE item_id = ?1", params![item_id]);
                let _ = conn.execute("DELETE FROM transfer_files WHERE item_id = ?1", params![item_id]);
            } else if tracker.is_paused() || tracker.bytes_copied > 0 {
                // Keep `.spacelens_part` and checkpoint so the user can resume seamlessly.
                let tail_hex = resume_ctx.paused_tail_hex.clone();
                resume_ctx.save_progress(
                    tracker.bytes_copied,
                    tracker.files_copied,
                    tail_hex.as_deref(),
                );
            } else {
                let _ = remove_path_if_exists(&part_dest);
                let _ = conn.execute("DELETE FROM transfer_checkpoints WHERE item_id = ?1", params![item_id]);
                let _ = conn.execute("DELETE FROM transfer_files WHERE item_id = ?1", params![item_id]);
            }
            return Err(err);
        }
        if let Err(err) = tracker.check_cancel() {
            if tracker.is_cancelled() {
                let _ = remove_path_if_exists(&part_dest);
                let _ = conn.execute("DELETE FROM transfer_checkpoints WHERE item_id = ?1", params![item_id]);
                let _ = conn.execute("DELETE FROM transfer_files WHERE item_id = ?1", params![item_id]);
            }
            return Err(err);
        }
        let (copied_bytes, copied_files, _) = match measure_tree(&part_dest) {
            Ok(v) => v,
            Err(err) => {
                let _ = remove_path_if_exists(&part_dest);
                let _ = conn.execute("DELETE FROM transfer_checkpoints WHERE item_id = ?1", params![item_id]);
                let _ = conn.execute("DELETE FROM transfer_files WHERE item_id = ?1", params![item_id]);
                return Err(err);
            }
        };
        if copied_files != expected_files || copied_bytes != expected_bytes {
            let _ = remove_path_if_exists(&part_dest);
            let _ = conn.execute("DELETE FROM transfer_checkpoints WHERE item_id = ?1", params![item_id]);
            let _ = conn.execute("DELETE FROM transfer_files WHERE item_id = ?1", params![item_id]);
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
    let _ = conn.execute("DELETE FROM transfer_checkpoints WHERE item_id = ?1", params![item_id]);
    let _ = conn.execute("DELETE FROM transfer_files WHERE item_id = ?1", params![item_id]);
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

    #[test]
    fn sha256_matches_nist_vectors() {
        let mut h = Sha256::new();
        h.update(b"");
        assert_eq!(
            sha256_hex(&h.finalize()),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );

        let mut h = Sha256::new();
        h.update(b"abc");
        assert_eq!(
            sha256_hex(&h.finalize()),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );

        let mut h = Sha256::new();
        h.update(b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq");
        assert_eq!(
            sha256_hex(&h.finalize()),
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"
        );
    }

    fn make_pattern_bytes(len: usize) -> Vec<u8> {
        let mut out = vec![0u8; len];
        let mut x: u32 = 0x1234_5678;
        for b in &mut out {
            x = x.wrapping_mul(1664525).wrapping_add(1013904223);
            *b = (x >> 24) as u8;
        }
        out
    }

    #[test]
    fn pauses_and_resumes_large_single_file_from_verified_tail_offset() {
        let ws = temp_workspace("resume_single");
        let db = ws.join("spacelens.db");
        let root = ws.join("nas_root");
        let src_file = ws.join("huge_image.bin");
        fs::create_dir_all(&root).unwrap();
        let data = make_pattern_bytes(6 * 1024 * 1024 + 123);
        fs::write(&src_file, &data).unwrap();
        let src_meta = fs::metadata(&src_file).unwrap();
        let src_mtime = file_mtime_ms(&src_meta);

        let tgt = add_target(&db, "NAS", &root.to_string_lossy()).unwrap();
        let rel = format!(
            "{ARCHIVE_NAMESPACE_DIR}/{}",
            mirror_relative_path(&src_file.to_string_lossy()).unwrap()
        );
        let dest = join_target_path(&root.to_string_lossy(), &rel);
        let part_path = part_sibling(&dest);
        fs::create_dir_all(dest.parent().unwrap()).unwrap();

        // Simulate an interrupted 5 MiB transfer with a stored 4 MiB tail SHA-256 checkpoint.
        let saved_bytes: usize = 5 * 1024 * 1024;
        fs::write(&part_path, &data[..saved_bytes]).unwrap();
        let mut h = Sha256::new();
        h.update(&data[saved_bytes - (TAIL_HASH_SIZE as usize)..saved_bytes]);
        let tail_hex = sha256_hex(&h.finalize());

        let item_id = "arc_resume_test";
        let conn = open_db(&db).unwrap();
        conn.execute(
            "INSERT INTO archived_items
             (id, source_path, target_root_id, target_relative_path, item_type, size_bytes, file_count, archived_at, status)
             VALUES (?1, ?2, ?3, ?4, 'file', ?5, 1, 1000, 'interrupted')",
            params![item_id, src_file.to_string_lossy().as_ref(), tgt.id, rel, data.len() as i64],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO transfer_checkpoints
             (item_id, source_size, source_mtime_ms, bytes_copied, files_copied, tail_sha256, updated_at)
             VALUES (?1, ?2, ?3, ?4, 0, ?5, 1000)",
            params![item_id, data.len() as i64, src_mtime as i64, saved_bytes as i64, tail_hex],
        )
        .unwrap();
        drop(conn);

        let paused_item = list_archived_items(&db).unwrap().pop().unwrap();
        assert_eq!(paused_item.status, ArchiveStatus::Interrupted);
        assert_eq!(paused_item.bytes_copied, Some(saved_bytes as u64));

        // Resume must verify head+tail SHA-256 and jump straight to `saved_bytes`.
        let cancel = AtomicBool::new(false);
        let pause = AtomicBool::new(false);
        let mut saw_resumed_offset = 0u64;
        let completed = resume_archive_item(&db, item_id, &cancel, &pause, |p| {
            if p.resumed_from_bytes > saw_resumed_offset {
                saw_resumed_offset = p.resumed_from_bytes;
            }
        })
        .unwrap();

        assert_eq!(
            saw_resumed_offset, saved_bytes as u64,
            "must resume from exact verified offset"
        );
        assert_eq!(completed.status, ArchiveStatus::Healthy);
        assert_eq!(completed.bytes_copied, None, "checkpoint cleared on commit");
        assert!(!src_file.exists(), "source removed after verified commit");
        assert_eq!(fs::read(&completed.target_full_path).unwrap(), data);

        let _ = fs::remove_dir_all(&ws);
    }

    #[test]
    fn rejects_corrupted_tail_or_head_and_restarts_cleanly() {
        for corrupt_pos in [12usize, (5 * 1024 * 1024) - 32] {
            let ws = temp_workspace(&format!("corrupt_{corrupt_pos}"));
            let db = ws.join("spacelens.db");
            let root = ws.join("nas_root");
            let src_file = ws.join("model.safetensors");
            fs::create_dir_all(&root).unwrap();
            let data = make_pattern_bytes(6 * 1024 * 1024);
            fs::write(&src_file, &data).unwrap();
            let src_meta = fs::metadata(&src_file).unwrap();
            let src_mtime = file_mtime_ms(&src_meta);

            let tgt = add_target(&db, "NAS", &root.to_string_lossy()).unwrap();
            let rel = format!(
                "{ARCHIVE_NAMESPACE_DIR}/{}",
                mirror_relative_path(&src_file.to_string_lossy()).unwrap()
            );
            let dest = join_target_path(&root.to_string_lossy(), &rel);
            let part_path = part_sibling(&dest);
            fs::create_dir_all(dest.parent().unwrap()).unwrap();

            let saved_bytes: usize = 5 * 1024 * 1024;
            let mut partial = data[..saved_bytes].to_vec();
            let mut h = Sha256::new();
            h.update(&partial[saved_bytes - (TAIL_HASH_SIZE as usize)..saved_bytes]);
            let orig_tail_hex = sha256_hex(&h.finalize());
            // Flip a byte either in the head 64 KiB or tail 4 MiB.
            partial[corrupt_pos] ^= 0xFF;
            fs::write(&part_path, &partial).unwrap();

            let item_id = "arc_corrupt_test";
            let conn = open_db(&db).unwrap();
            conn.execute(
                "INSERT INTO archived_items
                 (id, source_path, target_root_id, target_relative_path, item_type, size_bytes, file_count, archived_at, status)
                 VALUES (?1, ?2, ?3, ?4, 'file', ?5, 1, 1000, 'interrupted')",
                params![item_id, src_file.to_string_lossy().as_ref(), tgt.id, rel, data.len() as i64],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO transfer_checkpoints
                 (item_id, source_size, source_mtime_ms, bytes_copied, files_copied, tail_sha256, updated_at)
                 VALUES (?1, ?2, ?3, ?4, 0, ?5, 1000)",
                params![item_id, data.len() as i64, src_mtime as i64, saved_bytes as i64, orig_tail_hex],
            )
            .unwrap();
            drop(conn);

            let cancel = AtomicBool::new(false);
            let pause = AtomicBool::new(false);
            let mut max_resumed = 0u64;
            let completed = resume_archive_item(&db, item_id, &cancel, &pause, |p| {
                max_resumed = max_resumed.max(p.resumed_from_bytes);
            })
            .unwrap();

            assert_eq!(max_resumed, 0, "corruption at byte {corrupt_pos} must force full restart");
            assert_eq!(fs::read(&completed.target_full_path).unwrap(), data);

            let _ = fs::remove_dir_all(&ws);
        }
    }

    #[test]
    fn restarts_when_source_file_changed_after_pause() {
        let ws = temp_workspace("src_mutated");
        let db = ws.join("spacelens.db");
        let root = ws.join("nas_root");
        let src_file = ws.join("changing.bin");
        fs::create_dir_all(&root).unwrap();
        let data = make_pattern_bytes(6 * 1024 * 1024);
        fs::write(&src_file, &data).unwrap();

        let tgt = add_target(&db, "NAS", &root.to_string_lossy()).unwrap();
        let rel = format!(
            "{ARCHIVE_NAMESPACE_DIR}/{}",
            mirror_relative_path(&src_file.to_string_lossy()).unwrap()
        );
        let dest = join_target_path(&root.to_string_lossy(), &rel);
        let part_path = part_sibling(&dest);
        fs::create_dir_all(dest.parent().unwrap()).unwrap();

        let saved_bytes: usize = 5 * 1024 * 1024;
        fs::write(&part_path, &data[..saved_bytes]).unwrap();

        // Store a stale mtime so source appears modified since pause.
        let item_id = "arc_stale_src";
        let conn = open_db(&db).unwrap();
        conn.execute(
            "INSERT INTO archived_items
             (id, source_path, target_root_id, target_relative_path, item_type, size_bytes, file_count, archived_at, status)
             VALUES (?1, ?2, ?3, ?4, 'file', ?5, 1, 1000, 'interrupted')",
            params![item_id, src_file.to_string_lossy().as_ref(), tgt.id, rel, data.len() as i64],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO transfer_checkpoints
             (item_id, source_size, source_mtime_ms, bytes_copied, files_copied, tail_sha256, updated_at)
             VALUES (?1, ?2, 42, ?3, 0, NULL, 1000)",
            params![item_id, data.len() as i64, saved_bytes as i64],
        )
        .unwrap();
        drop(conn);

        let cancel = AtomicBool::new(false);
        let pause = AtomicBool::new(false);
        let mut max_resumed = 0u64;
        let completed = resume_archive_item(&db, item_id, &cancel, &pause, |p| {
            max_resumed = max_resumed.max(p.resumed_from_bytes);
        })
        .unwrap();

        assert_eq!(max_resumed, 0, "mutated source mtime must disable stale resume");
        assert_eq!(fs::read(&completed.target_full_path).unwrap(), data);

        let _ = fs::remove_dir_all(&ws);
    }

    #[test]
    fn migrates_legacy_db_and_discards_interrupted_archive_cleanly() {
        let ws = temp_workspace("legacy_migrate");
        let db = ws.join("spacelens.db");
        let root = ws.join("nas_root");
        let src_file = ws.join("dump.iso");
        fs::create_dir_all(&root).unwrap();
        fs::write(&src_file, b"payload-bytes").unwrap();

        // Create pre-0.6.0 schema without 'interrupted' in CHECK constraint.
        {
            let conn = Connection::open(&db).unwrap();
            conn.execute_batch(
                "CREATE TABLE archive_targets (
                     id TEXT PRIMARY KEY,
                     label TEXT NOT NULL,
                     root_path TEXT NOT NULL,
                     created_at INTEGER NOT NULL
                 );
                 CREATE TABLE archived_items (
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
            .unwrap();
            conn.execute(
                "INSERT INTO archive_targets (id, label, root_path, created_at) VALUES (?1, ?2, ?3, ?4)",
                params!["tgt_1", "NAS", root.to_string_lossy().as_ref(), 1000i64],
            )
            .unwrap();
            let rel = format!("spacelens/{}", mirror_relative_path(&src_file.to_string_lossy()).unwrap());
            let dest = join_target_path(&root.to_string_lossy(), &rel);
            let part = part_sibling(&dest);
            fs::create_dir_all(dest.parent().unwrap()).unwrap();
            fs::write(&part, b"pay").unwrap();
            conn.execute(
                "INSERT INTO archived_items
                 (id, source_path, target_root_id, target_relative_path, item_type, size_bytes, file_count, archived_at, status)
                 VALUES (?1, ?2, ?3, ?4, 'file', 13, 1, 1000, 'in_progress')",
                params!["arc_old", src_file.to_string_lossy().as_ref(), "tgt_1", rel],
            )
            .unwrap();
        }

        // Open migrates schema; startup recovery flips orphaned in_progress -> interrupted.
        let recovered = recover_interrupted_transfers(&db).unwrap();
        assert_eq!(recovered, 1);
        let items = list_archived_items(&db).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].status, ArchiveStatus::Interrupted);

        // Discarding removes .spacelens_part, prunes empty scaffold dirs, leaves source intact.
        let part_path = part_sibling(Path::new(&items[0].target_full_path));
        discard_interrupted_archive(&db, &items[0].id).unwrap();
        assert!(!part_path.exists());
        assert!(src_file.exists());
        assert!(list_archived_items(&db).unwrap().is_empty());

        let _ = fs::remove_dir_all(&ws);
    }

    #[test]
    fn resumes_folder_skipping_completed_files() {
        let ws = temp_workspace("resume_folder");
        let db = ws.join("spacelens.db");
        let root = ws.join("nas_root");
        let src_dir = ws.join("Bundle");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(&src_dir).unwrap();
        let data_a = make_pattern_bytes(2 * 1024 * 1024);
        let data_b = make_pattern_bytes(2 * 1024 * 1024 + 55);
        let src_a = src_dir.join("a.bin");
        let src_b = src_dir.join("b.bin");
        fs::write(&src_a, &data_a).unwrap();
        fs::write(&src_b, &data_b).unwrap();
        let mtime_a = file_mtime_ms(&fs::metadata(&src_a).unwrap());
        let src_mtime = file_mtime_ms(&fs::metadata(&src_dir).unwrap());
        let total_size = (data_a.len() + data_b.len()) as u64;

        let tgt = add_target(&db, "NAS", &root.to_string_lossy()).unwrap();
        let rel = format!(
            "{ARCHIVE_NAMESPACE_DIR}/{}",
            mirror_relative_path(&src_dir.to_string_lossy()).unwrap()
        );
        let dest = join_target_path(&root.to_string_lossy(), &rel);
        let part_dir = part_sibling(&dest);
        fs::create_dir_all(&part_dir).unwrap();
        fs::write(part_dir.join("a.bin"), &data_a).unwrap();

        // Stage an interrupted folder transfer deterministically (avoids racing the 120ms emit throttle).
        let item_id = "arc_resume_folder_test";
        let conn = open_db(&db).unwrap();
        conn.execute(
            "INSERT INTO archived_items
             (id, source_path, target_root_id, target_relative_path, item_type, size_bytes, file_count, archived_at, status)
             VALUES (?1, ?2, ?3, ?4, 'folder', ?5, 2, 1000, 'interrupted')",
            params![item_id, src_dir.to_string_lossy().as_ref(), tgt.id, rel, total_size as i64],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO transfer_checkpoints
             (item_id, source_size, source_mtime_ms, bytes_copied, files_copied, tail_sha256, updated_at)
             VALUES (?1, ?2, ?3, ?4, 1, NULL, 1000)",
            params![item_id, total_size as i64, src_mtime as i64, data_a.len() as i64],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO transfer_files (item_id, rel_path, size_bytes, mtime_ms, completed)
             VALUES (?1, 'a.bin', ?2, ?3, 1)",
            params![item_id, data_a.len() as i64, mtime_a as i64],
        )
        .unwrap();
        drop(conn);

        let paused = list_archived_items(&db).unwrap().pop().unwrap();
        assert_eq!(paused.status, ArchiveStatus::Interrupted);

        let cancel = AtomicBool::new(false);
        let pause2 = AtomicBool::new(false);
        let mut max_resumed = 0u64;
        let done = resume_archive_item(&db, &paused.id, &cancel, &pause2, |p| {
            max_resumed = max_resumed.max(p.resumed_from_bytes);
        })
        .unwrap();

        assert!(max_resumed >= data_a.len() as u64, "should skip already-completed file");
        assert_eq!(done.status, ArchiveStatus::Healthy);
        assert!(!src_dir.exists());
        assert_eq!(fs::read(Path::new(&done.target_full_path).join("a.bin")).unwrap(), data_a);
        assert_eq!(fs::read(Path::new(&done.target_full_path).join("b.bin")).unwrap(), data_b);

        let _ = fs::remove_dir_all(&ws);
    }

    #[test]
    fn resumes_large_single_file_restore_and_discards_partial() {
        let ws = temp_workspace("resume_restore");
        let db = ws.join("spacelens.db");
        let root = ws.join("nas_root");
        let src_file = ws.join("game_pack.bin");
        fs::create_dir_all(&root).unwrap();
        let data = make_pattern_bytes(6 * 1024 * 1024 + 77);
        fs::write(&src_file, &data).unwrap();

        let tgt = add_target(&db, "NAS", &root.to_string_lossy()).unwrap();
        let cancel = AtomicBool::new(false);
        let pause = AtomicBool::new(false);
        let archived = archive_item_resumable(
            &db,
            &src_file.to_string_lossy(),
            &tgt.id,
            &cancel,
            &pause,
            |_| {},
        )
        .unwrap();
        assert!(!src_file.exists());

        // Stage a verified 5 MiB partial restore file + checkpoint.
        let saved_bytes: usize = 5 * 1024 * 1024;
        let part_dest = part_sibling(&src_file);
        fs::write(&part_dest, &data[..saved_bytes]).unwrap();
        let archive_meta = fs::metadata(&archived.target_full_path).unwrap();
        let archive_mtime = file_mtime_ms(&archive_meta);
        let mut h = Sha256::new();
        h.update(&data[saved_bytes - (TAIL_HASH_SIZE as usize)..saved_bytes]);
        let tail_hex = sha256_hex(&h.finalize());

        let conn = open_db(&db).unwrap();
        conn.execute(
            "INSERT INTO transfer_checkpoints
             (item_id, source_size, source_mtime_ms, bytes_copied, files_copied, tail_sha256, updated_at)
             VALUES (?1, ?2, ?3, ?4, 0, ?5, 1000)",
            params![archived.id, data.len() as i64, archive_mtime as i64, saved_bytes as i64, tail_hex],
        )
        .unwrap();
        drop(conn);

        let mut max_resumed = 0u64;
        let resp = restore_item_resumable(
            &db,
            &archived.id,
            RestoreConflictMode::FailIfExists,
            None,
            &cancel,
            &pause,
            |p| max_resumed = max_resumed.max(p.resumed_from_bytes),
        )
        .unwrap();
        assert!(matches!(resp, RestoreResponse::Restored { .. }));
        assert!(max_resumed >= saved_bytes as u64, "restore should resume from verified offset");
        assert_eq!(fs::read(&src_file).unwrap(), data);
        assert!(!Path::new(&archived.target_full_path).exists());
        assert!(list_archived_items(&db).unwrap().is_empty());

        // Verify discard_restore_partial cleans staged `.spacelens_part` without deleting archive.
        let archived2 = archive_item_resumable(
            &db,
            &src_file.to_string_lossy(),
            &tgt.id,
            &cancel,
            &pause,
            |_| {},
        )
        .unwrap();
        fs::write(&part_dest, b"partial").unwrap();
        discard_restore_partial(&db, &archived2.id, None).unwrap();
        assert!(!part_dest.exists());
        assert!(Path::new(&archived2.target_full_path).exists());

        let _ = fs::remove_dir_all(&ws);
    }

    #[test]
    fn bandwidth_limiter_throttles_and_wakes_on_cancel() {
        let cancel = AtomicBool::new(false);
        let pause = AtomicBool::new(false);
        let limiter = BandwidthLimiter::new(0);

        let t0 = Instant::now();
        limiter.throttle(10 * 1024 * 1024, &cancel, &pause);
        assert!(t0.elapsed() < Duration::from_millis(50), "0 limit must not throttle");

        // 1 MiB/s throttling 256 KiB should wait roughly ~250ms.
        limiter.set_bytes_per_sec(1024 * 1024);
        let t1 = Instant::now();
        limiter.throttle(256 * 1024, &cancel, &pause);
        assert!(
            t1.elapsed() >= Duration::from_millis(180),
            "expected ~250ms delay, got {:?}",
            t1.elapsed()
        );

        // Cancelled token must wake immediately even with a strict limit.
        limiter.set_bytes_per_sec(1024);
        cancel.store(true, Ordering::Relaxed);
        let t2 = Instant::now();
        limiter.throttle(1024 * 1024, &cancel, &pause);
        assert!(t2.elapsed() < Duration::from_millis(50), "cancel must wake immediately");
    }
}
