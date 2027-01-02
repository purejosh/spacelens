import { useEffect, useState } from 'react';
import { Archive, ArrowLeftRight, Clock, Pause, Play, RotateCcw, Trash2, X } from 'lucide-react';
import type { ArchiveProgress, ArchivedItem, PausedRestore, QueuedTransfer } from '../types/disk';
import { formatBytes, formatCount, formatSpeed } from '../lib/categories';
import type { ThemeCopy } from '../lib/themeCopy';

interface TransfersModalProps {
  activeTransfers: Record<string, ArchiveProgress>;
  queuedTransfers?: QueuedTransfer[];
  archivedItems: ArchivedItem[];
  pausedRestores: Record<string, PausedRestore>;
  copy: ThemeCopy;
  onPauseOne: (progress: ArchiveProgress) => void;
  onCancelOne: (progress: ArchiveProgress) => void;
  onCancelAll: () => void;
  onRemoveQueued?: (queueId: string) => void;
  onResumeInterrupted: (item: ArchivedItem) => void;
  onDiscardInterrupted: (item: ArchivedItem) => void;
  onResumePausedRestore: (paused: PausedRestore) => void;
  onDiscardPausedRestore: (paused: PausedRestore) => void;
  onClose: () => void;
}

function getBasename(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() ?? p;
}

function smoothPct(copied: number, total: number, max = 100): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(max, (copied / total) * 100));
}

