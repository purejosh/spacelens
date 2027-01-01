import { useEffect, useRef } from 'react';
import { Copy, ExternalLink, Filter, FolderOpen, RotateCcw, Trash2 } from 'lucide-react';
import type { DiskNode } from '../types/disk';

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
  onClose: () => void;
  onZoom: (node: DiskNode) => void;
  onCopyPath: (path: string) => void;
  onReveal: (path: string) => void;
  onFilterExt: (ext: string) => void;
  onClearFilter: () => void;
  onDelete: () => void;
}

export function ContextMenu({
  menu,
  hasFilter,
  onClose,
  onZoom,
  onCopyPath,
  onReveal,
  onFilterExt,
  onClearFilter,
  onDelete,
}: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);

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

  const left = Math.min(window.innerWidth - 220, Math.max(8, menu.x));
  const top = Math.min(window.innerHeight - 230, Math.max(8, menu.y));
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
        onClick={() => {
          onReveal(menu.path);
          onClose();
        }}
      >
        <ExternalLink size={14} />
        Reveal in Explorer
      </button>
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
        onClick={() => {
          onDelete();
          onClose();
        }}
      >
        <Trash2 size={14} />
        {deleteLabel}
      </button>
    </div>
  );
}
