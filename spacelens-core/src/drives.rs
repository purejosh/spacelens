use crate::models::DriveInfo;

/// Check whether the current process has Administrator privileges needed for raw NTFS `$MFT` reads.
#[cfg(windows)]
pub fn is_elevated() -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::Security::{
        GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY,
    };
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

    unsafe {
        let mut token: HANDLE = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return false;
        }
        let mut elevation = TOKEN_ELEVATION { TokenIsElevated: 0 };
        let mut size: u32 = 0;
        let ok = GetTokenInformation(
            token,
            TokenElevation,
            &mut elevation as *mut _ as *mut _,
            std::mem::size_of::<TOKEN_ELEVATION>() as u32,
            &mut size,
        );
        CloseHandle(token);
        ok != 0 && elevation.TokenIsElevated != 0
    }
}

#[cfg(not(windows))]
pub fn is_elevated() -> bool {
    false
}

/// Enumerate attached logical drives/volumes.
#[cfg(windows)]
pub fn list_drives() -> Vec<DriveInfo> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{
        GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW,
    };

    const DRIVE_REMOVABLE: u32 = 2;
    const DRIVE_FIXED: u32 = 3;
    const DRIVE_REMOTE: u32 = 4;

    let mask = unsafe { GetLogicalDrives() };
    let elevated = is_elevated();
    let mut drives = Vec::new();

    for i in 0..26u8 {
        if (mask & (1 << i)) == 0 {
            continue;
        }
        let letter = (b'A' + i) as char;
        let path = format!("{letter}:\\");
        let wide: Vec<u16> = OsStr::new(&path)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();

        let dtype = unsafe { GetDriveTypeW(wide.as_ptr()) };
        if dtype != DRIVE_FIXED && dtype != DRIVE_REMOVABLE && dtype != DRIVE_REMOTE {
            continue;
        }

        let mut free_avail: u64 = 0;
        let mut total_bytes: u64 = 0;
        let mut total_free: u64 = 0;
        unsafe {
            GetDiskFreeSpaceExW(
                wide.as_ptr(),
                &mut free_avail,
                &mut total_bytes,
                &mut total_free,
            );
        }

        let mut vol_name = [0u16; 261];
        let mut fs_name = [0u16; 64];
        let mut serial: u32 = 0;
        let ok = unsafe {
            GetVolumeInformationW(
                wide.as_ptr(),
                vol_name.as_mut_ptr(),
                vol_name.len() as u32,
                &mut serial,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                fs_name.as_mut_ptr(),
                fs_name.len() as u32,
            )
        };
        if ok == 0 {
            continue;
        }

        let label = utf16_nul_to_string(&vol_name);
        let fs_type = utf16_nul_to_string(&fs_name);
        let is_ntfs = fs_type.eq_ignore_ascii_case("NTFS");
        let used_bytes = total_bytes.saturating_sub(total_free);
        let drive_kind = match dtype {
            DRIVE_REMOVABLE => "Removable",
            DRIVE_REMOTE => "Network",
            _ => "Local Disk",
        };
        let volume_serial = (serial != 0).then(|| format!("{:04X}-{:04X}", serial >> 16, serial & 0xFFFF));

        drives.push(DriveInfo {
            id: format!("{letter}"),
            path,
            label: if label.is_empty() {
                drive_kind.to_string()
            } else {
                label
            },
            fs_type,
            total_bytes,
            used_bytes,
            free_bytes: total_free,
            supports_mft: is_ntfs && elevated,
            is_removable: dtype == DRIVE_REMOVABLE,
            drive_kind: drive_kind.to_string(),
            volume_serial,
        });
    }

    drives
}

#[cfg(windows)]
fn utf16_nul_to_string(buf: &[u16]) -> String {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..end])
}

/// Lightweight, zero-disk-I/O signature used by the background drive watcher.
/// On Windows this reads only the logical-drive bitmask (`GetLogicalDrives`).
#[cfg(windows)]
pub fn drive_watch_signature() -> String {
    use windows_sys::Win32::Storage::FileSystem::GetLogicalDrives;
    let mask = unsafe { GetLogicalDrives() };
    format!("{mask:08x}")
}

