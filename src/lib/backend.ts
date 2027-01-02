import type {
  ArchiveProgress,
  ArchiveTarget,
  ArchivedItem,
  DeleteItemResult,
  DriveInfo,
  RestoreConflictMode,
  RestoreResponse,
  ScanProgress,
  ScanResult,
} from '../types/disk';
import { getDemoDrives, getDemoScan } from '../data/mockDrives';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

export async function fetchDrives(): Promise<DriveInfo[]> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<DriveInfo[]>('list_drives');
  }
  return getDemoDrives();
}

export async function listenDrivesChanged(onChange: () => void): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  return listen('drives-changed', () => onChange());
}

export type AppPlatform = 'windows' | 'linux' | 'macos';

export function detectFallbackPlatform(): AppPlatform {
  if (typeof navigator === 'undefined') return 'linux';
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('win')) return 'windows';
  if (ua.includes('mac')) return 'macos';
  return 'linux';
}

export async function fetchPlatform(): Promise<AppPlatform> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<AppPlatform>('get_platform');
    } catch {
      return detectFallbackPlatform();
    }
  }
  return detectFallbackPlatform();
}

export async function fetchAdminStatus(): Promise<boolean> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<boolean>('get_admin_status');
  }
  return true;
}

/**
 * Startup-only, non-blocking read of the Windows accent color.
 * Returns null on non-Windows platforms or when unavailable.
 */
export async function fetchSystemAccentColor(): Promise<string | null> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<string | null>('get_system_accent_color');
    } catch {
      return null;
    }
  }
  return null;
}

export async function cancelActiveScan(): Promise<void> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('cancel_scan');
    } catch {
      // ignore if no active scan
    }
  }
}

export async function runDriveScan(
  drive: DriveInfo,
  options: {
    onProgress?: (progress: ScanProgress) => void;
    onPartial?: (partial: ScanResult) => void;
    signal?: AbortSignal;
  } = {},
): Promise<ScanResult> {
  const { onProgress, onPartial, signal } = options;

  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const { listen } = await import('@tauri-apps/api/event');
    const unlisteners: Array<() => void> = [];

    if (onProgress) {
      unlisteners.push(
        await listen<ScanProgress>('scan-progress', (ev) => {
          if (!signal?.aborted) onProgress(ev.payload);
        }),
      );
    }
    if (onPartial) {
      unlisteners.push(
        await listen<ScanResult>('scan-partial', (ev) => {
          if (!signal?.aborted) onPartial(ev.payload);
        }),
      );
    }

    const onAbort = () => {
      void invoke('cancel_scan').catch(() => {});
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      return await invoke<ScanResult>('scan_drive', { drive });
    } finally {
      signal?.removeEventListener('abort', onAbort);
      for (const un of unlisteners) un();
    }
  }

  // Browser preview mode: stream partial top-level folders incrementally so the UI
  // demonstrates non-blocking launch, live streaming, and clean cancellation.
  const full = getDemoScan(drive.id);
  const allChildren = full.root.children ?? [];
  const totalEst = full.totalFiles + full.totalFolders;
  const steps = Math.max(3, Math.min(6, allChildren.length));

  for (let i = 1; i <= steps; i++) {
    if (signal?.aborted) {
      throw new Error('Scan cancelled');
    }
    const count = Math.ceil((allChildren.length * i) / steps);
    const slice = allChildren.slice(0, count);
    const partialSize = slice.reduce((acc, c) => acc + c.size, 0);
    const partialFiles = slice.reduce((acc, c) => acc + c.files, 0);
    const partialFolders = slice.reduce((acc, c) => acc + (c.isDir ? c.folders + 1 : 0), 0);

    onProgress?.({
      phase: 'Reading NTFS $MFT',
      recordsScanned: Math.round((totalEst * i) / steps),
      totalRecordsEstimate: totalEst,
      elapsedMs: Math.round((full.elapsedMs * i) / steps),
      percent: Math.round((i / steps) * 95),
    });

    if (onPartial && i < steps) {
      onPartial({
        ...full,
        mode: 'demo',
        elapsedMs: Math.round((full.elapsedMs * i) / steps),
        totalFiles: partialFiles,
        totalFolders: partialFolders,
        root: {
          ...full.root,
          size: partialSize,
          files: partialFiles,
          folders: partialFolders,
          children: slice,
        },
      });
    }

    await new Promise((r) => setTimeout(r, 110));
  }

  if (signal?.aborted) {
    throw new Error('Scan cancelled');
  }

  return {
    ...full,
    mode: 'demo',
  };
}

