import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  File as FileIcon,
  Folder,
  FolderOpen,
} from 'lucide-react';
import type { ActiveFilter, DiskNode, SortDir, SortKey } from '../types/disk';
import {
  CATEGORY_META,
  formatBytes,
  formatCompactCount,
  formatRelativeDate,
} from '../lib/categories';
import { nodeMatchesFilter, parseSearchQuery, sortNodes, type TreeIndex } from '../lib/treeUtils';

interface TreeTableProps {
  root: DiskNode;
  index: TreeIndex;
  selectedIds: Set<number>;
  primarySelectedId: number | null;
  hoveredId: number | null;
  activeFilter: ActiveFilter;
  searchText: string;
  onSelect: (id: number, additive?: boolean) => void;
  onHover: (id: number | null) => void;
  onZoom: (node: DiskNode) => void;
  onContextMenu: (x: number, y: number, node: DiskNode) => void;
}

interface FlatRow {
  kind: 'node' | 'more';
  key: string;
  depth: number;
  node?: DiskNode;
  parentSize: number;
  parentId: number;
  remaining?: number;
}

const DEFAULT_PAGE = 25;

export function TreeTable({
  root,
  index,
  selectedIds,
  primarySelectedId,
  hoveredId,
  activeFilter,
  searchText,
  onSelect,
  onHover,
  onZoom,
  onContextMenu,
}: TreeTableProps) {
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set([root.id]));
  const [expandedLimits, setExpandedLimits] = useState<Map<number, number>>(() => new Map());
  const [sortKey, setSortKey] = useState<SortKey>('size');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const rowRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  // Always keep current zoom root and ancestors of the selected node expanded (derived cleanly during render)
  const effectiveExpanded = useMemo(() => {
    const next = new Set(expanded);
    next.add(root.id);
    if (primarySelectedId !== null) {
      const ancestors: number[] = [];
      let cur = index.parentById.get(primarySelectedId);
      let reachedRoot = cur === root.id;
      while (cur !== undefined && cur !== root.id) {
        ancestors.push(cur);
        cur = index.parentById.get(cur);
        if (cur === root.id) reachedRoot = true;
      }
      if (reachedRoot) {
        for (const id of ancestors) next.add(id);
      }
    }
    return next;
  }, [expanded, root.id, primarySelectedId, index]);

  // Smoothly scroll the selected row into view when selected from treemap or search
  useEffect(() => {
    if (primarySelectedId === null) return;
    const timer = window.setTimeout(() => {
      const el = rowRefs.current.get(primarySelectedId);
      el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 30);
    return () => window.clearTimeout(timer);
  }, [primarySelectedId]);

  const parsedQuery = useMemo(() => parseSearchQuery(searchText), [searchText]);
  const hasFiltering = Boolean(
    activeFilter.category ||
      activeFilter.ext ||
      parsedQuery.text ||
      parsedQuery.extFilter ||
      parsedQuery.minBytes !== undefined ||
      parsedQuery.maxBytes !== undefined,
  );

  const rows = useMemo<FlatRow[]>(() => {
    const out: FlatRow[] = [];

    function appendChildren(dir: DiskNode, depth: number): void {
      if (!dir.children || dir.children.length === 0) return;
      const sorted = sortNodes(dir.children, sortKey, sortDir);
      const limit = expandedLimits.get(dir.id) ?? DEFAULT_PAGE;
      const visible = sorted.slice(0, limit);
      const parentSize = Math.max(1, dir.size);

      for (const child of visible) {
        out.push({
          kind: 'node',
          key: `n-${child.id}`,
          depth,
          node: child,
          parentSize,
          parentId: dir.id,
        });
        if (child.isDir && effectiveExpanded.has(child.id)) {
          appendChildren(child, depth + 1);
        }
      }

      if (sorted.length > visible.length) {
        out.push({
          kind: 'more',
          key: `more-${dir.id}`,
          depth,
          parentSize,
          parentId: dir.id,
          remaining: sorted.length - visible.length,
        });
      }
    }

    appendChildren(root, 0);
    return out;
  }, [root, effectiveExpanded, expandedLimits, sortKey, sortDir]);

  function toggleExpand(id: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (effectiveExpanded.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'name' ? 'asc' : 'desc');
    }
  }

  function renderSortIcon(key: SortKey) {
    if (sortKey !== key) return null;
    return sortDir === 'desc' ? <ArrowDown size={11} /> : <ArrowUp size={11} />;
  }

  return (
    <div className="tree-pane glass-panel" role="tree" aria-label="Folder hierarchy">
      <div className="tree-header-row" role="row">
        <button
          className={`sort-col ${sortKey === 'name' ? 'active' : ''}`}
          onClick={() => handleSort('name')}
        >
          Name {renderSortIcon('name')}
        </button>
        <button
          className={`sort-col right ${sortKey === 'size' ? 'active' : ''}`}
          onClick={() => handleSort('size')}
        >
          Size {renderSortIcon('size')}
        </button>
        <button
          className={`sort-col right ${sortKey === 'percent' ? 'active' : ''}`}
          onClick={() => handleSort('percent')}
        >
          Share {renderSortIcon('percent')}
        </button>
        <button
          className={`sort-col right ${sortKey === 'files' ? 'active' : ''}`}
          onClick={() => handleSort('files')}
        >
          Files {renderSortIcon('files')}
        </button>
        <button
          className={`sort-col right hide-md ${sortKey === 'folders' ? 'active' : ''}`}
          onClick={() => handleSort('folders')}
        >
          Folders {renderSortIcon('folders')}
        </button>
        <button
          className={`sort-col right hide-md ${sortKey === 'modified' ? 'active' : ''}`}
          onClick={() => handleSort('modified')}
        >
          Modified {renderSortIcon('modified')}
        </button>
      </div>

      <div className="tree-body">
        {rows.map((row) => {
          if (row.kind === 'more') {
            return (
              <button
                key={row.key}
                className="tree-show-more"
                style={{ paddingLeft: 10 + row.depth * 18 + 22 }}
                onClick={() =>
                  setExpandedLimits((prev) => {
                    const next = new Map(prev);
                    next.set(row.parentId, (prev.get(row.parentId) ?? DEFAULT_PAGE) + 40);
                    return next;
                  })
                }
              >
                Show {row.remaining} more item{row.remaining === 1 ? '' : 's'}…
              </button>
            );
          }

          const node = row.node!;
          const isExp = effectiveExpanded.has(node.id);
          const isSel = selectedIds.has(node.id);
          const isHov = node.id === hoveredId;
          const pct = Math.min(100, (node.size / row.parentSize) * 100);
          const matched = !hasFiltering || nodeMatchesFilter(node, activeFilter, parsedQuery);
          const accentBar = node.isDir ? 'var(--accent)' : CATEGORY_META[node.category].cssVar;

          return (
            <div
              key={row.key}
              ref={(el) => {
                if (el) rowRefs.current.set(node.id, el);
                else rowRefs.current.delete(node.id);
              }}
              role="treeitem"
              aria-expanded={node.isDir ? isExp : undefined}
              aria-selected={isSel}
              className={`tree-row ${node.isDir ? 'dir' : ''} ${isSel ? 'selected' : ''} ${isHov ? 'hovered' : ''} ${matched ? '' : 'dimmed'}`}
              onClick={(e) => onSelect(node.id, e.ctrlKey || e.metaKey)}
              onDoubleClick={() => node.isDir && onZoom(node)}
              onMouseEnter={() => onHover(node.id)}
              onMouseLeave={() => onHover(null)}
              onContextMenu={(e) => {
                e.preventDefault();
                if (!selectedIds.has(node.id)) onSelect(node.id, false);
                onContextMenu(e.clientX, e.clientY, node);
              }}
            >
              <div className="tree-name-cell" style={{ paddingLeft: row.depth * 18 }}>
                {node.isDir && node.children && node.children.length > 0 ? (
                  <button
                    className={`tree-chevron ${isExp ? 'expanded' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleExpand(node.id);
                    }}
                    aria-label={isExp ? 'Collapse folder' : 'Expand folder'}
                  >
                    <ChevronRight size={13} />
                  </button>
                ) : (
                  <span className="tree-chevron-spacer" />
                )}

                {node.isDir ? (
                  isExp ? (
                    <FolderOpen
                      size={14}
                      style={{ color: 'var(--accent)', flexShrink: 0 }}
                      strokeWidth={1.9}
                    />
                  ) : (
                    <Folder
                      size={14}
                      style={{ color: 'var(--accent)', flexShrink: 0 }}
                      strokeWidth={1.9}
                    />
                  )
                ) : (
                  <FileIcon
                    size={13.5}
                    style={{ color: CATEGORY_META[node.category].cssVar, flexShrink: 0 }}
                    strokeWidth={1.9}
                  />
                )}

                <span className="tree-node-label" title={node.name}>
                  {node.name}
                </span>
              </div>

              <div className="tree-size-cell">
                <div className="inline-bar-track">
                  <div
                    className="inline-bar-fill"
                    style={{ width: `${Math.max(2, pct)}%`, background: accentBar }}
                  />
                </div>
                <span className="tree-size-text mono">{formatBytes(node.size)}</span>
              </div>

              <div className="tree-num-cell mono">{pct.toFixed(1)}%</div>
              <div className="tree-num-cell mono">
                {node.isDir ? formatCompactCount(node.files) : '1'}
              </div>
              <div className="tree-num-cell mono hide-md">
                {node.isDir ? formatCompactCount(node.folders) : '—'}
              </div>
              <div className="tree-num-cell hide-md">{formatRelativeDate(node.modified)}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
