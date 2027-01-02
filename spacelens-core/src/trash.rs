use std::path::Path;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteItemResult {
    pub path: String,
    pub ok: bool,
    pub error: Option<String>,
    pub trash_unavailable: bool,
    pub used_permanent: bool,
}

/// Move each requested path to the OS-native Trash / Recycle Bin.
/// Never aborts the batch on a single failure, and NEVER hard-deletes.
pub fn trash_items(paths: Vec<String>) -> Vec<DeleteItemResult> {
    paths
        .into_iter()
        .map(|path| {
            if let Some(reason) = crate::protected::protected_path_reason(&path) {
                return DeleteItemResult {
                    path,
                    ok: false,
                    error: Some(reason.to_string()),
                    trash_unavailable: false,
                    used_permanent: false,
                };
            }
            match trash_single(Path::new(&path)) {
                Ok(()) => DeleteItemResult {
                    path,
                    ok: true,
                    error: None,
                    trash_unavailable: false,
                    used_permanent: false,
                },
                Err((msg, unavailable)) => DeleteItemResult {
                    path,
                    ok: false,
                    error: Some(msg),
                    trash_unavailable: unavailable,
                    used_permanent: false,
                },
            }
        })
        .collect()
}

/// Explicitly permanently delete items (only called after the user confirms
/// the permanent-delete fallback prompt when trash is unavailable).
pub fn permanently_delete_items(paths: Vec<String>) -> Vec<DeleteItemResult> {
    paths
        .into_iter()
        .map(|path| {
            if let Some(reason) = crate::protected::protected_path_reason(&path) {
                return DeleteItemResult {
                    path,
                    ok: false,
                    error: Some(reason.to_string()),
                    trash_unavailable: false,
                    used_permanent: false,
                };
            }
            let p = Path::new(&path);
            let res = if !p.exists() {
                Err(std::io::Error::new(
                    std::io::ErrorKind::NotFound,
                    "Item no longer exists",
                ))
            } else if p.is_dir() {
                std::fs::remove_dir_all(p)
            } else {
                std::fs::remove_file(p)
            };
            match res {
                Ok(()) => DeleteItemResult {
                    path,
                    ok: true,
                    error: None,
                    trash_unavailable: false,
                    used_permanent: true,
                },
                Err(e) => DeleteItemResult {
                    path,
                    ok: false,
                    error: Some(e.to_string()),
                    trash_unavailable: false,
                    used_permanent: true,
                },
            }
        })
        .collect()
}

#[cfg(windows)]
fn trash_single(path: &Path) -> Result<(), (String, bool)> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::{
        SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FO_DELETE,
        SHFILEOPSTRUCTW,
    };

    if !path.exists() {
        return Err(("Item does not exist".into(), false));
    }

    let path_str = path.to_string_lossy();
    // Network/UNC shares generally do not support the Windows Recycle Bin.
    let is_unc = path_str.starts_with(r"\\");
    // Double-null-terminated UTF-16 string required by SHFileOperationW.
    let mut wide: Vec<u16> = path.as_os_str().encode_wide().collect();
    wide.push(0);
    wide.push(0);

    let mut op = SHFILEOPSTRUCTW {
        hwnd: std::ptr::null_mut(),
        wFunc: FO_DELETE,
        pFrom: wide.as_ptr(),
        pTo: std::ptr::null(),
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT) as u16,
        fAnyOperationsAborted: 0,
        hNameMappings: std::ptr::null_mut(),
        lpszProgressTitle: std::ptr::null(),
    };

    let code = unsafe { SHFileOperationW(&mut op) };
    if code == 0 && op.fAnyOperationsAborted == 0 {
        return Ok(());
    }
    if op.fAnyOperationsAborted != 0 {
        return Err(("Operation was aborted by Windows".into(), false));
    }

    // Detect cases where Recycle Bin is unavailable or path exceeds legacy limits.
    // Common SHFileOperationW error codes:
    // 0x7C (DE_INVALIDFILES), 0x402 (unknown/no recycle bin), 0x10000 (MAX_PATH/too long),
    // 0x78 (DE_ACCESSDENIEDSRC), 0x20 (sharing violation / locked file).
    let (msg, trash_unavailable) = match code {
        0x20 | 0x21 => ("File is currently locked or in use by another app".into(), false),
        0x05 | 0x78 => ("Access denied (file may be protected or read-only)".into(), false),
        0x7C | 0xCE | 0x10000 => (
            format!("Path is invalid or too long for the Recycle Bin (code 0x{code:X})"),
            true,
        ),
        _ if is_unc => (
            "Recycle Bin is unavailable for network paths".into(),
            true,
        ),
        _ => (
            format!("Failed to move item to Recycle Bin (code 0x{code:X})"),
            code == 0x402 || code == 0xB7,
        ),
    };
    Err((msg, trash_unavailable))
}