export async function trashItems(paths: string[]): Promise<DeleteItemResult[]> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<DeleteItemResult[]>('trash_items', { paths });
  }
  await new Promise((r) => setTimeout(r, 160));
  return paths.map((path) => ({
    path,
    ok: true,
    error: null,
    trashUnavailable: false,
    usedPermanent: false,
  }));
}

export async function permanentlyDeleteItems(paths: string[]): Promise<DeleteItemResult[]> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<DeleteItemResult[]>('permanently_delete_items', { paths });
  }
  await new Promise((r) => setTimeout(r, 120));
  return paths.map((path) => ({
    path,
    ok: true,
    error: null,
    trashUnavailable: false,
    usedPermanent: true,
  }));
}

export async function revealInFileManager(path: string): Promise<boolean> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('reveal_in_explorer', { path });
    return true;
  }
  return false;
}

// =====================================
// Archive & Restore IPC
// =====================================

const PREVIEW_TARGETS: ArchiveTarget[] = [];
const PREVIEW_ARCHIVED: ArchivedItem[] = [];

export async function listArchiveTargets(): Promise<ArchiveTarget[]> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<ArchiveTarget[]>('list_archive_targets');
  }
  return [...PREVIEW_TARGETS];
}

export async function addArchiveTarget(label: string, rootPath: string): Promise<ArchiveTarget> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<ArchiveTarget>('add_archive_target', { label, rootPath });
  }
  const target: ArchiveTarget = {
    id: `tgt_${Date.now()}`,
    label,
    rootPath,
    createdAt: Date.now(),
    online: true,
  };
  PREVIEW_TARGETS.push(target);
  return target;
}

export async function updateArchiveTarget(
  id: string,
  label: string,
  rootPath: string,
): Promise<ArchiveTarget> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<ArchiveTarget>('update_archive_target', { id, label, rootPath });
  }
  const existing = PREVIEW_TARGETS.find((t) => t.id === id);
  if (!existing) throw new Error('Archive target not found');
  existing.label = label;
  existing.rootPath = rootPath;
  return { ...existing };
}

export async function removeArchiveTarget(id: string): Promise<void> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('remove_archive_target', { id });
    return;
  }
  const idx = PREVIEW_TARGETS.findIndex((t) => t.id === id);
  if (idx >= 0) PREVIEW_TARGETS.splice(idx, 1);
}

export async function listArchivedItems(): Promise<ArchivedItem[]> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<ArchivedItem[]>('list_archived_items');
  }
  return [...PREVIEW_ARCHIVED];
}

export async function refreshArchiveHealth(): Promise<ArchivedItem[]> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<ArchivedItem[]>('refresh_archive_health');
  }
  return [...PREVIEW_ARCHIVED];
}

export async function archiveItem(
  sourcePath: string,
  targetRootId: string,
  onProgress?: (p: ArchiveProgress) => void,
  previewMeta?: { isDir: boolean; sizeBytes: number; fileCount: number },
): Promise<ArchivedItem> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const { listen } = await import('@tauri-apps/api/event');
    const unlisten = onProgress
      ? await listen<ArchiveProgress>('archive-progress', (ev) => {
          if (ev.payload.op === 'archive' && ev.payload.itemPath === sourcePath) {
            onProgress(ev.payload);
          }
        })
      : undefined;
    try {
      return await invoke<ArchivedItem>('archive_item', { sourcePath, targetRootId });
    } finally {
      unlisten?.();
    }
  }

  const tgt = PREVIEW_TARGETS.find((t) => t.id === targetRootId);
  if (!tgt) throw new Error('Archive target not found');
  const rel = sourcePath.replace(/^[A-Za-z]:\\/, (m) => `${m[0]}/`).replace(/\\/g, '/').replace(/^\/+/, '');
  const item: ArchivedItem = {
    id: `arc_${Date.now()}`,
    sourcePath,
    targetRootId: tgt.id,
    targetLabel: tgt.label,
    targetRootPath: tgt.rootPath,
    targetRelativePath: rel,
    targetFullPath: `${tgt.rootPath.replace(/[\\/]+$/, '')}/${rel}`,
    itemType: previewMeta?.isDir ? 'folder' : 'file',
    sizeBytes: previewMeta?.sizeBytes ?? 0,
    fileCount: previewMeta?.fileCount ?? 1,
    archivedAt: Date.now(),
    status: 'healthy',
  };
  PREVIEW_ARCHIVED.unshift(item);
  return item;
}

