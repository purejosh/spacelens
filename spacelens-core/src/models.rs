use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FileCategory {
    Video,
    Image,
    Code,
    App,
    Audio,
    Archive,
    Model,
    Document,
    System,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ScanMode {
    Mft,
    Fallback,
    Demo,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveInfo {
    pub id: String,
    pub path: String,
    pub label: String,
    pub fs_type: String,
    pub total_bytes: u64,
    pub used_bytes: u64,
    pub free_bytes: u64,
    pub supports_mft: bool,
    pub is_removable: bool,
    pub drive_kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub volume_serial: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskNode {
    pub id: u32,
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
    pub allocated: u64,
    pub files: u64,
    pub folders: u64,
    pub modified: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ext: Option<String>,
    pub category: FileCategory,
    #[serde(skip_serializing_if = "Vec::is_empty", default)]
    pub children: Vec<DiskNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionStat {
    pub ext: String,
    pub category: FileCategory,
    pub size: u64,
    pub allocated: u64,
    pub count: u64,
    pub percent: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlatFileEntry {
    pub id: u32,
    pub name: String,
    pub path: String,
    pub size: u64,
    pub allocated: u64,
    pub modified: u64,
    pub ext: String,
    pub category: FileCategory,
    pub is_dir: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub drive: DriveInfo,
    pub mode: ScanMode,
    pub elapsed_ms: u64,
    pub total_files: u64,
    pub total_folders: u64,
    pub root: DiskNode,
    pub extensions: Vec<ExtensionStat>,
    pub top_files: Vec<FlatFileEntry>,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgress {
    pub phase: String,
    pub records_scanned: u64,
    pub total_records_estimate: Option<u64>,
    pub elapsed_ms: u64,
    pub percent: f32,
}

/// Compact internal flat record produced by both the NTFS MFT reader
/// and the parallel filesystem walker before tree reconstruction.
#[derive(Debug, Clone)]
pub struct RawEntry {
    pub record_id: u64,
    pub parent_id: u64,
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
    pub allocated: u64,
    pub modified: u64,
}
