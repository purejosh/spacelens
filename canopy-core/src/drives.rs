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
        let ok = unsafe {
            GetVolumeInformationW(
                wide.as_ptr(),
                vol_name.as_mut_ptr(),
                vol_name.len() as u32,
                std::ptr::null_mut(),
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
        });
    }

    drives
}

#[cfg(windows)]
fn utf16_nul_to_string(buf: &[u16]) -> String {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..end])
}

#[cfg(not(windows))]
pub fn list_drives() -> Vec<DriveInfo> {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/home".into());
    vec![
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
        },
    ]
}
