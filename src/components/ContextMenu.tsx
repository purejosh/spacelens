import { useState } from 'react';
import {
  Archive,
  ChevronRight,
  Copy,
  ExternalLink,
  Filter,
  FolderOpen,
  RotateCcw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { ArchiveTarget, DiskNode } from '../types/disk';
import type { ThemeCopy } from '../lib/themeCopy';
import { getProtectedInfo } from '../lib/protectedPaths';

export interface ContextMenuState {
  x: number;
  y: number;
  node: DiskNode;
  path: string;
  selectedCount: number;
}

interface ContextMenuProps {
  menu: ContextMenuState;
  hasFilter: boolean;
  archiveTargets: ArchiveTarget[];
  driveDisconnected?: boolean;
  copy?: ThemeCopy;
  onClose: () => void;
  onZoom: (node: DiskNode) => void;
  onCopyPath: (path: string) => void;
  onReveal: (path: string) => void;
  onFilterExt: (ext: string) => void;
  onClearFilter: () => void;
  onArchive: (node: DiskNode, path: string, targetId: string) => void;
  onOpenArchiveSettings: () => void;
  onDelete: () => void;
}

export function ContextMenu({
  menu,
  hasFilter,
  archiveTargets,
  driveDisconnected = false,
  copy,
  onClose,
  onZoom,
  onCopyPath,
  onReveal,
  onFilterExt,
  onClearFilter,
  onArchive,
  onOpenArchiveSettings,
  onDelete,
}: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [archiveSubOpen, setArchiveSubOpen] = useState(false);
  const protectedInfo = getProtectedInfo(menu.path);

  useEffect(() => {
    function handleDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('mousedown', handleDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [onClose]);

  const left = Math.min(window.innerWidth - 250, Math.max(8, menu.x));
  const top = Math.min(window.innerHeight - 300, Math.max(8, menu.y));
  const deleteLabel =
    menu.selectedCount > 1 ? `Delete ${menu.selectedCount} items…` : 'Delete';

  return (
    <div
      ref={ref}
      className="context-menu"
      style={{ left, top }}
      role="menu"
      aria-label="Item actions"
    >
      {menu.node.isDir && (
        <button
          className="menu-item"
          role="menuitem"
          onClick={() => {
            onZoom(menu.node);
            onClose();
          }}
        >
          <FolderOpen size={14} />
          Zoom into folder
        </button>
      )}
      <button
        className="menu-item"
        role="menuitem"
        onClick={() => {
          onCopyPath(menu.path);
          onClose();
        }}
      >
        <Copy size={14} />
        Copy full path
      </button>
      <button
        className="menu-item"
        role="menuitem"
        disabled={driveDisconnected}
        title={driveDisconnected ? 'Drive is disconnected' : undefined}
        onClick={() => {
          onReveal(menu.path);
          onClose();
        }}
      >
        <ExternalLink size={14} />
        Open in Explorer
      </button>

      {protectedInfo ? (
        <>
          <div className="menu-sep" />
          <div className="menu-protected-note" role="note">
            <div className="menu-protected-title">
              <ShieldAlert size={13} />
              <span>{protectedInfo.shortNote}</span>
            </div>
            <p className="menu-protected-advice">{protectedInfo.advice}</p>
          </div>
        </>
      ) : (
        <>
          <div className="menu-sep" />

          {/* Archive */}
          {archiveTargets.length === 0 ? (
            <button
              id="context-archive-setup-btn"
              className="menu-item"
              role="menuitem"
              disabled={driveDisconnected}
              title={driveDisconnected ? 'Drive is disconnected' : undefined}
              onClick={() => {
                onOpenArchiveSettings();
                onClose();
              }}
            >
              <Archive size={14} />
              {copy?.archiveTo ?? 'Archive to'}… (configure target)
            </button>
          ) : archiveTargets.length === 1 ? (
            <button
              id="context-archive-single-btn"
              className="menu-item"
              role="menuitem"
              disabled={driveDisconnected}
              title={driveDisconnected ? 'Drive is disconnected' : undefined}
              onClick={() => {
                onArchive(menu.node, menu.path, archiveTargets[0].id);
                onClose();
              }}
            >
              <Archive size={14} />
              {copy?.archiveTo ?? 'Archive to'} → {archiveTargets[0].label}
            </button>
          ) : (
            <div
              className="menu-submenu-wrap"
              onMouseEnter={() => {
                if (!driveDisconnected) setArchiveSubOpen(true);
              }}
              onMouseLeave={() => setArchiveSubOpen(false)}
            >
              <button
                id="context-archive-multi-btn"
                className="menu-item"
                role="menuitem"
                disabled={driveDisconnected}
                title={driveDisconnected ? 'Drive is disconnected' : undefined}
                aria-haspopup="menu"
                aria-expanded={!driveDisconnected && archiveSubOpen}
                onClick={() => setArchiveSubOpen((o) => !o)}
              >
                <Archive size={14} />
                <span style={{ flex: 1 }}>{copy?.archiveTo ?? 'Archive to'}</span>
                <ChevronRight size={13} opacity={0.65} />
              </button>
              {!driveDisconnected && archiveSubOpen && (
                <div className="context-submenu" role="menu">
                  {archiveTargets.map((t) => (
                    <button
                      key={t.id}
                      className="menu-item"
                      role="menuitem"
                      onClick={() => {
                        onArchive(menu.node, menu.path, t.id);
                        onClose();
                      }}
                    >
                      <span className={`status-dot ${t.online ? 'online' : 'offline'}`} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {t.label}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {!menu.node.isDir && menu.node.ext && (
            <>
              <div className="menu-sep" />
              <button
                className="menu-item"
                role="menuitem"
                onClick={() => {
                  onFilterExt(menu.node.ext!);
                  onClose();
                }}
              >
                <Filter size={14} />
                Filter by .{menu.node.ext}
              </button>
            </>
          )}
          {hasFilter && (
            <button
              className="menu-item"
              role="menuitem"
              onClick={() => {
                onClearFilter();
                onClose();
              }}
            >
              <RotateCcw size={14} />
              Reset active filter
            </button>
          )}
          <div className="menu-sep" />
          <button
            id="context-delete-btn"
            className="menu-item danger"
            role="menuitem"
            disabled={driveDisconnected}
            title={driveDisconnected ? 'Drive is disconnected' : undefined}
            onClick={() => {
              onDelete();
              onClose();
            }}
          >
            <Trash2 size={14} />
            {deleteLabel}
          </button>
        </>
      )}
    </div>
  );
}