export async function restoreItem(
  itemId: string,
  conflictMode: RestoreConflictMode,
  customDestDir?: string,
  onProgress?: (p: ArchiveProgress) => void,
): Promise<RestoreResponse> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const { listen } = await import('@tauri-apps/api/event');
    const unlisten = onProgress
      ? await listen<ArchiveProgress>('archive-progress', (ev) => {
          if (
            ev.payload.op === 'restore' &&
            (!ev.payload.itemId || ev.payload.itemId === itemId)
          ) {
            onProgress(ev.payload);
          }
        })
      : undefined;
    try {
      return await invoke<RestoreResponse>('restore_item', {
        itemId,
        conflictMode,
        customDestDir: customDestDir ?? null,
      });
    } finally {
      unlisten?.();
    }
  }

  const idx = PREVIEW_ARCHIVED.findIndex((i) => i.id === itemId);
  if (idx < 0) throw new Error('Archived item not found');
  const [removed] = PREVIEW_ARCHIVED.splice(idx, 1);
  return {
    outcome: 'restored',
    itemId: removed.id,
    restoredPath: customDestDir ? `${customDestDir}/${removed.sourcePath.split(/[\\/]/).pop()}` : removed.sourcePath,
    sizeBytes: removed.sizeBytes,
  };
}

export async function cancelArchiveTransfer(key: string): Promise<boolean> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<boolean>('cancel_archive_transfer', { key });
    } catch {
      return false;
    }
  }
  return false;
}

export async function pauseArchiveTransfer(key: string): Promise<boolean> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<boolean>('pause_archive_transfer', { key });
    } catch {
      return false;
    }
  }
  return false;
}

export async function discardRestorePartial(
  itemId: string,
  customDestDir?: string,
): Promise<void> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke<void>('discard_restore_partial', {
      itemId,
      customDestDir: customDestDir ?? null,
    });
  }
}

export async function resumeArchiveItem(
  itemId: string,
  onProgress?: (p: ArchiveProgress) => void,
): Promise<ArchivedItem> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const { listen } = await import('@tauri-apps/api/event');
    const unlisten = onProgress
      ? await listen<ArchiveProgress>('archive-progress', (ev) => {
          if (ev.payload.op === 'archive' && ev.payload.itemId === itemId) {
            onProgress(ev.payload);
          }
        })
      : undefined;
    try {
      return await invoke<ArchivedItem>('resume_archive_item', { itemId });
    } finally {
      unlisten?.();
    }
  }
  const found = PREVIEW_ARCHIVED.find((i) => i.id === itemId);
  if (!found) throw new Error('Archived item not found');
  found.status = 'healthy';
  found.bytesCopied = null;
  return { ...found };
}

export async function discardInterruptedArchive(itemId: string): Promise<void> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('discard_interrupted_archive', { itemId });
    return;
  }
  const idx = PREVIEW_ARCHIVED.findIndex((i) => i.id === itemId);
  if (idx >= 0) PREVIEW_ARCHIVED.splice(idx, 1);
}

export async function breakArchiveAssociation(itemId: string): Promise<void> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('break_archive_association', { itemId });
    return;
  }
  const idx = PREVIEW_ARCHIVED.findIndex((i) => i.id === itemId);
  if (idx >= 0) PREVIEW_ARCHIVED.splice(idx, 1);
}

export async function finalizeDeletedArchive(itemId: string): Promise<void> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('finalize_deleted_archive', { itemId });
    return;
  }
  const idx = PREVIEW_ARCHIVED.findIndex((i) => i.id === itemId);
  if (idx >= 0) PREVIEW_ARCHIVED.splice(idx, 1);
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!url.startsWith('https://') && !url.startsWith('http://')) return;
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('open_external_url', { url });
      return;
    } catch {
      // fall through to window.open
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function setUiZoom(percent: number): Promise<number> {
  const clamped = Math.max(60, Math.min(200, Math.round(percent / 10) * 10));
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const applied = await invoke<number>('set_ui_zoom', { factor: clamped / 100 });
    return Math.round(applied * 100);
  }
  return clamped;
}

export async function getOsScale(): Promise<number> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<number>('get_os_scale');
    } catch {
      return 1;
    }
  }
  return typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
}

export async function setBandwidthLimit(mbPerSec: number): Promise<number> {
  const clamped = Math.max(0, Math.min(1000, Math.round(mbPerSec)));
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<number>('set_bandwidth_limit', { mbPerSec: clamped });
    } catch {
      return clamped;
    }
  }
  return clamped;
}
