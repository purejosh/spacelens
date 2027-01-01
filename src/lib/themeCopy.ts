import type { ThemeMode } from '../types/disk';

export interface ThemeCopy {
  themeLabel: string;
  explorerTab: string;
  archivedTab: string;
  archiveTitle: string;
  scan: string;
  scanning: string;
  searchPlaceholder: string;
  activeTransfers: string;
  archiveTo: string;
  restore: string;
  statusTransferring: string;
  statusInterrupted: string;
  statusHealthy: string;
  statusOffline: string;
  statusMissing: string;
  pause: string;
  resume: string;
  pausing: string;
  cancelling: string;
  cancel: string;
  newDriveTitle: string;
  disconnectBanner: string;
  deleteTitle: (count: number, size: string) => string;
  deleteConfirmBtn: (permanent: boolean) => string;
  noSearchResults: string;
  targetsBtn: string;
  targetsTitle: string;
  settingsTitle: string;
  settingsSubtitle: string;
  deckStamp: string | null;
}

const STANDARD_COPY: ThemeCopy = {
  themeLabel: 'Edgerunner',
  explorerTab: 'Explorer',
  archivedTab: 'Archived',
  archiveTitle: 'Archive',
  scan: 'Scan',
  scanning: 'Scanning…',
  searchPlaceholder: 'Search, *.iso, >1gb…',
  activeTransfers: 'Active Transfers',
  archiveTo: 'Archive to',
  restore: 'Restore',
  statusTransferring: 'Transferring',
  statusInterrupted: 'Interrupted',
  statusHealthy: 'Healthy',
  statusOffline: 'Offline Root',
  statusMissing: 'Missing',
  pause: 'Pause',
  resume: 'Resume',
  pausing: 'Pausing…',
  cancelling: 'Cancelling…',
  cancel: 'Cancel',
  newDriveTitle: 'New drive detected',
  disconnectBanner: 'Drive disconnected — viewing read-only snapshot.',
  deleteTitle: (count, size) => `Delete ${count} ${count === 1 ? 'item' : 'items'} (${size})?`,
  deleteConfirmBtn: (permanent) => (permanent ? 'Delete Permanently' : 'Delete'),
  noSearchResults: 'No files match the current query or filter.',
  targetsBtn: 'Targets',
  targetsTitle: 'Archive Targets',
  settingsTitle: 'Settings',
  settingsSubtitle: 'Appearance and workspace layout preferences.',
  deckStamp: null,
};

const EDGERUNNER_COPY: ThemeCopy = {
  themeLabel: 'Edgerunner',
  explorerTab: 'Deck',
  archivedTab: 'Cold Stash',
  archiveTitle: 'Cold Stash',
  scan: 'Ping',
  scanning: 'Sweeping…',
  searchPlaceholder: 'Scan payloads (*.iso, >1gb, ext:pak)…',
  activeTransfers: 'Active Uplinks',
  archiveTo: 'Stash to',
  restore: 'Pull Back',
  statusTransferring: 'Streaming [TX]',
  statusInterrupted: 'Link Severed',
  statusHealthy: 'Verified',
  statusOffline: 'Link Severed',
  statusMissing: 'Missing',
  pause: 'Hold',
  resume: 'Re-link',
  pausing: 'Holding…',
  cancelling: 'Severing…',
  cancel: 'Abort',
  newDriveTitle: 'New shard slotted',
  disconnectBanner: 'Link severed // viewing cached image [OFFLINE]',
  deleteTitle: (count, size) =>
    count === 1 ? `Wipe payload (${size})?` : `Zero ${count} payloads (${size})?`,
  deleteConfirmBtn: (permanent) => (permanent ? 'Wipe Permanently' : 'Zero'),
  noSearchResults: '0x00 RETURN // NO PAYLOADS',
  targetsBtn: 'Cache Nodes',
  targetsTitle: 'Cache Nodes // Stashes',
  settingsTitle: 'Deck Config // REV 2.77',
  settingsSubtitle: 'KIROSHI OPTICS // MK.3 — HUD & display calibration.',
  deckStamp: 'DECK-OS // 2077.4',
};

export function getThemeCopy(theme: ThemeMode): ThemeCopy {
  return theme === 'cyberpunk' ? EDGERUNNER_COPY : STANDARD_COPY;
}
