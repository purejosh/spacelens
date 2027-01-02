/// Check whether a filename is an internal NTFS metadata file/directory that should
/// never be shown to users or touched by cleanup actions.
/// Note: `$RECYCLE.BIN` is intentionally excluded here so users can see its disk usage
/// read-only (while Delete/Archive are still blocked by `protected_path_reason`).
pub fn is_ntfs_internal_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "$mft"
            | "$mftmirr"
            | "$logfile"
            | "$volume"
            | "$attrdef"
            | "$bitmap"
            | "$boot"
            | "$badclus"
            | "$secure"
            | "$upcase"
            | "$extend"
            | "$rmmetadata"
            | "$deleted"
            | "$usnjrnl"
            | "$objid"
            | "$quota"
            | "$reparse"
            | "$txf"
            | "$txflog"
            | "$tops"
            | "$corrupt"
            | "$verify"
    )
}

/// Returns a human-readable refusal message if `path` refers to a protected Windows/NTFS
/// system location that must never be deleted or archived directly by SpaceLens.
pub fn protected_path_reason(path: &str) -> Option<&'static str> {
    for raw in path.split(['\\', '/']) {
        let seg = raw.trim();
        if seg.is_empty() {
            continue;
        }
        let lower = seg.to_ascii_lowercase();
        if lower == "$recycle.bin" {
            return Some(
                "Recycle Bin is managed by Windows — open Recycle Bin in Windows to restore or empty it.",
            );
        }
        if lower == "system volume information" {
            return Some(
                "System Volume Information is managed by Windows (restore points & shadow copies) — adjust it via Windows System Protection settings.",
            );
        }
        if lower == "pagefile.sys" {
            return Some(
                "pagefile.sys is the Windows virtual memory paging file — adjust it via System Properties → Performance → Advanced → Virtual memory.",
            );
        }
        if lower == "hiberfil.sys" {
            return Some(
                "hiberfil.sys stores Windows hibernation & Fast Startup state — shrink or disable it with `powercfg /h off` (or `/h /size 50`) in an elevated terminal.",
            );
        }
        if lower == "swapfile.sys" {
            return Some(
                "swapfile.sys is managed automatically by Windows for modern app memory — do not delete it directly.",
            );
        }
        if is_ntfs_internal_name(&lower) {
            return Some(
                "Protected NTFS filesystem metadata cannot be deleted or archived.",
            );
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identifies_ntfs_internal_metadata() {
        assert!(is_ntfs_internal_name("$RmMetadata"));
        assert!(is_ntfs_internal_name("$Deleted"));
        assert!(is_ntfs_internal_name("$Extend"));
        assert!(is_ntfs_internal_name("$MFT"));
        assert!(!is_ntfs_internal_name("$RECYCLE.BIN"));
        assert!(!is_ntfs_internal_name("System Volume Information"));
        assert!(!is_ntfs_internal_name("pagefile.sys"));
        assert!(!is_ntfs_internal_name("hiberfil.sys"));
        assert!(!is_ntfs_internal_name("swapfile.sys"));
        assert!(!is_ntfs_internal_name("Games"));
    }

    #[test]
    fn guards_recycle_bin_svi_and_metadata_paths() {
        assert!(protected_path_reason(r"C:\$RECYCLE.BIN").is_some());
        assert!(protected_path_reason(r"D:\$Recycle.Bin\S-1-5-21\foo.iso").is_some());
        assert!(protected_path_reason(r"C:\System Volume Information").is_some());
        assert!(protected_path_reason(r"C:\System Volume Information\{abc}.vhdx").is_some());
        assert!(protected_path_reason(r"C:\pagefile.sys").is_some());
        assert!(protected_path_reason(r"C:\hiberfil.sys").is_some());
        assert!(protected_path_reason(r"C:\swapfile.sys").is_some());
        assert!(protected_path_reason(r"C:\$Extend\$RmMetadata\$TxfLog").is_some());
        assert!(protected_path_reason(r"C:\$Deleted\12345").is_some());
        assert!(protected_path_reason(r"C:\Games\Title").is_none());
        assert!(protected_path_reason(r"/home/user/Downloads").is_none());
    }
}
