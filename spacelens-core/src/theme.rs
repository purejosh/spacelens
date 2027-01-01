/// Read the current Windows user accent color once at startup.
/// Returns a `#RRGGBB` hex string on Windows, or `None` on non-Windows / failure.
#[cfg(windows)]
pub fn get_system_accent_color() -> Option<String> {
    read_dwm_dword("AccentColor")
        .map(|abgr| {
            // HKCU\Software\Microsoft\Windows\DWM\AccentColor is stored as ABGR (0xAABBGGRR).
            let r = (abgr & 0xFF) as u8;
            let g = ((abgr >> 8) & 0xFF) as u8;
            let b = ((abgr >> 16) & 0xFF) as u8;
            format!("#{r:02x}{g:02x}{b:02x}")
        })
        .or_else(|| {
            read_dwm_dword("ColorizationColor").map(|argb| {
                // ColorizationColor is stored as ARGB (0xAARRGGBB).
                let r = ((argb >> 16) & 0xFF) as u8;
                let g = ((argb >> 8) & 0xFF) as u8;
                let b = (argb & 0xFF) as u8;
                format!("#{r:02x}{g:02x}{b:02x}")
            })
        })
}

#[cfg(windows)]
fn read_dwm_dword(value_name: &str) -> Option<u32> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::System::Registry::{
        RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD,
    };

    let subkey: Vec<u16> = OsStr::new(r"Software\Microsoft\Windows\DWM")
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let val: Vec<u16> = OsStr::new(value_name)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    let mut data: u32 = 0;
    let mut size: u32 = std::mem::size_of::<u32>() as u32;
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            subkey.as_ptr(),
            val.as_ptr(),
            RRF_RT_REG_DWORD,
            std::ptr::null_mut(),
            &mut data as *mut _ as *mut _,
            &mut size,
        )
    };
    if status == 0 {
        Some(data)
    } else {
        None
    }
}

#[cfg(not(windows))]
pub fn get_system_accent_color() -> Option<String> {
    None
}
