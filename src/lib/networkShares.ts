import type { DriveInfo } from '../types/disk';

const STORAGE_KEY = 'spacelens-network-shares';

export interface SavedNetworkShare {
  id: string;
  label: string;
  path: string;
  addedAt: number;
}

export function normalizeSharePath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // Preserve UNC prefix (`\\server\share`) while collapsing trailing slashes.
  if (trimmed.startsWith('\\\\') || trimmed.startsWith('//')) {
    const unified = trimmed.replace(/\//g, '\\').replace(/\\+$/, '');
    return unified;
  }
  return trimmed.replace(/[/\\]+$/, '') || trimmed;
}

export function loadSavedNetworkShares(): SavedNetworkShare[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is SavedNetworkShare =>
        s &&
        typeof s.id === 'string' &&
        typeof s.label === 'string' &&
        typeof s.path === 'string' &&
        s.path.length > 0,
    );
  } catch {
    return [];
  }
}

export function saveNetworkShares(shares: SavedNetworkShare[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(shares));
  } catch {
    // ignore storage errors
  }
}

export function isCustomNetworkShareId(id: string): boolean {
  return id.startsWith('net:');
}

export function shareToDriveInfo(share: SavedNetworkShare): DriveInfo {
  return {
    id: share.id,
    path: share.path,
    label: share.label,
    fsType: 'SMB/NFS',
    totalBytes: 0,
    usedBytes: 0,
    freeBytes: 0,
    supportsMft: false,
    isRemovable: false,
    driveKind: 'Network',
  };
}