export function TransfersModal({
  activeTransfers,
  queuedTransfers = [],
  archivedItems,
  pausedRestores,
  copy,
  onPauseOne,
  onCancelOne,
  onCancelAll,
  onRemoveQueued,
  onResumeInterrupted,
  onDiscardInterrupted,
  onResumePausedRestore,
  onDiscardPausedRestore,
  onClose,
}: TransfersModalProps) {
  const [now, setNow] = useState(() => Date.now());
  const entries = Object.entries(activeTransfers);
  const anyStopping = entries.some(([, p]) => Boolean(p.stopping));

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!anyStopping) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [anyStopping]);

  const activeIds = new Set(entries.map(([, p]) => p.itemId).filter(Boolean));
  const queuedItemIds = new Set(queuedTransfers.map((q) => q.itemId).filter(Boolean));
  const interruptedItems = archivedItems.filter(
    (i) => i.status === 'interrupted' && !activeIds.has(i.id) && !queuedItemIds.has(i.id),
  );
  const pausedRestoreList = Object.values(pausedRestores).filter(
    (pr) => !activeIds.has(pr.item.id) && !queuedItemIds.has(pr.item.id),
  );
  const pausedCount = interruptedItems.length + pausedRestoreList.length;
  const totalCount = entries.length + queuedTransfers.length + pausedCount;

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
              {copy.activeTransfers}
            </h2>
            <p className="modal-desc">
              {totalCount === 0
                ? 'No active, queued, or paused transfers.'
                : `${entries.length} active${queuedTransfers.length > 0 ? ` · ${queuedTransfers.length} queued` : ''} · ${pausedCount} paused / interrupted.`}
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close transfers dialog">
            <X size={15} />
          </button>
        </div>

        <div className="transfers-list">
          {totalCount === 0 ? (
            <div className="target-empty">All active transfers have finished.</div>
          ) : (
            <>
              {entries.map(([key, p]) => {
                const rawPct = smoothPct(p.bytesCopied, p.totalBytes, 100);
                const pct = Math.round(rawPct);
                const targetLabel = findTargetLabel(p);
                const name = getBasename(p.itemPath);
                const isStopping = Boolean(p.stopping);
                const isRestore = p.op === 'restore';
                return (
                  <div key={key} className="transfer-card">
                    <div className="transfer-card-top">
                      <div className="transfer-card-title" title={p.itemPath}>
                        {isRestore ? (
                          <RotateCcw size={13.5} style={{ color: 'var(--badge-mft-text)', flexShrink: 0 }} />
                        ) : (
                          <Archive size={13.5} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                        )}
                        <span className="transfer-item-name">{name}</span>
                        <span className="transfer-op-tag">
                          {isRestore
                            ? targetLabel
                              ? `Restoring from ${targetLabel}`
                              : 'Restoring'
                            : targetLabel
                              ? `${copy.archiveTo} ${targetLabel}`
                              : copy.archiveTo}
                        </span>
                      </div>
                      <div className="transfer-card-actions">
                        <button
                          type="button"
                          className="archive-resume-inline"
                          disabled={isStopping}
                          onClick={() => onPauseOne(p)}
                          title="Pause transfer and keep partial file for later resume"
                        >
                          <Pause size={10} style={{ marginRight: 3, verticalAlign: '-1px' }} />
                          {p.stopping === 'pausing' ? copy.pausing : copy.pause}
                        </button>
                        <button
                          type="button"
                          className="scan-cancel-inline"
                          disabled={isStopping}
                          onClick={() => onCancelOne(p)}
                          title="Cancel transfer and clean up partial files"
                        >
                          {p.stopping === 'cancelling' ? copy.cancelling : copy.cancel}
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
                      <div
                        className={`transfer-bar-fill ${isRestore ? 'restore' : ''}`}
                        style={{ width: `${rawPct.toFixed(2)}%` }}
                      />
                    </div>

                    <div className="transfer-card-meta mono">
                      <span className="transfer-pct">{pct}%</span>
                      <span>
                        {formatBytes(p.bytesCopied)} / {formatBytes(p.totalBytes)}
                      </span>
                      {p.stopping ? (
                        <span className="transfer-speed">
                          ·{' '}
                          {p.stopping === 'pausing'
                            ? p.stoppingAt && now - p.stoppingAt >= 3000
                              ? 'Waiting for target cache to flush…'
                              : copy.pausing
                            : p.stoppingAt && now - p.stoppingAt >= 3000
                              ? 'Waiting for target cleanup…'
                              : copy.cancelling}
                        </span>
                      ) : p.phase === 'verifying' ? (
                        <span className="transfer-resumed">· Verifying resume checkpoint…</span>
                      ) : p.bytesPerSec && p.bytesPerSec > 0 ? (
                        <span className="transfer-speed">· {formatSpeed(p.bytesPerSec)}</span>
                      ) : null}
                      {!p.stopping && p.phase !== 'verifying' && p.resumedFromBytes && p.resumedFromBytes > 0 ? (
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
              })}

              {queuedTransfers.length > 0 && (
                <>
                  <div className="transfer-section-label">Queued ({queuedTransfers.length})</div>
                  {queuedTransfers.map((q) => {
                    const name = getBasename(q.itemPath);
                    const isRestore = q.kind === 'restore';
                    return (
                      <div key={q.id} className="transfer-card queued">
                        <div className="transfer-card-top">
                          <div className="transfer-card-title" title={q.itemPath}>
                            <Clock size={13} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
                            <span className="transfer-item-name">{name}</span>
                            <span className="transfer-op-tag">
                              {isRestore
                                ? q.targetLabel
                                  ? `Restore from ${q.targetLabel}`
                                  : 'Restore'
                                : q.targetLabel
                                  ? `${q.kind === 'resume' ? copy.resume : copy.archiveTo} ${q.targetLabel}`
                                  : copy.archiveTo}
                            </span>
                          </div>
                          {onRemoveQueued && (
                            <div className="transfer-card-actions">
                              <button
                                type="button"
                                className="scan-cancel-inline"
                                onClick={() => onRemoveQueued(q.id)}
                                title="Remove from transfer queue"
                              >
                                Remove
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="transfer-card-meta mono">
                          <span>{formatBytes(q.totalBytes)}</span>
                          <span className="transfer-files">Waiting for open slot</span>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}

              {pausedCount > 0 && (
                <>
                  {entries.length > 0 && (
                    <div className="transfer-section-label">{copy.statusInterrupted}</div>
                  )}
                  {pausedRestoreList.map((pr) => {
                    const rawPct = smoothPct(pr.bytesCopied, pr.totalBytes, 99.9);
                    const pct = Math.min(99, Math.round(rawPct));
                    const name = getBasename(pr.item.sourcePath);
                    return (
                      <div key={`paused-restore-${pr.item.id}`} className="transfer-card interrupted">
                        <div className="transfer-card-top">
                          <div className="transfer-card-title" title={pr.item.sourcePath}>
                            <RotateCcw size={13.5} style={{ color: '#d99b26', flexShrink: 0 }} />
                            <span className="transfer-item-name">{name}</span>
                            <span className="transfer-op-tag">
                              Restore paused · from {pr.item.targetLabel}
                            </span>
                          </div>
                          <div className="transfer-card-actions">
                            <button
                              type="button"
                              className="archive-resume-inline"
                              onClick={() => onResumePausedRestore(pr)}
                              title="Resume restore from verified offset"
                            >
                              <Play size={9.5} style={{ marginRight: 3, verticalAlign: '-0.5px' }} />
                              {copy.resume}
                            </button>
                            <button
                              type="button"
                              className="scan-cancel-inline"
                              onClick={() => onDiscardPausedRestore(pr)}
                              title="Discard partial local restore files (keeps archive copy safe)"
                            >
                              <Trash2 size={10} style={{ marginRight: 3, verticalAlign: '-1px' }} />
                              Clean Up
                            </button>
                          </div>
                        </div>

                        <div
                          className="transfer-bar-track"
                          role="progressbar"
                          aria-valuenow={pct}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={`${name} paused restore progress`}
                        >
                          <div
                            className="transfer-bar-fill interrupted restore"
                            style={{ width: `${rawPct.toFixed(2)}%` }}
                          />
                        </div>

                        <div className="transfer-card-meta mono">
                          <span style={{ color: '#d99b26', fontWeight: 700 }}>{pct}%</span>
                          <span>
                            {formatBytes(pr.bytesCopied)} / {formatBytes(pr.totalBytes)}
                          </span>
                          <span className="transfer-files">Restore paused</span>
                        </div>
                      </div>
                    );
                  })}

                  {interruptedItems.map((item) => {
                    const copied = item.bytesCopied ?? 0;
                    const rawPct = smoothPct(copied, item.sizeBytes, 99.9);
                    const pct = Math.min(99, Math.round(rawPct));
                    const name = getBasename(item.sourcePath);
                    return (
                      <div key={item.id} className="transfer-card interrupted">
                        <div className="transfer-card-top">
                          <div className="transfer-card-title" title={item.sourcePath}>
                            <Archive size={13.5} style={{ color: '#d99b26', flexShrink: 0 }} />
                            <span className="transfer-item-name">{name}</span>
                            <span className="transfer-op-tag">
                              {copy.statusInterrupted} → {item.targetLabel}
                            </span>
                          </div>
                          <div className="transfer-card-actions">
                            <button
                              type="button"
                              className="archive-resume-inline"
                              onClick={() => onResumeInterrupted(item)}
                              title="Resume transfer from verified offset"
                            >
                              <Play size={9.5} style={{ marginRight: 3, verticalAlign: '-0.5px' }} />
                              {copy.resume}
                            </button>
                            <button
                              type="button"
                              className="scan-cancel-inline"
                              onClick={() => onDiscardInterrupted(item)}
                              title="Delete partial files and tracking record"
                            >
                              <Trash2 size={10} style={{ marginRight: 3, verticalAlign: '-1px' }} />
                              Clean Up
                            </button>
                          </div>
                        </div>

                        <div
                          className="transfer-bar-track"
                          role="progressbar"
                          aria-valuenow={pct}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={`${name} paused progress`}
                        >
                          <div
                            className="transfer-bar-fill interrupted"
                            style={{ width: `${rawPct.toFixed(2)}%` }}
                          />
                        </div>

                        <div className="transfer-card-meta mono">
                          <span style={{ color: '#d99b26', fontWeight: 700 }}>{pct}%</span>
                          <span>
                            {formatBytes(copied)} / {formatBytes(item.sizeBytes)}
                          </span>
                          <span className="transfer-files">{copy.statusInterrupted}</span>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </>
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
