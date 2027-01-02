import pkg from '../../package.json';

export const APP_VERSION: string = pkg.version;
export const GITHUB_REPO_URL = 'https://github.com/purejosh/spacelens';
export const GITHUB_ISSUES_URL = 'https://github.com/purejosh/spacelens/issues';
export const GITHUB_RELEASES_API =
  'https://api.github.com/repos/purejosh/spacelens/releases/latest';
export const BUY_ME_A_COFFEE_URL = 'https://buymeacoffee.com/purejosh';

export type UpdateStatus = 'idle' | 'checking' | 'up-to-date' | 'available' | 'error';

export interface UpdateCheckResult {
  status: UpdateStatus;
  latestVersion: string | null;
  releaseUrl: string;
  error?: string;
}

function parseSemver(v: string): [number, number, number] | null {
  const cleaned = v.trim().replace(/^v/i, '').split('-')[0];
  const parts = cleaned.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length < 2 || parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

export function isNewerVersion(latest: string, current: string): boolean {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

export async function checkForUpdates(): Promise<UpdateCheckResult> {
  try {
    const resp = await fetch(GITHUB_RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!resp.ok) {
      return {
        status: 'error',
        latestVersion: null,
        releaseUrl: `${GITHUB_REPO_URL}/releases/latest`,
        error: `GitHub returned HTTP ${resp.status}`,
      };
    }
    const data = (await resp.json()) as { tag_name?: string; html_url?: string };
    const rawTag = data.tag_name ?? '';
    const latestVersion = rawTag.replace(/^v/i, '').trim() || null;
    const releaseUrl = data.html_url || `${GITHUB_REPO_URL}/releases/latest`;
    if (!latestVersion) {
      return {
        status: 'error',
        latestVersion: null,
        releaseUrl,
        error: 'Could not read latest release version',
      };
    }
    return {
      status: isNewerVersion(latestVersion, APP_VERSION) ? 'available' : 'up-to-date',
      latestVersion,
      releaseUrl,
    };
  } catch (err) {
    return {
      status: 'error',
      latestVersion: null,
      releaseUrl: `${GITHUB_REPO_URL}/releases/latest`,
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}
