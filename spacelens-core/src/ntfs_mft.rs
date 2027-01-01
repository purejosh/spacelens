//! Direct NTFS Master File Table (MFT) reader for blazing-fast Windows disk scanning.
//!
//! The pure binary parsing functions ([`apply_fixups`], [`parse_data_runs`],
//! [`parse_mft_record`], [`ntfs_filetime_to_unix_ms`]) have zero OS dependencies and
//! are unit-tested on all platforms. The raw Win32 volume reader is compiled under
//! `#[cfg(windows)]` and uses `FSCTL_GET_NTFS_VOLUME_DATA` plus 4 MiB sequential reads
//! across `$MFT` data runs—mirroring WizTree's core scanning technique.

use crate::models::{RawEntry, ScanProgress};

/// NTFS attribute type identifiers.
pub const ATTR_STANDARD_INFORMATION: u32 = 0x10;
pub const ATTR_ATTRIBUTE_LIST: u32 = 0x20;
pub const ATTR_FILE_NAME: u32 = 0x30;
pub const ATTR_DATA: u32 = 0x80;
pub const ATTR_END_MARKER: u32 = 0xFFFF_FFFF;

/// Per the NTFS specification, Update Sequence Array (USA) fixups always operate
/// on 512-byte strides regardless of the volume's physical sector size (e.g. 4K NVMe).
pub const NTFS_USA_SECTOR_SIZE: usize = 512;

/// Well-known NTFS MFT record indices.
pub const MFT_RECORD_MFT: u64 = 0;
pub const MFT_RECORD_ROOT_DIR: u64 = 5;

/// FILE record header flags.
pub const RECORD_FLAG_IN_USE: u16 = 0x0001;
pub const RECORD_FLAG_DIRECTORY: u16 = 0x0002;

/// NTFS non-resident attribute header flags.
const ATTR_FLAG_COMPRESSED: u16 = 0x0001;
const ATTR_FLAG_SPARSE: u16 = 0x8000;

/// NTFS filename namespaces (lower values are worse than Win32).
pub const NAMESPACE_POSIX: u8 = 0;
pub const NAMESPACE_WIN32: u8 = 1;
pub const NAMESPACE_DOS: u8 = 2;
pub const NAMESPACE_WIN32_AND_DOS: u8 = 3;

/// Parsed contents of a single MFT `FILE` record — either a base record or an
/// extension record whose attributes belong to a base record (common for large,
/// fragmented game files and packages with `$ATTRIBUTE_LIST`).
#[derive(Debug, Clone)]
pub enum MftRecordPart {
    Base {
        record_id: u64,
        is_dir: bool,
        best_name: Option<(u8, u64, String)>,
        modified_ms: u64,
        unnamed_data: Option<(u64, u64)>, // (size, allocated)
    },
    Extension {
        base_record_id: u64,
        best_name: Option<(u8, u64, String)>,
        modified_ms: u64,
        unnamed_data: Option<(u64, u64)>, // (size, allocated)
    },
}

/// A contiguous physical run of clusters on disk representing part of `$MFT`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DataRun {
    /// Absolute Logical Cluster Number (LCN) on the volume, or `None` for a sparse run.
    pub lcn: Option<u64>,
    /// Number of contiguous clusters in this run.
    pub cluster_count: u64,
}

/// Convert a 64-bit Windows FILETIME (100ns ticks since 1601-01-01) to Unix epoch milliseconds.
pub fn ntfs_filetime_to_unix_ms(filetime: u64) -> u64 {
    const EPOCH_DIFF_100NS: u64 = 116_444_736_000_000_000;
    if filetime <= EPOCH_DIFF_100NS {
        0
    } else {
        (filetime - EPOCH_DIFF_100NS) / 10_000
    }
}

/// Apply NTFS Update Sequence Array (USA) fixups to a raw FILE record buffer.
///
/// NTFS writes a 16-bit update sequence number into the last two bytes of every
/// 512-byte stride to detect torn writes; the original bytes are stored in the USA.
pub fn apply_fixups(record: &mut [u8], stride_size: usize) -> Result<(), &'static str> {
    if record.len() < 48 {
        return Err("MFT record shorter than header");
    }
    if &record[0..4] != b"FILE" {
        return Err("Invalid FILE record signature");
    }

    let usa_offset = read_u16(record, 0x04) as usize;
    let usa_count = read_u16(record, 0x06) as usize;
    if usa_count < 2 {
        return Err("Invalid USA entry count");
    }
    if usa_offset + usa_count * 2 > record.len() {
        return Err("USA extends beyond record bounds");
    }

    let usn = [record[usa_offset], record[usa_offset + 1]];
    let num_sectors = usa_count - 1;

    for i in 0..num_sectors {
        let sector_end = (i + 1) * stride_size;
        if sector_end > record.len() {
            return Err("Fixup sector exceeds record length");
        }
        let fixup_pos = sector_end - 2;
        if record[fixup_pos] != usn[0] || record[fixup_pos + 1] != usn[1] {
            return Err("Torn write detected (USN mismatch)");
        }
        let orig_offset = usa_offset + 2 + i * 2;
        record[fixup_pos] = record[orig_offset];
        record[fixup_pos + 1] = record[orig_offset + 1];
    }

    Ok(())
}

