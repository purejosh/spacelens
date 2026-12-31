import type { DriveInfo, ScanProgress, ScanResult } from '../types/disk';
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

export async function runDriveScan(
  drive: DriveInfo,
  onProgress?: (progress: ScanProgress) => void,
  simulateAnimation = false,
): Promise<ScanResult> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const { listen } = await import('@tauri-apps/api/event');
    let unlisten: (() => void) | undefined;
    if (onProgress) {
      unlisten = await listen<ScanProgress>('scan-progress', (ev) => {
        onProgress(ev.payload);
      });
    }
    try {
      return await invoke<ScanResult>('scan_drive', { drive });
    } finally {
      unlisten?.();
    }
  }

  const result = getDemoScan(drive.id);

  if (simulateAnimation && onProgress) {
    const steps = 6;
    const totalEst = result.totalFiles + result.totalFolders;
    for (let i = 1; i <= steps; i++) {
      const pct = Math.min(100, Math.round((i / steps) * 100));
      onProgress({
        phase: 'Reading NTFS $MFT',
        recordsScanned: Math.round((totalEst * i) / steps),
        totalRecordsEstimate: totalEst,
        elapsedMs: Math.round((result.elapsedMs * i) / steps),
        percent: pct,
      });
      await new Promise((r) => setTimeout(r, 75));
    }
  }

  return {
    ...result,
    mode: 'demo',
  };
}

export async function revealInFileManager(path: string): Promise<boolean> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('reveal_in_explorer', { path });
    return true;
  }
  return false;
}