#[cfg(not(windows))]
pub fn drive_watch_signature() -> String {
    std::fs::read_to_string("/proc/mounts").unwrap_or_default()
}

#[cfg(not(windows))]
fn unescape_proc_mount_field(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'\\' && i + 3 < bytes.len() {
            if let Ok(oct) = std::str::from_utf8(&bytes[i + 1..i + 4]) {
                if let Ok(val) = u8::from_str_radix(oct, 8) {
                    out.push(val);
                    i += 4;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(not(windows))]
fn parse_external_linux_mounts(mounts_content: &str) -> Vec<DriveInfo> {
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();

    for line in mounts_content.lines() {
        let mut parts = line.split_whitespace();
        let (Some(_device), Some(raw_mount), Some(fs_type)) =
            (parts.next(), parts.next(), parts.next())
        else {
            continue;
        };

        let mount = unescape_proc_mount_field(raw_mount);
        let is_external_prefix = mount.starts_with("/media/")
            || mount.starts_with("/run/media/")
            || mount.starts_with("/mnt/");
        if !is_external_prefix || !seen.insert(mount.clone()) {
            continue;
        }

        // Skip obvious pseudo / container filesystems.
        if matches!(
            fs_type,
            "proc" | "sysfs" | "tmpfs" | "devtmpfs" | "cgroup" | "cgroup2" | "overlay" | "squashfs" | "autofs"
        ) {
            continue;
        }

        let is_network = matches!(fs_type, "nfs" | "nfs4" | "cifs" | "smb3" | "smbfs" | "fuse.sshfs");
        let label = std::path::Path::new(&mount)
            .file_name()
            .and_then(|n| n.to_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("External Drive")
            .to_string();

        out.push(DriveInfo {
            id: format!("mount:{mount}"),
            path: mount,
            label,
            fs_type: fs_type.to_uppercase(),
            total_bytes: 0,
            used_bytes: 0,
            free_bytes: 0,
            supports_mft: false,
            is_removable: !is_network,
            drive_kind: if is_network { "Network" } else { "Removable" }.into(),
            volume_serial: None,
        });
    }

    out
}

#[cfg(not(windows))]
pub fn list_drives() -> Vec<DriveInfo> {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/home".into());
    let mut drives = vec![
        DriveInfo {
            id: "home".into(),
            path: home,
            label: "Home".into(),
            fs_type: "POSIX".into(),
            total_bytes: 0,
            used_bytes: 0,
            free_bytes: 0,
            supports_mft: false,
            is_removable: false,
            drive_kind: "User Folder".into(),
            volume_serial: None,
        },
        DriveInfo {
            id: "root".into(),
            path: "/".into(),
            label: "Root".into(),
            fs_type: "POSIX".into(),
            total_bytes: 0,
            used_bytes: 0,
            free_bytes: 0,
            supports_mft: false,
            is_removable: false,
            drive_kind: "Local Disk".into(),
            volume_serial: None,
        },
    ];

    if let Ok(mounts) = std::fs::read_to_string("/proc/mounts") {
        drives.extend(parse_external_linux_mounts(&mounts));
    }

    drives
}

#[cfg(all(test, not(windows)))]
mod tests {
    use super::*;

    #[test]
    fn parses_external_usb_and_network_mounts() {
        let sample = "\
/dev/nvme0n1p2 / ext4 rw,relatime 0 0
tmpfs /run/tmpfs tmpfs rw 0 0
/dev/sdb1 /media/user/My\\040USB exfat rw,nosuid 0 0
//nas/share /mnt/nas cifs rw 0 0
/dev/loop0 /mnt/snap squashfs ro 0 0
";
        let found = parse_external_linux_mounts(sample);
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].label, "My USB");
        assert!(found[0].is_removable);
        assert_eq!(found[0].drive_kind, "Removable");
        assert_eq!(found[0].fs_type, "EXFAT");
        assert_eq!(found[1].label, "nas");
        assert!(!found[1].is_removable);
        assert_eq!(found[1].drive_kind, "Network");
    }
}