/// Decode NTFS non-resident attribute data runs into physical `(lcn, cluster_count)` extents.
pub fn parse_data_runs(bytes: &[u8]) -> Result<Vec<DataRun>, &'static str> {
    let mut runs = Vec::new();
    let mut pos = 0usize;
    let mut current_lcn: i64 = 0;

    while pos < bytes.len() {
        let header = bytes[pos];
        pos += 1;
        if header == 0x00 {
            break;
        }

        let len_size = (header & 0x0F) as usize;
        let offset_size = ((header >> 4) & 0x0F) as usize;
        if len_size == 0 || len_size > 8 || offset_size > 8 {
            return Err("Malformed data run header size");
        }
        if pos + len_size + offset_size > bytes.len() {
            return Err("Truncated data run stream");
        }

        // Cluster count is unsigned little-endian.
        let mut cluster_count: u64 = 0;
        for i in 0..len_size {
            cluster_count |= (bytes[pos + i] as u64) << (i * 8);
        }
        pos += len_size;

        // Offset is signed little-endian delta relative to the previous LCN.
        if offset_size == 0 {
            runs.push(DataRun {
                lcn: None,
                cluster_count,
            });
        } else {
            let mut raw_delta: u64 = 0;
            for i in 0..offset_size {
                raw_delta |= (bytes[pos + i] as u64) << (i * 8);
            }
            pos += offset_size;

            // Sign-extend based on the highest byte of the delta.
            let sign_bit = 1u64 << (offset_size * 8 - 1);
            let delta: i64 = if raw_delta & sign_bit != 0 {
                let mask = !((1u64 << (offset_size * 8)) - 1);
                (raw_delta | mask) as i64
            } else {
                raw_delta as i64
            };

            current_lcn = current_lcn
                .checked_add(delta)
                .ok_or("Data run LCN overflow")?;
            if current_lcn < 0 {
                return Err("Negative LCN encountered");
            }

            runs.push(DataRun {
                lcn: Some(current_lcn as u64),
                cluster_count,
            });
        }
    }

    Ok(runs)
}

/// Extract `$MFT` physical data runs from record #0 (after fixups have been applied).
pub fn extract_mft_data_runs(record0: &[u8]) -> Result<Vec<DataRun>, &'static str> {
    let mut offset = read_u16(record0, 0x14) as usize;
    let mut saw_attr_list = false;
    while offset + 8 <= record0.len() {
        let attr_type = read_u32(record0, offset);
        if attr_type == ATTR_END_MARKER || attr_type == 0 {
            break;
        }
        let attr_len = read_u32(record0, offset + 4) as usize;
        if attr_len < 16 || offset + attr_len > record0.len() {
            break;
        }
        let non_resident = record0[offset + 0x08] != 0;
        let name_len = record0[offset + 0x09];
        if attr_type == ATTR_ATTRIBUTE_LIST {
            saw_attr_list = true;
        }
        if attr_type == ATTR_DATA && name_len == 0 && non_resident {
            if attr_len < 0x40 || offset + 0x40 > record0.len() {
                return Err("Truncated non-resident $DATA header");
            }
            let run_offset = read_u16(record0, offset + 0x20) as usize;
            if offset + run_offset >= offset + attr_len {
                return Err("Invalid data run offset in $MFT");
            }
            return parse_data_runs(&record0[offset + run_offset..offset + attr_len]);
        }
        offset += attr_len;
    }
    if saw_attr_list {
        Err("$MFT uses an $ATTRIBUTE_LIST (heavily fragmented MFT); fell back to parallel directory scan")
    } else {
        Err("Unnamed non-resident $DATA attribute not found in record #0")
    }
}

