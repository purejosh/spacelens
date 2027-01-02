import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  File as FileIcon,
  Folder,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Settings,
  Trash2,
  Unlink2,
  X,
} from 'lucide-react';
import type {
  ArchiveProgress,
  ArchiveStatus,
  ArchiveTarget,
  ArchivedItem,
  PausedRestore,
  QueuedTransfer,
} from '../types/disk';
import { formatBytes, formatRelativeDate } from '../lib/categories';
import type { ThemeCopy } from '../lib/themeCopy';

function isUncPath(path: string): boolean {
  const p = path.trim();
  return p.startsWith('\\\\') || p.startsWith('//');
}

function smoothPct(copied: number, total: number, max = 100): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(max, (copied / total) * 100));
}

interface ArchivedViewProps {
  items: ArchivedItem[];
  targets: ArchiveTarget[];
  activeTransfers: Record<string, ArchiveProgress>;
  queuedTransfers?: QueuedTransfer[];
  pausedRestores: Record<string, PausedRestore>;
  isRefreshing: boolean;
  copy: ThemeCopy;
  onRefreshHealth: () => void;
  onOpenSettings: () => void;
  onOpenTransfers: () => void;
  onRestore: (item: ArchivedItem) => void;
  onDeleteArchive: (item: ArchivedItem) => void;
  onPauseTransfer: (item: ArchivedItem) => void;
  onResumeTransfer: (item: ArchivedItem) => void;
  onDiscardInterrupted: (item: ArchivedItem) => void;
  onResumePausedRestore: (paused: PausedRestore) => void;
  onDiscardPausedRestore: (paused: PausedRestore) => void;
  onRemoveQueued?: (queueId: string) => void;
  onCancelTransfer: (item: ArchivedItem) => void;
  onBreakAssociation: (item: ArchivedItem) => void;
  onCopyPath: (path: string) => void;
  onOpenPath: (path: string) => void;
}

function statusMeta(status: ArchiveStatus, copy: ThemeCopy): { label: string; className: string } {
  switch (status) {
    case 'healthy':
      return { label: copy.statusHealthy, className: 'status-pill healthy' };
    case 'offline_root':
      return { label: copy.statusOffline, className: 'status-pill offline' };
    case 'missing':
      return { label: copy.statusMissing, className: 'status-pill missing' };
    case 'in_progress':
      return { label: copy.statusTransferring, className: 'status-pill progress' };
    case 'interrupted':
      return { label: copy.statusInterrupted, className: 'status-pill interrupted' };
  }
}

interface SplitMenuState {
  itemId: string;
  x: number;
  y: number;
  label: string;
  danger?: boolean;
  onClick: () => void;
}

