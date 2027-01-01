import { useEffect, useRef } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import type { DeleteItemResult, ThemeMode } from '../types/disk';
import type { AppPlatform } from '../lib/backend';
import { formatBytes } from '../lib/categories';

function trashName(platform: AppPlatform): string {
  return platform === 'windows' ? 'Recycle Bin' : 'Trash';
}

interface DeleteConfirmDialogProps {
  itemCount: number;
  totalBytes: number;
  permanent: boolean;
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

  const description = permanent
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
                ? `Permanently delete ${itemCount} ${noun} (${formatBytes(totalBytes)})?`
                : `Delete ${itemCount} ${noun} (${formatBytes(totalBytes)})?`}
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
  onClose: () => void;
}

export function AboutDialog({ theme, platform, onClose }: AboutDialogProps) {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const deleteLabel = platform === 'windows' ? 'Recycle Bin' : 'Trash';

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="about-title" onClick={onClose}>
      <div className="modal-card glass-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header" style={{ alignItems: 'center' }}>
          <svg width="40" height="40" viewBox="0 0 26 26" fill="none" style={{ flexShrink: 0 }}>
            <rect width="26" height="26" rx="8" fill={theme === 'dark' ? '#1c2432' : '#161b26'} />
            <rect x="4" y="4" width="10.5" height="10.5" rx="3" fill="#5ca2ef" />
            <rect x="16" y="4" width="6" height="6.5" rx="2.2" fill="#e5836b" />
            <rect x="16" y="12" width="6" height="10" rx="2.2" fill="#48b8aa" />
            <rect x="4" y="16" width="10.5" height="6" rx="2.2" fill="#e2a74c" />
          </svg>
          <div className="modal-title-group" style={{ flex: 1 }}>
            <h2 id="about-title" className="modal-title">SpaceLens</h2>
            <p className="modal-desc mono">Version 0.3.0 · app.spacelens.diskanalyzer</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close about dialog">
            <X size={15} />
          </button>
        </div>
        <p className="modal-desc" style={{ marginTop: 2, lineHeight: 1.5 }}>
          A fast, calm, frosted-glass disk space analyzer powered by direct NTFS{' '}
          <span className="mono">$MFT</span> scanning on Windows and a parallel directory walker
          fallback. Uses native {deleteLabel} deletion, verified archive offloading, and
          non-blocking streaming scans.
        </p>
        <div className="modal-actions">
          <button className="modal-btn secondary" onClick={onClose} autoFocus>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
