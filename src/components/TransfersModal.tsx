import { useEffect } from 'react';
import { Archive, ArrowLeftRight, Pause, RotateCcw, X } from 'lucide-react';
import type { ArchiveProgress, ArchivedItem } from '../types/disk';
import { formatBytes, formatCount, formatSpeed } from '../lib/categories';

interface TransfersModalProps {
  activeTransfers: Record<string, ArchiveProgress>;
  archivedItems: ArchivedItem[];
  onPauseOne: (progress: ArchiveProgress) => void;
  onCancelOne: (progress: ArchiveProgress) => void;
  onCancelAll: () => void;
  onClose: () => void;
}

function getBasename(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() ?? p;
}

export function TransfersModal({
  activeTransfers,
  archivedItems,
  onPauseOne,
  onCancelOne,
  onCancelAll,
  onClose,
}: TransfersModalProps) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const entries = Object.entries(activeTransfers);

  function findTargetLabel(p: ArchiveProgress): string | null {
    const match = archivedItems.find(
      (i) => (p.itemId && i.id === p.itemId) || i.sourcePath === p.itemPath,
    );
    return match?.targetLabel ?? null;
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="transfers-modal-title"
      onClick={onClose}
    >
      <div className="modal-card modal-wide glass-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header" style={{ alignItems: 'center' }}>
          <div className="modal-icon">
            <ArrowLeftRight size={17} />
          </div>
          <div className="modal-title-group" style={{ flex: 1 }}>
            <h2 id="transfers-modal-title" className="modal-title">
              Active Transfers
            </h2>
            <p className="modal-desc">
              {entries.length === 0
                ? 'No transfers are currently running.'
                : `${entries.length} active transfer${entries.length === 1 ? '' : 's'} in progress.`}
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close transfers dialog">
            <X size={15} />
          </button>
        </div>

        <div className="transfers-list">
          {entries.length === 0 ? (
            <div className="target-empty">All active transfers have finished.</div>
          ) : (
            entries.map(([key, p]) => {
              const pct =
                p.totalBytes > 0
                  ? Math.min(100, Math.round((p.bytesCopied / p.totalBytes) * 100))
                  : 0;
              const targetLabel = findTargetLabel(p);
              const name = getBasename(p.itemPath);
              return (
                <div key={key} className="transfer-card">
                  <div className="transfer-card-top">
                    <div className="transfer-card-title" title={p.itemPath}>
                      {p.op === 'archive' ? (
                        <Archive size={13.5} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                      ) : (
                        <RotateCcw size={13.5} style={{ color: 'var(--badge-mft-text)', flexShrink: 0 }} />
                      )}
                      <span className="transfer-item-name">{name}</span>
                      <span className="transfer-op-tag">
                        {p.op === 'archive' ? 'Archive' : 'Restore'}
                        {targetLabel ? ` → ${targetLabel}` : ''}
                      </span>
                    </div>
                    <div className="transfer-card-actions">
                      {p.op === 'archive' && (
                        <button
                          type="button"
                          className="archive-resume-inline"
                          onClick={() => onPauseOne(p)}
                          title="Pause transfer and keep partial file for later resume"
                        >
                          <Pause size={10} style={{ marginRight: 3, verticalAlign: '-1px' }} />
                          Pause
                        </button>
                      )}
                      <button
                        type="button"
                        className="scan-cancel-inline"
                        onClick={() => onCancelOne(p)}
                        title="Cancel transfer and clean up partial files"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>

                  <div
                    className="transfer-bar-track"
                    role="progressbar"
                    aria-valuenow={pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`${name} transfer progress`}
                  >
                    <div className="transfer-bar-fill" style={{ width: `${Math.max(2, pct)}%` }} />
                  </div>

                  <div className="transfer-card-meta mono">
                    <span className="transfer-pct">{pct}%</span>
                    <span>
                      {formatBytes(p.bytesCopied)} / {formatBytes(p.totalBytes)}
                    </span>
                    {p.bytesPerSec && p.bytesPerSec > 0 ? (
                      <span className="transfer-speed">· {formatSpeed(p.bytesPerSec)}</span>
                    ) : null}
                    {p.resumedFromBytes && p.resumedFromBytes > 0 ? (
                      <span className="transfer-resumed">
                        · resumed at {formatBytes(p.resumedFromBytes)}
                      </span>
                    ) : null}
                    {p.totalFiles > 0 && (
                      <span className="transfer-files">
                        {formatCount(p.filesCopied)} / {formatCount(p.totalFiles)} files
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="modal-actions">
          {entries.length > 1 && (
            <button type="button" className="modal-btn danger" onClick={onCancelAll}>
              Cancel All
            </button>
          )}
          <button type="button" className="modal-btn secondary" onClick={onClose} autoFocus>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