export function ArchivedView({
  items,
  targets,
  activeTransfers,
  queuedTransfers = [],
  pausedRestores,
  isRefreshing,
  copy,
  onRefreshHealth,
  onOpenSettings,
  onOpenTransfers,
  onRestore,
  onDeleteArchive,
  onPauseTransfer,
  onResumeTransfer,
  onDiscardInterrupted,
  onResumePausedRestore,
  onDiscardPausedRestore,
  onRemoveQueued,
  onCancelTransfer,
  onBreakAssociation,
  onCopyPath,
  onOpenPath,
}: ArchivedViewProps) {
  const [missingOpen, setMissingOpen] = useState(true);
  const [menu, setMenu] = useState<{ x: number; y: number; item: ArchivedItem } | null>(null);
  const [openSub, setOpenSub] = useState<'open' | 'copy' | null>(null);
  const [splitMenu, setSplitMenu] = useState<SplitMenuState | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const splitMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    function onDown(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenu(null);
        setOpenSub(null);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMenu(null);
        setOpenSub(null);
      }
    }
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  useEffect(() => {
    if (!splitMenu) return;
    function onDown(e: MouseEvent) {
      if (splitMenuRef.current && !splitMenuRef.current.contains(e.target as Node)) {
        setSplitMenu(null);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setSplitMenu(null);
    }
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [splitMenu]);

  const activeItems = items.filter((i) => i.status !== 'missing');
  const missingItems = items.filter((i) => i.status === 'missing');
  const totalBytes = items.reduce((acc, i) => acc + i.sizeBytes, 0);

  function getItemProgress(item: ArchivedItem): ArchiveProgress | undefined {
    for (const p of Object.values(activeTransfers)) {
      if (p.itemId === item.id || p.itemPath === item.sourcePath) return p;
    }
    return undefined;
  }

  function openSplitMenu(
    e: React.MouseEvent<HTMLButtonElement>,
    itemId: string,
    label: string,
    onClick: () => void,
    danger = false,
  ) {
    e.stopPropagation();
    if (splitMenu?.itemId === itemId) {
      setSplitMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(window.innerWidth - 178, Math.max(8, rect.right - 168));
    const y =
      rect.bottom + 46 > window.innerHeight ? Math.max(8, rect.top - 42) : rect.bottom + 4;
    setSplitMenu({ itemId, x, y, label, danger, onClick });
  }

  function renderActionCell(
    item: ArchivedItem,
    isTransferring: boolean,
    isRestoring: boolean,
    isInterrupted: boolean,
    isPausedRestore: boolean,
    pausedRestore: PausedRestore | undefined,
    isStopping: boolean,
  ) {
    if (isTransferring) {
      return (
        <div className="split-action-btn">
          <button
            type="button"
            className="split-action-main"
            disabled={isStopping}
            title={isRestoring ? 'Pause restore and keep partial files' : 'Pause transfer and keep partial files'}
            onClick={() => onPauseTransfer(item)}
          >
            {copy.pause}
          </button>
          <button
            type="button"
            className="split-action-toggle"
            disabled={isStopping}
            aria-label="More transfer actions"
            aria-expanded={splitMenu?.itemId === item.id}
            onClick={(e) =>
              openSplitMenu(
                e,
                item.id,
                isRestoring ? 'Cancel Restore' : 'Cancel Transfer',
                () => onCancelTransfer(item),
                true,
              )
            }
          >
            <ChevronDown size={11} />
          </button>
        </div>
      );
    }

    if (isPausedRestore && pausedRestore) {
      return (
        <div className="split-action-btn">
          <button
            type="button"
            className="split-action-main"
            title="Resume restore from verified offset"
            onClick={() => onResumePausedRestore(pausedRestore)}
          >
            {copy.resume}
          </button>
          <button
            type="button"
            className="split-action-toggle"
            aria-label="More restore actions"
            aria-expanded={splitMenu?.itemId === item.id}
            onClick={(e) =>
              openSplitMenu(
                e,
                item.id,
                'Cancel & Clean Up',
                () => onDiscardPausedRestore(pausedRestore),
                true,
              )
            }
          >
            <ChevronDown size={11} />
          </button>
        </div>
      );
    }

    if (isInterrupted) {
      return (
        <div className="split-action-btn">
          <button
            type="button"
            className="split-action-main"
            title="Resume transfer from verified offset"
            onClick={() => onResumeTransfer(item)}
          >
            {copy.resume}
          </button>
          <button
            type="button"
            className="split-action-toggle"
            aria-label="More paused transfer actions"
            aria-expanded={splitMenu?.itemId === item.id}
            onClick={(e) =>
              openSplitMenu(
                e,
                item.id,
                'Cancel & Clean Up',
                () => onDiscardInterrupted(item),
                true,
              )
            }
          >
            <ChevronDown size={11} />
          </button>
        </div>
      );
    }

    if (item.status === 'missing') {
      return (
        <div className="split-action-btn single danger">
          <button
            type="button"
            className="split-action-main"
            title="Remove broken tracking record"
            onClick={() => onBreakAssociation(item)}
          >
            Break Link
          </button>
        </div>
      );
    }

    if (item.status === 'offline_root') {
      return (
        <div className="split-action-btn single disabled">
          <button
            type="button"
            className="split-action-main"
            disabled
            title="Target root is offline"
          >
            {copy.restore}
          </button>
        </div>
      );
    }

    return (
      <div className="split-action-btn">
        <button
          type="button"
          className="split-action-main"
          title={`Restore from ${item.targetLabel}`}
          onClick={() => onRestore(item)}
        >
          {copy.restore}
        </button>
        <button
          type="button"
          className="split-action-toggle"
          aria-label="More archive actions"
          aria-expanded={splitMenu?.itemId === item.id}
          onClick={(e) =>
            openSplitMenu(e, item.id, 'Delete Archive…', () => onDeleteArchive(item), true)
          }
        >
          <ChevronDown size={11} />
        </button>
      </div>
    );
  }

  function renderRow(item: ArchivedItem) {
    const prog = getItemProgress(item);
    const queued = !prog ? queuedTransfers.find((q) => q.itemId === item.id) : undefined;
    const pausedRestore = !prog ? pausedRestores[item.id] : undefined;
    const isRestoring = prog?.op === 'restore';
    const isTransferring = !queued && (item.status === 'in_progress' || Boolean(prog));
    const isInterrupted = !isTransferring && !queued && item.status === 'interrupted';
    const isPausedRestore = !isTransferring && !queued && Boolean(pausedRestore);
    const isVerifying = Boolean(isTransferring && prog?.phase === 'verifying');
    const meta = queued
      ? { label: 'Queued', className: 'status-pill neutral' }
      : isRestoring
        ? { label: 'Restoring', className: 'status-pill progress' }
        : isPausedRestore
          ? { label: 'Restore paused', className: 'status-pill interrupted' }
          : statusMeta(item.status, copy);

    const statusLabel = isTransferring
      ? prog?.stopping === 'pausing'
        ? copy.pausing
        : prog?.stopping === 'cancelling'
          ? copy.cancelling
          : isVerifying
            ? 'Verifying…'
            : meta.label
      : meta.label;

    const rawPct =
      prog && prog.totalBytes > 0
        ? smoothPct(prog.bytesCopied, prog.totalBytes, 100)
        : isPausedRestore && pausedRestore
          ? smoothPct(pausedRestore.bytesCopied, pausedRestore.totalBytes, 99.9)
          : isInterrupted && item.bytesCopied && item.sizeBytes > 0
            ? smoothPct(item.bytesCopied, item.sizeBytes, 99.9)
            : 0;
    const pct = Math.round(rawPct);

    const basename = item.sourcePath.split(/[\\/]/).filter(Boolean).pop() ?? item.sourcePath;
    const offlineTip =
      item.status === 'offline_root' && isUncPath(item.targetRootPath)
        ? 'Share unreachable — if it requires a password, save its credentials in Windows Credential Manager.'
        : undefined;
    const rowTitle = queued
      ? 'Queued — waiting for an open transfer slot'
      : isVerifying
        ? 'Verifying resume checkpoint against target disk…'
        : isPausedRestore && pausedRestore
          ? `${pct}% restored (${formatBytes(pausedRestore.bytesCopied)} / ${formatBytes(pausedRestore.totalBytes)}) — click ${copy.resume} to continue`
          : isInterrupted && item.bytesCopied && item.sizeBytes > 0
            ? `${pct}% transferred (${formatBytes(item.bytesCopied)} / ${formatBytes(item.sizeBytes)}) — click ${copy.resume} to continue`
            : offlineTip;
    const isStopping = Boolean(prog?.stopping);
    const barDirectionClass = isRestoring || isPausedRestore ? 'restore' : '';
    return (
      <div
        key={item.id}
        className={`archive-row ${isTransferring || isInterrupted || isPausedRestore ? 'transferring' : ''}`}
        role="row"
        onContextMenu={(e) => {
          e.preventDefault();
          setSplitMenu(null);
          setOpenSub(null);
          setMenu({ x: e.clientX, y: e.clientY, item });
        }}
      >
        <div className="archive-item-cell">
          {item.itemType === 'folder' ? (
            <Folder size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          ) : (
            <FileIcon size={13.5} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
          )}
          <span className="archive-item-name" title={item.sourcePath}>
            {basename}
          </span>
        </div>
        <div className="archive-path-cell mono" title={item.sourcePath}>
          {item.sourcePath}
        </div>
        <div className="archive-target-cell" title={item.targetFullPath}>
          {item.targetLabel}
        </div>
        <div className="archive-num-cell mono">{formatBytes(item.sizeBytes)}</div>
        <div className="archive-num-cell hide-md">{formatRelativeDate(item.archivedAt)}</div>
        <div className="archive-status-cell">
          {isTransferring || isInterrupted || isPausedRestore || queued ? (
            <button
              type="button"
              className={`${meta.className} clickable`}
              title={rowTitle ?? 'View transfer progress'}
              onClick={onOpenTransfers}
            >
              {statusLabel}
            </button>
          ) : (
            <span className={meta.className} title={rowTitle}>
              {statusLabel}
            </span>
          )}
        </div>
        <div className="archive-action-cell">
          {queued && onRemoveQueued ? (
            <div className="split-action-btn single">
              <button
                type="button"
                className="split-action-main"
                title="Remove from transfer queue"
                onClick={() => onRemoveQueued(queued.id)}
              >
                Remove
              </button>
            </div>
          ) : (
            renderActionCell(
              item,
              isTransferring,
              isRestoring,
              isInterrupted,
              isPausedRestore,
              pausedRestore,
              isStopping,
            )
          )}
        </div>
        {(isTransferring || ((isInterrupted || isPausedRestore) && rawPct > 0)) && (
          <div
            className={`archive-row-progress ${barDirectionClass} ${isInterrupted || isPausedRestore ? 'interrupted' : ''}`}
            style={{ width: `${rawPct.toFixed(2)}%` }}
            aria-hidden="true"
          />
        )}
      </div>
    );
  }

  return (
    <section className="archived-view glass-panel" aria-label="Archived items">
      <div className="archived-toolbar">
        <div className="archived-summary">
          <Archive size={15} style={{ color: 'var(--accent)' }} />
          <span className="archived-title">{copy.archiveTitle}</span>
          <span className="pane-subtitle mono">
            · {items.length} item{items.length === 1 ? '' : 's'} · {formatBytes(totalBytes)} ·{' '}
            {targets.length} {targets.length === 1 ? 'node' : 'nodes'}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            id="archive-manage-targets-btn"
            className="toolbar-ghost-btn"
            onClick={onOpenSettings}
          >
            <Settings size={13} />
            {copy.targetsBtn}
          </button>
          <button
            id="archive-refresh-health-btn"
            className="toolbar-ghost-btn"
            onClick={onRefreshHealth}
            disabled={isRefreshing}
          >
            <RefreshCw size={13} className={isRefreshing ? 'spin' : undefined} />
            {isRefreshing ? 'Checking…' : 'Refresh Health'}
          </button>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="empty-state" style={{ flex: 1, justifyContent: 'center' }}>
          <Archive size={28} opacity={0.45} />
          <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>
            No archived items tracked yet
          </span>
          <span>
            Right-click any file or folder in {copy.explorerTab} and choose{' '}
            <strong>{copy.archiveTo}</strong>.
          </span>
          {targets.length === 0 && (
            <button
              className="modal-btn primary"
              style={{ marginTop: 8, display: 'inline-flex', alignItems: 'center', gap: 6 }}
              onClick={onOpenSettings}
            >
              <Settings size={13} />
              Configure {copy.targetsBtn}
            </button>
          )}
        </div>
      ) : (
        <div className="archived-scroll">
          <div className="archive-header-row" role="row">
            <span>Item</span>
            <span>Source Path</span>
            <span>Target</span>
            <span style={{ textAlign: 'right' }}>Size</span>
            <span className="hide-md" style={{ textAlign: 'right' }}>
              Archived
            </span>
            <span style={{ textAlign: 'right' }}>Status</span>
            <span style={{ textAlign: 'right' }}>Actions</span>
          </div>

          <div className="archive-list">
            {activeItems.length === 0 ? (
              <div className="target-empty" style={{ margin: '10px 6px' }}>
                No healthy or offline archived items.
              </div>
            ) : (
              activeItems.map(renderRow)
            )}
          </div>

          {missingItems.length > 0 && (
            <div className="missing-section">
              <button
                id="missing-section-toggle"
                className="missing-toggle"
                onClick={() => setMissingOpen((o) => !o)}
                aria-expanded={missingOpen}
              >
                <ChevronRight
                  size={14}
                  className={`tree-chevron ${missingOpen ? 'expanded' : ''}`}
                />
                <AlertTriangle size={13} style={{ color: 'var(--danger)' }} />
                <span>Missing / Broken</span>
                <span className="missing-count mono">{missingItems.length}</span>
              </button>
              {missingOpen && <div className="archive-list">{missingItems.map(renderRow)}</div>}
            </div>
          )}
        </div>
      )}

      {splitMenu && (
        <div
          ref={splitMenuRef}
          className="context-menu split-action-menu"
          style={{ left: splitMenu.x, top: splitMenu.y, minWidth: 168 }}
          role="menu"
        >
          <button
            type="button"
            className={`menu-item ${splitMenu.danger ? 'danger' : ''}`}
            role="menuitem"
            onClick={() => {
              const fn = splitMenu.onClick;
              setSplitMenu(null);
              fn();
            }}
          >
            {splitMenu.danger ? <X size={13} /> : null}
            {splitMenu.label}
          </button>
        </div>
      )}

      {menu && (() => {
        const menuProg = getItemProgress(menu.item);
        const menuPausedRestore = !menuProg ? pausedRestores[menu.item.id] : undefined;
        const menuBusy = menu.item.status === 'in_progress' || Boolean(menuProg);
        return (
          <div
            ref={menuRef}
            className="context-menu"
            style={{
              left: Math.min(window.innerWidth - 230, Math.max(8, menu.x)),
              top: Math.min(window.innerHeight - 250, Math.max(8, menu.y)),
            }}
            role="menu"
          >
            <button
              id="archive-menu-restore"
              className="menu-item"
              role="menuitem"
              disabled={
                menu.item.status === 'offline_root' ||
                menu.item.status === 'missing' ||
                menu.item.status === 'interrupted' ||
                menuBusy ||
                Boolean(menuPausedRestore)
              }
              onClick={() => {
                const target = menu.item;
                setMenu(null);
                onRestore(target);
              }}
            >
              <RotateCcw size={14} />
              {copy.restore}
            </button>

            {menu.item.status === 'healthy' && !menuBusy && !menuPausedRestore && (
              <button
                id="archive-menu-delete"
                className="menu-item danger"
                role="menuitem"
                onClick={() => {
                  const target = menu.item;
                  setMenu(null);
                  onDeleteArchive(target);
                }}
              >
                <Trash2 size={14} />
                Delete Archive…
              </button>
            )}

            {menuBusy && (
              <>
                <button
                  id="archive-menu-pause"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => {
                    const target = menu.item;
                    setMenu(null);
                    onPauseTransfer(target);
                  }}
                >
                  <Pause size={14} />
                  {copy.pause} {menuProg?.op === 'restore' ? 'Restore' : 'Transfer'}
                </button>
                <button
                  id="archive-menu-cancel"
                  className="menu-item danger"
                  role="menuitem"
                  onClick={() => {
                    const target = menu.item;
                    setMenu(null);
                    onCancelTransfer(target);
                  }}
                >
                  <X size={14} />
                  {copy.cancel} {menuProg?.op === 'restore' ? 'Restore' : 'Transfer'}
                </button>
              </>
            )}

            {!menuBusy && menuPausedRestore && (
              <>
                <button
                  id="archive-menu-resume-restore"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    onResumePausedRestore(menuPausedRestore);
                  }}
                >
                  <Play size={14} />
                  {copy.resume} Restore
                </button>
                <button
                  id="archive-menu-discard-restore"
                  className="menu-item danger"
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    onDiscardPausedRestore(menuPausedRestore);
                  }}
                >
                  <Trash2 size={14} />
                  Cancel &amp; Clean Up
                </button>
              </>
            )}

            {!menuBusy && menu.item.status === 'interrupted' && (
              <>
                <button
                  id="archive-menu-resume"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => {
                    const target = menu.item;
                    setMenu(null);
                    onResumeTransfer(target);
                  }}
                >
                  <Play size={14} />
                  {copy.resume} Transfer
                </button>
                <button
                  id="archive-menu-discard"
                  className="menu-item danger"
                  role="menuitem"
                  onClick={() => {
                    const target = menu.item;
                    setMenu(null);
                    onDiscardInterrupted(target);
                  }}
                >
                  <Trash2 size={14} />
                  Cancel &amp; Clean Up
                </button>
              </>
            )}

            {menu.item.status === 'missing' && (
              <button
                id="archive-menu-break"
                className="menu-item danger"
                role="menuitem"
                onClick={() => {
                  const target = menu.item;
                  setMenu(null);
                  onBreakAssociation(target);
                }}
              >
                <Unlink2 size={14} />
                Break Association
              </button>
            )}

            <div className="menu-sep" />

            <div
              className="menu-submenu-wrap"
              onMouseEnter={() => setOpenSub('open')}
              onMouseLeave={() => setOpenSub((cur) => (cur === 'open' ? null : cur))}
            >
              <button
                type="button"
                className="menu-item"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={openSub === 'open'}
                onClick={() => setOpenSub((cur) => (cur === 'open' ? null : 'open'))}
              >
                <ExternalLink size={14} />
                <span style={{ flex: 1 }}>Open Path</span>
                <ChevronRight size={13} opacity={0.65} />
              </button>
              {openSub === 'open' && (
                <div className="context-submenu" role="menu">
                  <button
                    type="button"
                    className="menu-item"
                    role="menuitem"
                    onClick={() => {
                      const p = menu.item.sourcePath;
                      setMenu(null);
                      setOpenSub(null);
                      onOpenPath(p);
                    }}
                  >
                    <ExternalLink size={13} />
                    Source Path
                  </button>
                  <button
                    type="button"
                    className="menu-item"
                    role="menuitem"
                    onClick={() => {
                      const p = menu.item.targetFullPath;
                      setMenu(null);
                      setOpenSub(null);
                      onOpenPath(p);
                    }}
                  >
                    <ExternalLink size={13} />
                    Target Path
                  </button>
                </div>
              )}
            </div>

            <div
              className="menu-submenu-wrap"
              onMouseEnter={() => setOpenSub('copy')}
              onMouseLeave={() => setOpenSub((cur) => (cur === 'copy' ? null : cur))}
            >
              <button
                type="button"
                className="menu-item"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={openSub === 'copy'}
                onClick={() => setOpenSub((cur) => (cur === 'copy' ? null : 'copy'))}
              >
                <Copy size={14} />
                <span style={{ flex: 1 }}>Copy Path</span>
                <ChevronRight size={13} opacity={0.65} />
              </button>
              {openSub === 'copy' && (
                <div className="context-submenu" role="menu">
                  <button
                    type="button"
                    className="menu-item"
                    role="menuitem"
                    onClick={() => {
                      const p = menu.item.sourcePath;
                      setMenu(null);
                      setOpenSub(null);
                      onCopyPath(p);
                    }}
                  >
                    <Copy size={13} />
                    Source Path
                  </button>
                  <button
                    type="button"
                    className="menu-item"
                    role="menuitem"
                    onClick={() => {
                      const p = menu.item.targetFullPath;
                      setMenu(null);
                      setOpenSub(null);
                      onCopyPath(p);
                    }}
                  >
                    <Copy size={13} />
                    Target Path
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </section>
  );
}