#[cfg(target_os = "linux")]
fn trash_single(path: &Path) -> Result<(), (String, bool)> {
    if !path.exists() && path.symlink_metadata().is_err() {
        return Err(("Item does not exist".into(), false));
    }

    // Prefer `gio trash` when installed (handles FreeDesktop spec & mount trash natively).
    if let Ok(output) = std::process::Command::new("gio")
        .arg("trash")
        .arg("--")
        .arg(path)
        .output()
    {
        if output.status.success() {
            return Ok(());
        }
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let lower = stderr.to_lowercase();
        let unavailable = lower.contains("not supported")
            || lower.contains("trash") && lower.contains("unable");
        if unavailable {
            // Fall through to pure-Rust FreeDesktop Trash handler before giving up.
        } else if !stderr.is_empty() {
            return Err((stderr, false));
        }
    }

    trash_freedesktop(path)
}

#[cfg(target_os = "macos")]
fn trash_single(path: &Path) -> Result<(), (String, bool)> {
    let home = std::env::var("HOME").map_err(|_| ("HOME is not set".into(), true))?;
    let trash_dir = Path::new(&home).join(".Trash");
    std::fs::create_dir_all(&trash_dir)
        .map_err(|e| (format!("Cannot access Trash: {e}"), true))?;
    let base_name = path
        .file_name()
        .ok_or_else(|| ("Invalid path".into(), false))?
        .to_string_lossy()
        .to_string();
    let dest = unique_child_path(&trash_dir, &base_name);
    std::fs::rename(path, &dest)
        .map_err(|e| (format!("Failed to move to Trash: {e}"), e.raw_os_error() == Some(18)))
}

/// FreeDesktop Trash spec helper (used on Linux and unit-tested directly).
#[cfg(unix)]
pub fn move_to_freedesktop_trash_dir(path: &Path, trash_root: &Path) -> Result<std::path::PathBuf, (String, bool)> {
    use std::io::Write;

    let files_dir = trash_root.join("files");
    let info_dir = trash_root.join("info");

    std::fs::create_dir_all(&files_dir)
        .map_err(|e| (format!("Cannot create trash files dir: {e}"), true))?;
    std::fs::create_dir_all(&info_dir)
        .map_err(|e| (format!("Cannot create trash info dir: {e}"), true))?;

    let orig_name = path
        .file_name()
        .ok_or_else(|| ("Invalid filename".into(), false))?
        .to_string_lossy()
        .to_string();

    let (trash_name, dest_file) = unique_trash_pair(&files_dir, &info_dir, &orig_name);
    let info_path = info_dir.join(format!("{trash_name}.trashinfo"));

    let abs_path = if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir()
            .unwrap_or_else(|_| std::path::PathBuf::from("/"))
            .join(path)
    };
    let encoded = percent_encode_trash_path(&abs_path.to_string_lossy());
    let timestamp = format_deletion_date_now();
    let info_contents = format!("[Trash Info]\nPath={encoded}\nDeletionDate={timestamp}\n");

    let mut info_file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&info_path)
        .map_err(|e| (format!("Failed to write .trashinfo: {e}"), true))?;

    if let Err(e) = info_file.write_all(info_contents.as_bytes()) {
        let _ = std::fs::remove_file(&info_path);
        return Err((format!("Failed to populate .trashinfo: {e}"), true));
    }

    if let Err(e) = std::fs::rename(path, &dest_file) {
        let _ = std::fs::remove_file(&info_path);
        // EXDEV (18) means target is on a different mount than trash_root.
        let cross_mount = e.raw_os_error() == Some(18);
        return Err((
            if cross_mount {
                "Item is on a different mount with no writable trash directory".into()
            } else {
                format!("Failed to move item to Trash: {e}")
            },
            cross_mount,
        ));
    }

    Ok(dest_file)
}

#[cfg(target_os = "linux")]
fn trash_freedesktop(path: &Path) -> Result<(), (String, bool)> {
    use std::os::unix::fs::MetadataExt;

    let home_trash = if let Ok(xdg) = std::env::var("XDG_DATA_HOME") {
        if !xdg.is_empty() {
            std::path::PathBuf::from(xdg).join("Trash")
        } else {
            default_home_trash()?
        }
    } else {
        default_home_trash()?
    };

    // Determine whether the target lives on the same mount as the home trash.
    let target_meta = std::fs::symlink_metadata(path)
        .map_err(|e| (format!("Cannot stat item: {e}"), false))?;
    let target_dev = target_meta.dev();

    let home_dev = std::fs::create_dir_all(&home_trash)
        .ok()
        .and_then(|_| std::fs::metadata(&home_trash).ok())
        .map(|m| m.dev());

    if home_dev == Some(target_dev) {
        move_to_freedesktop_trash_dir(path, &home_trash).map(|_| ())
    } else {
        // Different mount: per FreeDesktop Trash spec, try <mount>/.Trash-$uid.
        let mount_root = find_mount_root(path, target_dev);
        let uid = unsafe { getuid() };
        let mount_trash = mount_root.join(format!(".Trash-{uid}"));
        move_to_freedesktop_trash_dir(path, &mount_trash).map(|_| ())
    }
}

#[cfg(target_os = "linux")]
extern "C" {
    fn getuid() -> u32;
}