/// Parse a single fixed-up MFT `FILE` record into a base or extension part.
///
/// Extension records (`base_ref != 0`) are returned as [`MftRecordPart::Extension`]
/// so their `$DATA` (file size & allocated size), timestamps, and `$FILE_NAME`
/// attributes can be merged back into the owning base record.
pub fn parse_mft_record_part(
    record_id: u64,
    record: &[u8],
) -> Result<Option<MftRecordPart>, &'static str> {
    if record.len() < 48 || &record[0..4] != b"FILE" {
        return Ok(None);
    }
    let flags = read_u16(record, 0x16);
    if flags & RECORD_FLAG_IN_USE == 0 {
        return Ok(None);
    }

    let base_ref = read_u64(record, 0x20) & 0x0000_FFFF_FFFF_FFFF;
    let is_dir = (flags & RECORD_FLAG_DIRECTORY) != 0;
    let mut offset = read_u16(record, 0x14) as usize;

    let mut best_name: Option<(u8, u64, String)> = None; // (priority, parent_id, name)
    let mut modified_ms: u64 = 0;
    let mut unnamed_data: Option<(u64, u64)> = None; // (size, allocated)

    while offset + 8 <= record.len() {
        let attr_type = read_u32(record, offset);
        if attr_type == ATTR_END_MARKER || attr_type == 0 {
            break;
        }
        let attr_len = read_u32(record, offset + 4) as usize;
        if attr_len < 16 || offset + attr_len > record.len() {
            break;
        }
        let non_resident = record[offset + 0x08] != 0;
        let name_len = record[offset + 0x09];

        match attr_type {
            ATTR_STANDARD_INFORMATION if !non_resident => {
                if let Some(val) = resident_value(record, offset, attr_len) {
                    if val.len() >= 24 {
                        modified_ms = ntfs_filetime_to_unix_ms(read_u64(val, 0x08));
                    }
                }
            }
            ATTR_FILE_NAME if !non_resident => {
                if let Some(val) = resident_value(record, offset, attr_len) {
                    if val.len() >= 66 {
                        let parent_id = read_u64(val, 0x00) & 0x0000_FFFF_FFFF_FFFF;
                        let fn_name_len = val[0x40] as usize;
                        let namespace = val[0x41];
                        let name_bytes_end = 0x42 + fn_name_len * 2;
                        if name_bytes_end <= val.len() {
                            let priority = namespace_priority(namespace);
                            let should_take = match &best_name {
                                None => true,
                                Some((cur_prio, _, _)) => priority > *cur_prio,
                            };
                            if should_take {
                                let utf16: Vec<u16> = val[0x42..name_bytes_end]
                                    .chunks_exact(2)
                                    .map(|c| u16::from_le_bytes([c[0], c[1]]))
                                    .collect();
                                let decoded = String::from_utf16_lossy(&utf16);
                                best_name = Some((priority, parent_id, decoded));
                            }
                        }
                    }
                }
            }
            ATTR_DATA if name_len == 0 && unnamed_data.is_none() => {
                if non_resident {
                    if attr_len >= 0x38 && offset + 0x38 <= record.len() {
                        let start_vcn = read_u64(record, offset + 0x10);
                        // Only the first extent (starting_vcn == 0) holds the authoritative
                        // logical file size and total allocated/compressed size.
                        if start_vcn == 0 {
                            let attr_flags = read_u16(record, offset + 0x0C);
                            let comp_unit = read_u16(record, offset + 0x22);
                            let is_compressed_or_sparse = (attr_flags & ATTR_FLAG_SPARSE) != 0
                                || ((attr_flags & ATTR_FLAG_COMPRESSED) != 0 && comp_unit > 0);
                            let allocated = if is_compressed_or_sparse
                                && attr_len >= 0x48
                                && offset + 0x48 <= record.len()
                            {
                                read_u64(record, offset + 0x40)
                            } else {
                                read_u64(record, offset + 0x28)
                            };
                            let size = read_u64(record, offset + 0x30);
                            unnamed_data = Some((size, allocated));
                        }
                    }
                } else if let Some(val) = resident_value(record, offset, attr_len) {
                    unnamed_data = Some((val.len() as u64, 0));
                }
            }
            _ => {}
        }

        offset += attr_len;
    }

    if base_ref != 0 {
        // Skip internal NTFS metadata extensions ($MFT, $LogFile, etc.) except root.
        if base_ref < 24 && base_ref != MFT_RECORD_ROOT_DIR {
            return Ok(None);
        }
        if best_name.is_none() && unnamed_data.is_none() && modified_ms == 0 {
            return Ok(None);
        }
        return Ok(Some(MftRecordPart::Extension {
            base_record_id: base_ref,
            best_name,
            modified_ms,
            unnamed_data,
        }));
    }

    // Hide NTFS internal metadata files ($MFT, $LogFile, $Bitmap, etc.) except root dir.
    if record_id < 24 && record_id != MFT_RECORD_ROOT_DIR {
        return Ok(None);
    }

    Ok(Some(MftRecordPart::Base {
        record_id,
        is_dir,
        best_name,
        modified_ms,
        unnamed_data,
    }))
}

