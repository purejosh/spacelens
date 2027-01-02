import { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  Bug,
  CheckCircle2,
  Code2,
  Coffee,
  ExternalLink,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type { DeleteItemResult, ThemeMode } from '../types/disk';
import { openExternalUrl, type AppPlatform } from '../lib/backend';
import { formatBytes } from '../lib/categories';
import {
  APP_VERSION,
  BUY_ME_A_COFFEE_URL,
  GITHUB_ISSUES_URL,
  GITHUB_REPO_URL,
  type UpdateCheckResult,
} from '../lib/updateChecker';

function trashName(platform: AppPlatform): string {
  return platform === 'windows' ? 'Recycle Bin' : 'Trash';
}

interface DeleteConfirmDialogProps {
  itemCount: number;
  totalBytes: number;
  permanent: boolean;
  networkShare?: boolean;
  platform: AppPlatform;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Confirmation dialog for Recycle Bin / Trash or explicit permanent-delete fallback.
 * Cancel is always focused by default — Delete is never the default action.
 */
export function DeleteConfirmDialog({
  itemCount,
  totalBytes,
  permanent,
  networkShare = false,
  platform,
  onCancel,
  onConfirm,
}: DeleteConfirmDialogProps) {
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelBtnRef.current?.focus();
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const noun = itemCount === 1 ? 'item' : 'items';
  const target = trashName(platform);
  const sizeLabel = formatBytes(totalBytes);

  const description = networkShare
    ? `Network shares (SMB/NFS) do not have a ${target}. Deleting ${itemCount === 1 ? 'this item' : 'these items'} will permanently remove ${itemCount === 1 ? 'it' : 'them'} and clean up empty scaffold folders. This cannot be undone.`
    : permanent
      ? `${platform === 'windows' ? 'The Recycle Bin' : 'Trash'} is unavailable for these items. Permanently deleting cannot be undone.`
      : platform === 'windows'
        ? `Items will be moved to the ${target}, where they can be recovered or permanently deleted at your discretion.`
        : `Items will be moved to the ${target}, where they can be restored or permanently deleted whenever you choose.`;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="delete-modal-title">
      <div className="modal-card glass-panel">
        <div className="modal-header">
          <div className={`modal-icon ${permanent ? 'danger' : ''}`}>
            {permanent ? <AlertTriangle size={18} /> : <Trash2 size={18} />}
          </div>
          <div className="modal-title-group">
            <h2 id="delete-modal-title" className="modal-title">
              {permanent
                ? `Permanently delete ${itemCount} ${noun} (${sizeLabel})?`
                : `Delete ${itemCount} ${noun} (${sizeLabel})?`}
            </h2>
            <p className="modal-desc">{description}</p>
          </div>
        </div>
        <div className="modal-actions">
          <button
            ref={cancelBtnRef}
            id="delete-cancel-btn"
            className="modal-btn secondary"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            id="delete-confirm-btn"
            className="modal-btn danger"
            onClick={onConfirm}
          >
            {permanent ? 'Permanently Delete' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  );
}

interface DeleteErrorsDialogProps {
  succeededCount: number;
  reclaimedBytes: number;
  failures: DeleteItemResult[];
  onClose: () => void;
}

export function DeleteErrorsDialog({
  succeededCount,
  reclaimedBytes,
  failures,
  onClose,
}: DeleteErrorsDialogProps) {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="delete-err-title">
      <div className="modal-card modal-wide glass-panel">
        <div className="modal-header">
          <div className="modal-icon danger">
            <AlertTriangle size={18} />
          </div>
          <div className="modal-title-group">
            <h2 id="delete-err-title" className="modal-title">
              {succeededCount > 0
                ? `Deleted ${succeededCount} item${succeededCount === 1 ? '' : 's'} (${formatBytes(reclaimedBytes)} reclaimed)`
                : 'Could not delete selected items'}
            </h2>
            <p className="modal-desc">
              {failures.length} item{failures.length === 1 ? '' : 's'} failed and remained untouched:
            </p>
          </div>
        </div>
        <div className="modal-error-list mono">
          {failures.map((f) => (
            <div key={f.path} className="modal-error-item">
              <div className="modal-error-path" title={f.path}>{f.path}</div>
              <div className="modal-error-msg">{f.error ?? 'Unknown error'}</div>
            </div>
          ))}
        </div>
        <div className="modal-actions">
          <button className="modal-btn secondary" onClick={onClose} autoFocus>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

interface AboutDialogProps {
  theme: ThemeMode;
  platform: AppPlatform;
  updateState: UpdateCheckResult;
  onCheckUpdates: () => void;
  onClose: () => void;
}

export function AboutDialog({
  theme,
  platform,
  updateState,
  onCheckUpdates,
  onClose,
}: AboutDialogProps) {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const deleteLabel = platform === 'windows' ? 'Recycle Bin' : 'Trash';
  const isEdge = theme === 'edgerunner';

  function handleUpdateButtonClick() {
    if (updateState.status === 'available') {
      void openExternalUrl(updateState.releaseUrl);
      return;
    }
    if (updateState.status !== 'checking') {
      onCheckUpdates();
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="about-title" onClick={onClose}>
      <div className="modal-card glass-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header" style={{ alignItems: 'center' }}>
          <svg width="40" height="40" viewBox="0 0 26 26" fill="none" style={{ flexShrink: 0 }}>
            <rect
              width="26"
              height="26"
              rx={isEdge ? 4 : 8}
              fill={isEdge ? '#07080b' : theme === 'dark' ? '#1c2432' : '#161b26'}
              stroke={isEdge ? '#fcee0a' : undefined}
              strokeWidth={isEdge ? 1.2 : undefined}
            />
            <rect x="4" y="4" width="10.5" height="10.5" rx="3" fill={isEdge ? '#00f0ff' : '#5ca2ef'} />
            <rect x="16" y="4" width="6" height="6.5" rx="2.2" fill={isEdge ? '#ff2a5f' : '#e5836b'} />
            <rect x="16" y="12" width="6" height="10" rx="2.2" fill={isEdge ? '#00f59b' : '#48b8aa'} />
            <rect x="4" y="16" width="10.5" height="6" rx="2.2" fill={isEdge ? '#fcee0a' : '#e2a74c'} />
          </svg>
          <div className="modal-title-group" style={{ flex: 1 }}>
            <h2 id="about-title" className="modal-title">SpaceLens</h2>
            <p className="modal-desc mono">Version {APP_VERSION} · app.spacelens.diskanalyzer</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close about dialog">
            <X size={15} />
          </button>
        </div>

        <p className="modal-desc" style={{ marginTop: 2, lineHeight: 1.5 }}>
          A fast, calm, frosted-glass disk space analyzer built with Tauri v2, Rust, and
          React / TypeScript.
        </p>

        <ul className="about-features">
          <li>
            <strong>Fast scanning:</strong> Direct NTFS <span className="mono">$MFT</span> reader
            on Windows with parallel directory walker fallback, streaming progress, and clean
            cancellation.
          </li>
          <li>
            <strong>Safe cleanup:</strong> Native {deleteLabel} deletion with multi-select,
            per-item error reporting, and read-only protection for Windows system files.
          </li>
          <li>
            <strong>Archive &amp; Restore:</strong> Resumable, verified transfers to additional
            drives or network shares with bandwidth throttling and health checks.
          </li>
          <li>
            <strong>Live drive awareness:</strong> Detects connected drives, supports saved SMB/NFS
            shares, and keeps a read-only snapshot if an active drive disconnects.
          </li>
          <li>
            <strong>Look &amp; navigation:</strong> Curated themes including Material and Edgerunner
            (with startup Windows accent sync), frameless window controls, and mouse Back/Forward.
          </li>
        </ul>

        <div className="about-links" aria-label="Project links">
          <button
            type="button"
            className="about-link-btn coffee"
            onClick={() => void openExternalUrl(BUY_ME_A_COFFEE_URL)}
            title={BUY_ME_A_COFFEE_URL}
          >
            <Coffee size={13} />
            <span>Buy Me a Coffee</span>
            <ExternalLink size={11} opacity={0.6} />
          </button>
          <button
            type="button"
            className="about-link-btn"
            onClick={() => void openExternalUrl(GITHUB_REPO_URL)}
            title={GITHUB_REPO_URL}
          >
            <Code2 size={13} />
            <span>GitHub Repo</span>
            <ExternalLink size={11} opacity={0.6} />
          </button>
          <button
            type="button"
            className="about-link-btn"
            onClick={() => void openExternalUrl(GITHUB_ISSUES_URL)}
            title={GITHUB_ISSUES_URL}
          >
            <Bug size={13} />
            <span>Report an Issue</span>
            <ExternalLink size={11} opacity={0.6} />
          </button>
        </div>

        <div className="about-meta">
          <span>Copyright &copy; 2027 purejosh. All rights reserved.</span>
          <span>SpaceLens Proprietary Source-Available License</span>
        </div>

        <div className="about-footer-row">
          <button
            type="button"
            id="about-update-btn"
            className={`about-update-btn ${updateState.status}`}
            disabled={updateState.status === 'checking'}
            onClick={handleUpdateButtonClick}
            title={
              updateState.status === 'available'
                ? `Open release v${updateState.latestVersion}`
                : updateState.status === 'error'
                  ? updateState.error
                  : 'Check GitHub Releases for a newer version'
            }
          >
            {updateState.status === 'checking' ? (
              <>
                <Loader2 size={13} className="spin" />
                Checking…
              </>
            ) : updateState.status === 'available' ? (
              <>
                <ArrowUpCircle size={13.5} />
                Update available: v{updateState.latestVersion}
              </>
            ) : updateState.status === 'up-to-date' ? (
              <>
                <CheckCircle2 size={13} />
                Up to date (v{APP_VERSION})
              </>
            ) : updateState.status === 'error' ? (
              <>
                <RefreshCw size={12.5} />
                Check failed — Retry
              </>
            ) : (
              <>
                <RefreshCw size={12.5} />
                Check for updates
              </>
            )}
          </button>
          <button className="modal-btn secondary" onClick={onClose} autoFocus>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