#[cfg(target_os = "linux")]
fn default_home_trash() -> Result<std::path::PathBuf, (String, bool)> {
    let home = std::env::var("HOME").map_err(|_| ("HOME environment variable not set".into(), true))?;
    Ok(std::path::PathBuf::from(home).join(".local/share/Trash"))
}

#[cfg(target_os = "linux")]
fn find_mount_root(path: &Path, target_dev: u64) -> std::path::PathBuf {
    use std::os::unix::fs::MetadataExt;
    let mut current = if path.is_dir() {
        path.to_path_buf()
    } else {
        path.parent().unwrap_or(Path::new("/")).to_path_buf()
    };
    while let Some(parent) = current.parent() {
        if let Ok(meta) = std::fs::metadata(parent) {
            if meta.dev() != target_dev {
                break;
            }
            current = parent.to_path_buf();
        } else {
            break;
        }
    }
    current
}

#[cfg(unix)]
fn unique_trash_pair(
    files_dir: &Path,
    info_dir: &Path,
    orig_name: &str,
) -> (String, std::path::PathBuf) {
    let candidate = orig_name.to_string();
    let dest = files_dir.join(&candidate);
    let info = info_dir.join(format!("{candidate}.trashinfo"));
    if !dest.exists() && !info.exists() {
        return (candidate, dest);
    }

    let (stem, ext) = match orig_name.rfind('.') {
        Some(idx) if idx > 0 => (&orig_name[..idx], &orig_name[idx..]),
        _ => (orig_name, ""),
    };

    for i in 1..10_000 {
        let name = format!("{stem}_{i}{ext}");
        let dest = files_dir.join(&name);
        let info = info_dir.join(format!("{name}.trashinfo"));
        if !dest.exists() && !info.exists() {
            return (name, dest);
        }
    }

    let fallback = format!("{orig_name}_{}", std::process::id());
    (fallback.clone(), files_dir.join(fallback))
}

#[cfg(target_os = "macos")]
fn unique_child_path(dir: &Path, orig_name: &str) -> std::path::PathBuf {
    let direct = dir.join(orig_name);
    if !direct.exists() {
        return direct;
    }
    for i in 1..10_000 {
        let p = dir.join(format!("{orig_name}_{i}"));
        if !p.exists() {
            return p;
        }
    }
    dir.join(format!("{orig_name}_{}", std::process::id()))
}

/// Percent-encode a path per RFC 3986 / FreeDesktop Trash spec (preserving `/`, `-`, `_`, `.`, `~`).
pub fn percent_encode_trash_path(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for &b in path.as_bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'/' | b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push('%');
            out.push(hex_upper(b >> 4));
            out.push(hex_upper(b & 0x0F));
        }
    }
    out
}

fn hex_upper(v: u8) -> char {
    match v {
        0..=9 => (b'0' + v) as char,
        _ => (b'A' + (v - 10)) as char,
    }
}

/// Format current UTC timestamp as `YYYY-MM-DDTHH:MM:SS` (FreeDesktop Trash DeletionDate).
pub fn format_deletion_date_now() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format_unix_secs_iso(secs)
}

fn format_unix_secs_iso(secs: u64) -> String {
    let days = (secs / 86_400) as i64;
    let sod = secs % 86_400;
    let hh = sod / 3600;
    let mm = (sod % 3600) / 60;
    let ss = sod % 60;

    // Howard Hinnant civil_from_days algorithm (UTC).
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };

    format!("{year:04}-{m:02}-{d:02}T{hh:02}:{mm:02}:{ss:02}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percent_encodes_trash_paths_preserving_slashes() {
        assert_eq!(
            percent_encode_trash_path("/home/user/My File #1.mp4"),
            "/home/user/My%20File%20%231.mp4"
        );
    }

    #[test]
    fn formats_iso_timestamp_accurately() {
        // 2025-01-01T00:00:00
        assert_eq!(format_unix_secs_iso(1_735_689_600), "2025-01-01T00:00:00");
    }

    #[cfg(unix)]
    #[test]
    fn moves_file_to_freedesktop_trash_with_info_and_collision_handling() {
        let base = std::env::temp_dir().join(format!("spacelens_trash_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let trash = base.join("Trash");
        let src1 = base.join("report final.pdf");
        let src2_dir = base.join("sub");
        let src2 = src2_dir.join("report final.pdf");

        std::fs::create_dir_all(&src2_dir).unwrap();
        std::fs::write(&src1, b"first").unwrap();
        std::fs::write(&src2, b"second").unwrap();

        let dest1 = move_to_freedesktop_trash_dir(&src1, &trash).expect("trash 1 ok");
        let dest2 = move_to_freedesktop_trash_dir(&src2, &trash).expect("trash 2 ok");

        assert!(!src1.exists());
        assert!(!src2.exists());
        assert!(dest1.exists());
        assert!(dest2.exists());
        assert_ne!(dest1, dest2);

        let info1 = std::fs::read_to_string(trash.join("info/report final.pdf.trashinfo")).unwrap();
        assert!(info1.contains("[Trash Info]"));
        assert!(info1.contains("report%20final.pdf"));
        assert!(info1.contains("DeletionDate="));

        let _ = std::fs::remove_dir_all(&base);
    }
}