/// Merge parsed base and extension MFT records into finalized [`RawEntry`] items.
///
/// For heavily fragmented files (like large AAA game archives) or files with many
/// attributes, `$DATA` (`start_vcn == 0`) or `$FILE_NAME` often lives inside one or
/// more extension records. This O(n) pass restores every file's true size and name.
pub fn assemble_mft_entries(parts: Vec<MftRecordPart>) -> Vec<RawEntry> {
    use std::collections::HashMap;

    struct Accumulator {
        is_dir: bool,
        best_name: Option<(u8, u64, String)>,
        modified_ms: u64,
        unnamed_data: Option<(u64, u64)>,
    }

    let mut by_id: HashMap<u64, Accumulator> = HashMap::with_capacity(parts.len());
    let mut extensions = Vec::new();

    for part in parts {
        match part {
            MftRecordPart::Base {
                record_id,
                is_dir,
                best_name,
                modified_ms,
                unnamed_data,
            } => {
                by_id.insert(
                    record_id,
                    Accumulator {
                        is_dir,
                        best_name,
                        modified_ms,
                        unnamed_data,
                    },
                );
            }
            MftRecordPart::Extension {
                base_record_id,
                best_name,
                modified_ms,
                unnamed_data,
            } => {
                extensions.push((base_record_id, best_name, modified_ms, unnamed_data));
            }
        }
    }

    for (base_id, ext_name, ext_mod, ext_data) in extensions {
        if let Some(acc) = by_id.get_mut(&base_id) {
            if let Some((prio, parent_id, name)) = ext_name {
                let take = match &acc.best_name {
                    None => true,
                    Some((cur_prio, _, _)) => prio > *cur_prio,
                };
                if take {
                    acc.best_name = Some((prio, parent_id, name));
                }
            }
            if ext_mod > acc.modified_ms {
                acc.modified_ms = ext_mod;
            }
            if acc.unnamed_data.is_none() {
                if let Some(data) = ext_data {
                    acc.unnamed_data = Some(data);
                }
            }
        }
    }

    let mut entries = Vec::with_capacity(by_id.len());
    for (record_id, acc) in by_id {
        let Some((_, parent_id, name)) = acc.best_name else {
            continue;
        };
        let (size, allocated) = if acc.is_dir {
            (0, 0)
        } else {
            acc.unnamed_data.unwrap_or((0, 0))
        };
        entries.push(RawEntry {
            record_id,
            parent_id,
            name,
            is_dir: acc.is_dir,
            size,
            allocated,
            modified: acc.modified_ms,
        });
    }

    entries
}

/// Convenience wrapper for parsing a single standalone base MFT record.
pub fn parse_mft_record(record_id: u64, record: &[u8]) -> Result<Option<RawEntry>, &'static str> {
    let Some(part) = parse_mft_record_part(record_id, record)? else {
        return Ok(None);
    };
    Ok(assemble_mft_entries(vec![part]).into_iter().next())
}

fn namespace_priority(ns: u8) -> u8 {
    match ns {
        NAMESPACE_WIN32 => 4,
        NAMESPACE_WIN32_AND_DOS => 3,
        NAMESPACE_POSIX => 2,
        NAMESPACE_DOS => 1,
        _ => 0,
    }
}

fn resident_value(record: &[u8], attr_offset: usize, attr_len: usize) -> Option<&[u8]> {
    if attr_len < 0x18 {
        return None;
    }
    let value_len = read_u32(record, attr_offset + 0x10) as usize;
    let value_offset = read_u16(record, attr_offset + 0x14) as usize;
    let start = attr_offset + value_offset;
    let end = start.checked_add(value_len)?;
    if end > attr_offset + attr_len || end > record.len() {
        return None;
    }
    Some(&record[start..end])
}

#[inline]
fn read_u16(buf: &[u8], offset: usize) -> u16 {
    u16::from_le_bytes([buf[offset], buf[offset + 1]])
}

#[inline]
fn read_u32(buf: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes([
        buf[offset],
        buf[offset + 1],
        buf[offset + 2],
        buf[offset + 3],
    ])
}

#[inline]
fn read_u64(buf: &[u8], offset: usize) -> u64 {
    u64::from_le_bytes([
        buf[offset],
        buf[offset + 1],
        buf[offset + 2],
        buf[offset + 3],
        buf[offset + 4],
        buf[offset + 5],
        buf[offset + 6],
        buf[offset + 7],
    ])
}

