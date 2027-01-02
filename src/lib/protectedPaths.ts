export type ProtectedKind =
  | 'recycle_bin'
  | 'system_volume_info'
  | 'pagefile'
  | 'hiberfil'
  | 'swapfile'
  | 'ntfs_meta';

export interface ProtectedInfo {
  kind: ProtectedKind;
  title: string;
  shortNote: string;
  advice: string;
}

const NTFS_INTERNAL_NAMES = new Set([
  '$mft',
  '$mftmirr',
  '$logfile',
  '$volume',
  '$attrdef',
  '$bitmap',
  '$boot',
  '$badclus',
  '$secure',
  '$upcase',
  '$extend',
  '$rmmetadata',
  '$deleted',
  '$usnjrnl',
  '$objid',
  '$quota',
  '$reparse',
  '$txf',
  '$txflog',
  '$tops',
  '$corrupt',
  '$verify',
]);

/**
 * Friendly display name for special Windows folders without altering real filesystem paths.
 */
export function formatNodeDisplayName(name: string): string {
  if (name.toLowerCase() === '$recycle.bin') return 'Recycle Bin';
  return name;
}

export function getProtectedInfo(path: string): ProtectedInfo | null {
  for (const raw of path.split(/[\\/]/)) {
    const seg = raw.trim().toLowerCase();
    if (!seg) continue;
    if (seg === '$recycle.bin') {
      return {
        kind: 'recycle_bin',
        title: 'Recycle Bin',
        shortNote: 'Managed by Windows (read-only)',
        advice:
          'SpaceLens shows Recycle Bin usage for visibility only. Open Recycle Bin in Windows (or Settings → System → Storage → Temporary files) to restore or empty items.',
      };
    }
    if (seg === 'system volume information') {
      return {
        kind: 'system_volume_info',
        title: 'System Volume Information',
        shortNote: 'Windows restore points & shadow copies (read-only)',
        advice:
          'Do not delete this folder directly. To shrink it, open Control Panel → System → System Protection → Configure → adjust Max Usage or delete old restore points.',
      };
    }
    if (seg === 'pagefile.sys') {
      return {
        kind: 'pagefile',
        title: 'pagefile.sys',
        shortNote: 'Windows virtual memory paging file (read-only)',
        advice:
          'Do not delete this file directly. To resize or move it, open Settings → System → About → Advanced system settings → Performance Settings → Advanced → Virtual memory → Change.',
      };
    }
    if (seg === 'hiberfil.sys') {
      return {
        kind: 'hiberfil',
        title: 'hiberfil.sys',
        shortNote: 'Windows hibernation & Fast Startup image (read-only)',
        advice:
          'Do not delete this file directly. Open an elevated terminal and run `powercfg /h off` to remove it, or `powercfg /h /size 50` to reduce its size.',
      };
    }
    if (seg === 'swapfile.sys') {
      return {
        kind: 'swapfile',
        title: 'swapfile.sys',
        shortNote: 'Windows modern app swap file (read-only)',
        advice:
          'Managed automatically by Windows for UWP/modern app memory. Do not delete it directly — it resizes automatically based on memory usage.',
      };
    }
    if (NTFS_INTERNAL_NAMES.has(seg)) {
      return {
        kind: 'ntfs_meta',
        title: 'NTFS System Metadata',
        shortNote: 'Protected filesystem metadata',
        advice: 'Internal NTFS metadata cannot be deleted or archived.',
      };
    }
  }
  return null;
}
