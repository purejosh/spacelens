export type FileCategory =
  | 'video'
  | 'image'
  | 'code'
  | 'app'
  | 'audio'
  | 'archive'
  | 'document'
  | 'system'
  | 'other';

export type ScanMode = 'mft' | 'fallback' | 'demo';

export type ThemeMode = 'light' | 'dark';

export type LayoutMode = 'split' | 'map' | 'tree';

export type SortKey = 'name' | 'size' | 'percent' | 'files' | 'folders' | 'modified';

export type SortDir = 'asc' | 'desc';

export interface DriveInfo {
  id: string;
  path: string;
  label: string;
  fsType: string;
  totalBytes: number;
  usedBytes: number;
  freeBytes: number;
  supportsMft: boolean;
  isRemovable: boolean;
  driveKind: string;
}

export interface DiskNode {
  id: number;
  name: string;
  isDir: boolean;
  size: number;
  allocated: number;
  files: number;
  folders: number;
  modified: number;
  ext?: string;
  category: FileCategory;
  children?: DiskNode[];
}

export interface ExtensionStat {
  ext: string;
  category: FileCategory;
  size: number;
  allocated: number;
  count: number;
  percent: number;
}

export interface FlatFileEntry {
  id: number;
  name: string;
  path: string;
  size: number;
  allocated: number;
  modified: number;
  ext: string;
  category: FileCategory;
  isDir: boolean;
}

export interface ScanResult {
  drive: DriveInfo;
  mode: ScanMode;
  elapsedMs: number;
  totalFiles: number;
  totalFolders: number;
  root: DiskNode;
  extensions: ExtensionStat[];
  topFiles: FlatFileEntry[];
  warning?: string | null;
}

export interface ScanProgress {
  phase: string;
  recordsScanned: number;
  totalRecordsEstimate?: number | null;
  elapsedMs: number;
  percent: number;
}

export interface ActiveFilter {
  category?: FileCategory;
  ext?: string;
}

export interface TreemapRect {
  node: DiskNode;
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
  isGroup: boolean;
  headerHeight: number;
  parentId: number;
  parentSize: number;
}

export interface DeleteItemResult {
  path: string;
  ok: boolean;
  error?: string | null;
  trashUnavailable: boolean;
  usedPermanent: boolean;
}