/// Read an entire NTFS volume directly via `\\.\X:` and `$MFT` data runs (Windows + Admin).
#[cfg(windows)]
pub fn scan_volume_mft<F, P>(
    volume_letter: char,
    cancel: &std::sync::atomic::AtomicBool,
    mut on_progress: F,
    mut on_partial: P,
) -> Result<Vec<RawEntry>, String>
where
    F: FnMut(ScanProgress),
    P: FnMut(&[MftRecordPart]),
{
    use std::ffi::OsStr;
    use std::mem::{size_of, zeroed};
    use std::os::windows::ffi::OsStrExt;
    use std::sync::atomic::Ordering;
    use std::time::Instant;
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Storage::FileSystem::{
        CreateFileW, ReadFile, SetFilePointerEx, FILE_BEGIN, FILE_FLAG_SEQUENTIAL_SCAN,
        FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
    };
    use windows_sys::Win32::System::Ioctl::{FSCTL_GET_NTFS_VOLUME_DATA, NTFS_VOLUME_DATA_BUFFER};
    use windows_sys::Win32::System::IO::DeviceIoControl;

    let start = Instant::now();
    let mut last_partial = Instant::now();
    let device_path = format!(r"\\.\{}:", volume_letter.to_ascii_uppercase());
    let wide_path: Vec<u16> = OsStr::new(&device_path)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    const GENERIC_READ: u32 = 0x8000_0000;
    let handle = unsafe {
        CreateFileW(
            wide_path.as_ptr(),
            GENERIC_READ,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            std::ptr::null(),
            OPEN_EXISTING,
            FILE_FLAG_SEQUENTIAL_SCAN,
            std::ptr::null_mut(),
        )
    };

    if handle == INVALID_HANDLE_VALUE {
        let code = unsafe { GetLastError() };
        return Err(format!(
            "Could not open raw NTFS volume {device_path} (Win32 error {code}). Run SpaceLens as Administrator for instant MFT scanning."
        ));
    }

    struct HandleGuard(windows_sys::Win32::Foundation::HANDLE);
    impl Drop for HandleGuard {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
    let _guard = HandleGuard(handle);

    let mut vol_data: NTFS_VOLUME_DATA_BUFFER = unsafe { zeroed() };
    let mut bytes_returned: u32 = 0;
    let ok = unsafe {
        DeviceIoControl(
            handle,
            FSCTL_GET_NTFS_VOLUME_DATA,
            std::ptr::null(),
            0,
            &mut vol_data as *mut _ as *mut _,
            size_of::<NTFS_VOLUME_DATA_BUFFER>() as u32,
            &mut bytes_returned,
            std::ptr::null_mut(),
        )
    };
    if ok == 0 {
        let code = unsafe { GetLastError() };
        return Err(format!(
            "FSCTL_GET_NTFS_VOLUME_DATA failed for {device_path} (Win32 error {code})"
        ));
    }

    let sector_size = (vol_data.BytesPerSector as usize).max(NTFS_USA_SECTOR_SIZE);
    let cluster_size = vol_data.BytesPerCluster as u64;
    let record_size = vol_data.BytesPerFileRecordSegment as usize;
    let mft_start_byte = vol_data.MftStartLcn as u64 * cluster_size;
    let mft_valid_len = vol_data.MftValidDataLength as u64;

    // Read MFT record #0 to discover all fragmented extents (data runs) of $MFT.
    let read_size0 = ((record_size + sector_size - 1) / sector_size) * sector_size;
    let mut record0 = vec![0u8; read_size0];
    unsafe {
        let mut new_pos: i64 = 0;
        if SetFilePointerEx(handle, mft_start_byte as i64, &mut new_pos, FILE_BEGIN) == 0 {
            let code = GetLastError();
            return Err(format!("Failed to seek to $MFT start (Win32 error {code})"));
        }
        let mut read_bytes: u32 = 0;
        if ReadFile(
            handle,
            record0.as_mut_ptr() as *mut _,
            read_size0 as u32,
            &mut read_bytes,
            std::ptr::null_mut(),
        ) == 0
        {
            let code = GetLastError();
            return Err(format!("Failed to read $MFT record #0 (Win32 error {code})"));
        }
    }

    let rec0 = &mut record0[..record_size];
    apply_fixups(rec0, NTFS_USA_SECTOR_SIZE).map_err(|e| e.to_string())?;
    let runs = extract_mft_data_runs(rec0).map_err(|e| e.to_string())?;

    let total_run_bytes: u64 = runs.iter().map(|r| r.cluster_count * cluster_size).sum();
    let effective_mft_len = if mft_valid_len > 0 {
        mft_valid_len
    } else {
        total_run_bytes
    };
    let estimated_records = effective_mft_len / record_size as u64;

    const CHUNK_BYTES: usize = 4 * 1024 * 1024; // 4 MiB sequential aligned reads
    let chunk_size = (CHUNK_BYTES / record_size) * record_size;
    let mut buffer = vec![0u8; chunk_size];

    let mut parts = Vec::with_capacity((estimated_records as usize).min(2_000_000));
    let mut record_id: u64 = 0;
    let mut bytes_processed: u64 = 0;

    for run in runs {
        if cancel.load(Ordering::Relaxed) {
            return Err("Scan cancelled".into());
        }
        if bytes_processed >= effective_mft_len {
            break;
        }
        let run_bytes = run.cluster_count * cluster_size;
        let Some(lcn) = run.lcn else {
            record_id += run_bytes / record_size as u64;
            bytes_processed += run_bytes;
            continue;
        };

        let mut remaining = run_bytes;
        let mut disk_offset = lcn * cluster_size;

        while remaining > 0 && bytes_processed < effective_mft_len {
            if cancel.load(Ordering::Relaxed) {
                return Err("Scan cancelled".into());
            }
            let to_read = remaining
                .min(chunk_size as u64)
                .min(effective_mft_len - bytes_processed) as usize;
            let aligned_read = ((to_read + sector_size - 1) / sector_size) * sector_size;
            let read_len = aligned_read.min(buffer.len());

            unsafe {
                let mut new_pos: i64 = 0;
                if SetFilePointerEx(handle, disk_offset as i64, &mut new_pos, FILE_BEGIN) == 0 {
                    break;
                }
                let mut actual: u32 = 0;
                if ReadFile(
                    handle,
                    buffer.as_mut_ptr() as *mut _,
                    read_len as u32,
                    &mut actual,
                    std::ptr::null_mut(),
                ) == 0
                    || actual == 0
                {
                    break;
                }
                let usable = (actual as usize).min(to_read);
                let processed = (usable / record_size) * record_size;
                if processed == 0 {
                    break;
                }
                for chunk in buffer[..processed].chunks_exact_mut(record_size) {
                    if apply_fixups(chunk, NTFS_USA_SECTOR_SIZE).is_ok() {
                        if let Ok(Some(part)) = parse_mft_record_part(record_id, chunk) {
                            parts.push(part);
                        }
                    }
                    record_id += 1;
                }
                bytes_processed += processed as u64;
                disk_offset += processed as u64;
                remaining = remaining.saturating_sub(processed as u64);
            }

            let pct = if estimated_records > 0 {
                ((record_id as f32 / estimated_records as f32) * 100.0).min(96.0)
            } else {
                0.0
            };
            on_progress(ScanProgress {
                phase: "Reading NTFS $MFT".into(),
                records_scanned: record_id,
                total_records_estimate: Some(estimated_records),
                elapsed_ms: start.elapsed().as_millis() as u64,
                percent: pct,
            });

            if last_partial.elapsed().as_millis() >= 480 && !parts.is_empty() {
                on_partial(&parts);
                last_partial = Instant::now();
            }
        }
    }

    Ok(assemble_mft_entries(parts))
}

/// Non-Windows stub returning an informative error so the caller uses the parallel fallback.
#[cfg(not(windows))]
pub fn scan_volume_mft<F, P>(
    _volume_letter: char,
    _cancel: &std::sync::atomic::AtomicBool,
    _on_progress: F,
    _on_partial: P,
) -> Result<Vec<RawEntry>, String>
where
    F: FnMut(ScanProgress),
    P: FnMut(&[MftRecordPart]),
{
    Err("Direct NTFS $MFT scanning is only available on Windows volumes.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_contiguous_fragmented_and_sparse_data_runs() {
        // Run 1: header 0x31 -> len 1 byte (0x10 = 16 clusters), signed offset 3 bytes (0x0C0000 = +786432)
        // Run 2: header 0x21 -> len 1 byte (0x08 = 8 clusters), signed offset 2 bytes (-256 = 0xFF00)
        // Run 3: header 0x01 -> len 1 byte (0x04 = 4 clusters), sparse (offset_size = 0)
        // End: 0x00
        let raw = [0x31, 0x10, 0x00, 0x00, 0x0C, 0x21, 0x08, 0x00, 0xFF, 0x01, 0x04, 0x00];
        let runs = parse_data_runs(&raw).expect("valid runs");
        assert_eq!(runs.len(), 3);
        assert_eq!(
            runs[0],
            DataRun {
                lcn: Some(0x0C0000),
                cluster_count: 16
            }
        );
        assert_eq!(
            runs[1],
            DataRun {
                lcn: Some(0x0C0000 - 256),
                cluster_count: 8
            }
        );
        assert_eq!(
            runs[2],
            DataRun {
                lcn: None,
                cluster_count: 4
            }
        );
    }

    #[test]
    fn applies_usa_fixups_and_parses_file_record() {
        let mut rec = vec![0u8; 1024];
        rec[0..4].copy_from_slice(b"FILE");
        // USA offset = 0x30, count = 3 (USN + 2 sectors)
        rec[0x04..0x06].copy_from_slice(&0x30u16.to_le_bytes());
        rec[0x06..0x08].copy_from_slice(&3u16.to_le_bytes());
        // First attr offset = 0x38
        rec[0x14..0x16].copy_from_slice(&0x38u16.to_le_bytes());
        // Flags: in-use file
        rec[0x16..0x18].copy_from_slice(&RECORD_FLAG_IN_USE.to_le_bytes());

        // Populate USA: USN = 0x1234, orig sector 0 tail = 0xABCD, sector 1 tail = 0xEFEF
        rec[0x30..0x32].copy_from_slice(&0x1234u16.to_le_bytes());
        rec[0x32..0x34].copy_from_slice(&0xABCDu16.to_le_bytes());
        rec[0x34..0x36].copy_from_slice(&0xEFEFu16.to_le_bytes());
        rec[510..512].copy_from_slice(&0x1234u16.to_le_bytes());
        rec[1022..1024].copy_from_slice(&0x1234u16.to_le_bytes());

        // Add $FILE_NAME attribute at 0x38
        let name_utf16: Vec<u16> = "movie.mkv".encode_utf16().collect();
        let val_len = 0x42 + name_utf16.len() * 2;
        let attr_len = (0x18 + val_len + 7) & !7;
        let mut off = 0x38usize;
        rec[off..off + 4].copy_from_slice(&ATTR_FILE_NAME.to_le_bytes());
        rec[off + 4..off + 8].copy_from_slice(&(attr_len as u32).to_le_bytes());
        rec[off + 0x10..off + 0x14].copy_from_slice(&(val_len as u32).to_le_bytes());
        rec[off + 0x14..off + 0x16].copy_from_slice(&0x18u16.to_le_bytes());
        let val = off + 0x18;
        // Parent MFT record = 5 (root dir)
        rec[val..val + 8].copy_from_slice(&5u64.to_le_bytes());
        rec[val + 0x40] = name_utf16.len() as u8;
        rec[val + 0x41] = NAMESPACE_WIN32;
        for (i, ch) in name_utf16.iter().enumerate() {
            rec[val + 0x42 + i * 2..val + 0x44 + i * 2].copy_from_slice(&ch.to_le_bytes());
        }

        // Add non-resident $DATA attribute (size 100 MB, allocated 104 MB)
        off += attr_len;
        let data_len = 0x40usize;
        rec[off..off + 4].copy_from_slice(&ATTR_DATA.to_le_bytes());
        rec[off + 4..off + 8].copy_from_slice(&(data_len as u32).to_le_bytes());
        rec[off + 0x08] = 1; // non-resident
        rec[off + 0x28..off + 0x30].copy_from_slice(&(104_857_600u64).to_le_bytes());
        rec[off + 0x30..off + 0x38].copy_from_slice(&(100_000_000u64).to_le_bytes());

        // End marker
        off += data_len;
        rec[off..off + 4].copy_from_slice(&ATTR_END_MARKER.to_le_bytes());

        apply_fixups(&mut rec, 512).expect("fixups succeed");
        assert_eq!(&rec[510..512], &0xABCDu16.to_le_bytes());
        assert_eq!(&rec[1022..1024], &0xEFEFu16.to_le_bytes());

        let parsed = parse_mft_record(42, &rec)
            .expect("parse ok")
            .expect("entry present");
        assert_eq!(parsed.name, "movie.mkv");
        assert_eq!(parsed.parent_id, 5);
        assert!(!parsed.is_dir);
        assert_eq!(parsed.size, 100_000_000);
        assert_eq!(parsed.allocated, 104_857_600);
    }

    #[test]
    fn converts_windows_filetime_to_unix_ms() {
        // 2025-01-01T00:00:00Z = 1735689600 seconds
        let ft = 116_444_736_000_000_000u64 + 1_735_689_600u64 * 10_000_000;
        assert_eq!(ntfs_filetime_to_unix_ms(ft), 1_735_689_600_000);
    }

    fn make_base_header(flags: u16, base_ref: u64) -> Vec<u8> {
        let mut rec = vec![0u8; 1024];
        rec[0..4].copy_from_slice(b"FILE");
        rec[0x14..0x16].copy_from_slice(&0x38u16.to_le_bytes());
        rec[0x16..0x18].copy_from_slice(&flags.to_le_bytes());
        rec[0x20..0x28].copy_from_slice(&base_ref.to_le_bytes());
        rec
    }

    fn push_file_name_attr(rec: &mut [u8], off: usize, parent_id: u64, name: &str) -> usize {
        let name_utf16: Vec<u16> = name.encode_utf16().collect();
        let val_len = 0x42 + name_utf16.len() * 2;
        let attr_len = (0x18 + val_len + 7) & !7;
        rec[off..off + 4].copy_from_slice(&ATTR_FILE_NAME.to_le_bytes());
        rec[off + 4..off + 8].copy_from_slice(&(attr_len as u32).to_le_bytes());
        rec[off + 0x10..off + 0x14].copy_from_slice(&(val_len as u32).to_le_bytes());
        rec[off + 0x14..off + 0x16].copy_from_slice(&0x18u16.to_le_bytes());
        let val = off + 0x18;
        rec[val..val + 8].copy_from_slice(&parent_id.to_le_bytes());
        rec[val + 0x40] = name_utf16.len() as u8;
        rec[val + 0x41] = NAMESPACE_WIN32;
        for (i, ch) in name_utf16.iter().enumerate() {
            rec[val + 0x42 + i * 2..val + 0x44 + i * 2].copy_from_slice(&ch.to_le_bytes());
        }
        off + attr_len
    }

    #[test]
    fn merges_fragmented_file_size_from_extension_record() {
        // Base record #100 has $FILE_NAME only (simulating a heavily fragmented AAA game archive)
        let mut base = make_base_header(RECORD_FLAG_IN_USE, 0);
        let off = push_file_name_attr(&mut base, 0x38, 5, "fh6_world.zip");
        base[off..off + 4].copy_from_slice(&ATTR_END_MARKER.to_le_bytes());

        // Extension record #205 points back to base #100 and holds the non-resident $DATA
        let mut ext = make_base_header(RECORD_FLAG_IN_USE, 100);
        let mut eoff = 0x38usize;
        // First insert a continuation extent (start_vcn > 0) to confirm it does not lock out start_vcn == 0
        ext[eoff..eoff + 4].copy_from_slice(&ATTR_DATA.to_le_bytes());
        ext[eoff + 4..eoff + 8].copy_from_slice(&0x40u32.to_le_bytes());
        ext[eoff + 0x08] = 1;
        ext[eoff + 0x10..eoff + 0x18].copy_from_slice(&4096u64.to_le_bytes());
        eoff += 0x40;

        // Authoritative first extent (start_vcn == 0): 83.2 GiB
        let size_bytes = 89_335_319_756u64;
        let alloc_bytes = 89_335_320_576u64;
        ext[eoff..eoff + 4].copy_from_slice(&ATTR_DATA.to_le_bytes());
        ext[eoff + 4..eoff + 8].copy_from_slice(&0x40u32.to_le_bytes());
        ext[eoff + 0x08] = 1;
        ext[eoff + 0x10..eoff + 0x18].copy_from_slice(&0u64.to_le_bytes());
        ext[eoff + 0x28..eoff + 0x30].copy_from_slice(&alloc_bytes.to_le_bytes());
        ext[eoff + 0x30..eoff + 0x38].copy_from_slice(&size_bytes.to_le_bytes());
        eoff += 0x40;
        ext[eoff..eoff + 4].copy_from_slice(&ATTR_END_MARKER.to_le_bytes());

        let base_part = parse_mft_record_part(100, &base)
            .expect("base ok")
            .expect("base present");
        let ext_part = parse_mft_record_part(205, &ext)
            .expect("ext ok")
            .expect("ext present");

        let merged = assemble_mft_entries(vec![base_part, ext_part]);
        assert_eq!(merged.len(), 1);
        assert_eq!(merged[0].name, "fh6_world.zip");
        assert_eq!(merged[0].size, size_bytes);
        assert_eq!(merged[0].allocated, alloc_bytes);
    }

    #[test]
    fn reads_compressed_size_for_allocated_while_preserving_logical_size() {
        let mut rec = make_base_header(RECORD_FLAG_IN_USE, 0);
        let mut off = push_file_name_attr(&mut rec, 0x38, 5, "sparse.bin");
        rec[off..off + 4].copy_from_slice(&ATTR_DATA.to_le_bytes());
        rec[off + 4..off + 8].copy_from_slice(&0x48u32.to_le_bytes());
        rec[off + 0x08] = 1; // non-resident
        rec[off + 0x0C..off + 0x0E].copy_from_slice(&ATTR_FLAG_SPARSE.to_le_bytes());
        rec[off + 0x28..off + 0x30].copy_from_slice(&(10_000_000u64).to_le_bytes());
        rec[off + 0x30..off + 0x38].copy_from_slice(&(10_000_000u64).to_le_bytes());
        rec[off + 0x40..off + 0x48].copy_from_slice(&(2_000_000u64).to_le_bytes()); // compressed/on-disk
        off += 0x48;
        rec[off..off + 4].copy_from_slice(&ATTR_END_MARKER.to_le_bytes());

        let parsed = parse_mft_record(77, &rec)
            .expect("ok")
            .expect("present");
        assert_eq!(parsed.size, 10_000_000);
        assert_eq!(parsed.allocated, 2_000_000);
    }
}
