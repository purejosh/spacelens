import type { DeleteItemResult, DriveInfo, ScanProgress, ScanResult } from '../types/disk';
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
