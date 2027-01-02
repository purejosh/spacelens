export type FileCategory =
  | 'video'
  | 'image'
  | 'code'
  | 'app'
  | 'audio'
  | 'archive'
  | 'model'
  | 'document'
  | 'system'
  | 'other';

export type ScanMode = 'mft' | 'fallback' | 'demo';

export type ThemeMode =
  | 'light'
  | 'material-light'
  | 'solarized-light'
  | 'dark'
  | 'material-darker'
  | 'material-ocean'
  | 'material-palenight'
  | 'material-forest'
  | 'darcula'
  | 'dracula'
  | 'nord'
  | 'catppuccin'
  | 'onedark'
  | 'edgerunner';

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
  volumeSerial?: string;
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
  isAggregate?: boolean;
  aggregateCount?: number;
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

export type ArchiveStatus = 'healthy' | 'offline_root' | 'missing' | 'in_progress' | 'interrupted';

export interface ArchiveTarget {
  id: string;
  label: string;
  rootPath: string;
  createdAt: number;
  online: boolean;
}

export interface ArchivedItem {
  id: string;
  sourcePath: string;
  targetRootId: string;
  targetLabel: string;
  targetRootPath: string;
  targetRelativePath: string;
  targetFullPath: string;
  itemType: 'file' | 'folder';
  sizeBytes: number;
  fileCount: number;
  archivedAt: number;
  status: ArchiveStatus;
  bytesCopied?: number | null;
}

export interface PausedRestore {
  item: ArchivedItem;
  conflictMode: RestoreConflictMode;
  customDestDir?: string;
  bytesCopied: number;
  totalBytes: number;
  filesCopied: number;
  totalFiles: number;
}

export interface ArchiveProgress {
  itemId?: string;
  op: 'archive' | 'restore';
  itemPath: string;
  bytesCopied: number;
  totalBytes: number;
  filesCopied: number;
  totalFiles: number;
  bytesPerSec?: number;
  resumedFromBytes?: number;
  stopping?: 'pausing' | 'cancelling';
  stoppingAt?: number;
  phase?: 'verifying' | 'copying';
}

export type RestoreConflictMode =
  | 'fail_if_exists'
  | 'overwrite'
  | 'merge'
  | 'restore_elsewhere';

export type RestoreResponse =
  | {
      outcome: 'restored';
      itemId: string;
      restoredPath: string;
      sizeBytes: number;
    }
  | {
      outcome: 'conflict';
      existingPath: string;
      isDir: boolean;
    };
export interface QueuedTransfer {
  id: string;
  kind: 'archive' | 'resume' | 'restore';
  itemPath: string;
  totalBytes: number;
  totalFiles: number;
  targetLabel?: string;
  targetId?: string;
  itemId?: string;
  item?: ArchivedItem;
  conflictMode?: RestoreConflictMode;
  customDestDir?: string;
  initialBytes?: number;
  isDir?: boolean;
  enqueuedAt: number;
}

