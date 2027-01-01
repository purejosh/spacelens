import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type {
  ActiveFilter,
  DiskNode,
  ScanProgress,
  ThemeMode,
  TreemapRect,
} from '../types/disk';
import {
  CATEGORY_META,
  formatBytes,
  formatCount,
  formatRelativeDate,
  getTilePalette,
} from '../lib/categories';
import { computeTreemapLayout } from '../lib/treemapLayout';
import { nodeMatchesFilter, parseSearchQuery, type TreeIndex } from '../lib/treeUtils';

interface TreemapProps {
  root: DiskNode;
  driveTotalBytes: number;
  index: TreeIndex;
  theme: ThemeMode;
  accentHex: string | null;
  selectedIds: Set<number>;
  hoveredId: number | null;
  activeFilter: ActiveFilter;
  searchText: string;
  isScanning: boolean;
  scanProgress: ScanProgress | null;
  zoomTrigger: number;
  onSelect: (id: number, additive?: boolean) => void;
  onHover: (id: number | null) => void;
  onZoom: (node: DiskNode) => void;
  onContextMenu: (x: number, y: number, node: DiskNode) => void;
  onCancelScan: () => void;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, rad);
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 8) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid) + '…').width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? text.slice(0, lo) + '…' : '';
}

export function Treemap({
  root,
  driveTotalBytes,
  index,
  theme,
  accentHex,
  selectedIds,
  hoveredId,
  activeFilter,
  searchText,
  isScanning,
  scanProgress,
  zoomTrigger,
  onSelect,
  onHover,
  onZoom,
  onContextMenu,
  onCancelScan,
}: TreemapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [pointer, setPointer] = useState<{ x: number; y: number; rect: TreemapRect } | null>(null);

  // Observe container resize smoothly
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      if (!cr) return;
      setSize({ w: Math.floor(cr.width), h: Math.floor(cr.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const parsedQuery = useMemo(() => parseSearchQuery(searchText), [searchText]);
  const hasFiltering = Boolean(
    activeFilter.category ||
      activeFilter.ext ||
      parsedQuery.text ||
      parsedQuery.extFilter ||
      parsedQuery.minBytes !== undefined ||
      parsedQuery.maxBytes !== undefined,
  );

  const rects = useMemo(() => {
    if (size.w < 40 || size.h < 40) return [];
    return computeTreemapLayout(root, size.w, size.h, {
      maxDepth: 4,
      minTileArea: 120,
      rootPadding: 7,
      groupGap: 5,
    });
  }, [root, size.w, size.h]);

  // Precompute match status for instant dimming when filtering/searching
  const matchMap = useMemo(() => {
    if (!hasFiltering) return null;
    const m = new Map<number, boolean>();
    for (const r of rects) {
      m.set(r.node.id, nodeMatchesFilter(r.node, activeFilter, parsedQuery));
    }
    return m;
  }, [rects, hasFiltering, activeFilter, parsedQuery]);

  // Paint crisp HiDPI rounded glass cushion treemap
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.w <= 0 || size.h <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.floor(size.w * dpr);
    canvas.height = Math.floor(size.h * dpr);
    canvas.style.width = `${size.w}px`;
    canvas.style.height = `${size.h}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);

    const isLight = theme === 'light';
    const isCyber = theme === 'cyberpunk';
    const groupBg = isCyber
      ? 'rgba(0, 240, 255, 0.035)'
      : isLight
        ? 'rgba(255, 255, 255, 0.58)'
        : 'rgba(255, 255, 255, 0.042)';
    const groupBorder = isCyber
      ? 'rgba(0, 240, 255, 0.24)'
      : isLight
        ? 'rgba(15, 23, 42, 0.085)'
        : 'rgba(255, 255, 255, 0.09)';
    const groupHeaderColor = isCyber
      ? 'rgba(252, 238, 10, 0.92)'
      : isLight
        ? 'rgba(15, 23, 42, 0.72)'
        : 'rgba(226, 232, 240, 0.78)';
    const groupSubColor = isCyber
      ? 'rgba(0, 240, 255, 0.72)'
      : isLight
        ? 'rgba(15, 23, 42, 0.44)'
        : 'rgba(148, 163, 184, 0.62)';
    const computedAccent = getComputedStyle(document.documentElement)
      .getPropertyValue('--accent')
      .trim();
    const accentColor = computedAccent || (isCyber ? '#fcee0a' : isLight ? '#2563eb' : '#60a5fa');

    // Draw group containers first (by depth), then leaf tiles
    for (const r of rects) {
      const matched = matchMap ? (matchMap.get(r.node.id) ?? false) : true;
      const isHovered = r.node.id === hoveredId;
      const isSelected = selectedIds.has(r.node.id);

      if (r.isGroup) {
        const radius = isCyber ? 2.5 : r.depth === 0 ? 10 : 7;
        ctx.save();
        ctx.globalAlpha = matched ? 1 : 0.3;

        drawRoundedRect(ctx, r.x, r.y, r.w, r.h, radius);
        ctx.fillStyle = groupBg;
        ctx.fill();
        ctx.lineWidth = isSelected ? 2 : isHovered ? 1.5 : 1;
        ctx.strokeStyle = isSelected || isHovered ? accentColor : groupBorder;
        ctx.stroke();

        // Folder header label
        if (r.w >= 54) {
          const padX = r.depth === 0 ? 7 : 5;
          const fontSize = r.depth === 0 ? 11 : 10;
          ctx.font = `600 ${fontSize}px Inter, -apple-system, sans-serif`;
          ctx.textBaseline = 'middle';
          const sizeStr = formatBytes(r.node.size);
          const sizeW = r.w >= 135 ? ctx.measureText(sizeStr).width + 8 : 0;
          const name = fitText(ctx, r.node.name, r.w - padX * 2 - sizeW);
          if (name) {
            ctx.fillStyle = groupHeaderColor;
            ctx.fillText(name, r.x + padX, r.y + r.headerHeight / 2 + 0.5);
          }
          if (sizeW > 0) {
            ctx.font = `500 ${fontSize - 0.5}px "JetBrains Mono", monospace`;
            ctx.fillStyle = groupSubColor;
            ctx.textAlign = 'right';
            ctx.fillText(sizeStr, r.x + r.w - padX, r.y + r.headerHeight / 2 + 0.5);
            ctx.textAlign = 'left';
          }
        }
        ctx.restore();
        continue;
      }

      // Leaf tile — soft frosted cushion aesthetic (angular HUD tiles in Cyberpunk mode)
      const pal = getTilePalette(r.node.category, theme, r.node.id);
      const radius = isCyber
        ? Math.min(2.5, Math.min(r.w, r.h) * 0.1)
        : Math.min(8, Math.max(2.5, Math.min(r.w, r.h) * 0.16));

      ctx.save();
      ctx.globalAlpha = matched ? 1 : 0.18;

      // Subtle vertical cushion gradient
      const grad = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
      grad.addColorStop(0, pal.top);
      grad.addColorStop(1, pal.bottom);

      drawRoundedRect(ctx, r.x, r.y, r.w, r.h, radius);
      ctx.fillStyle = grad;
      ctx.fill();

      // Delicate inner specular sheen at the top edge
      if (r.h >= 12 && r.w >= 12) {
        const sheen = ctx.createLinearGradient(r.x, r.y, r.x, r.y + Math.min(18, r.h * 0.45));
        sheen.addColorStop(0, isLight ? 'rgba(255,255,255,0.42)' : 'rgba(255,255,255,0.16)');
        sheen.addColorStop(1, 'rgba(255,255,255,0)');
        drawRoundedRect(ctx, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, Math.max(1, radius - 0.5));
        ctx.fillStyle = sheen;
        ctx.fill();
      }

      // Subtle diagonal stipple pattern on aggregated "N smaller items" cluster tiles
      if (r.isAggregate && r.w >= 10 && r.h >= 10) {
        ctx.save();
        drawRoundedRect(ctx, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, Math.max(1, radius - 0.5));
        ctx.clip();
        ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.085)' : 'rgba(255, 255, 255, 0.09)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        const step = 7;
        for (let sx = -r.h; sx < r.w + r.h; sx += step) {
          ctx.moveTo(r.x + sx, r.y + r.h);
          ctx.lineTo(r.x + sx + r.h, r.y);
        }
        ctx.stroke();
        ctx.restore();
      }

      // Crisp border
      drawRoundedRect(ctx, r.x + 0.5, r.y + 0.5, Math.max(0, r.w - 1), Math.max(0, r.h - 1), radius);
      ctx.lineWidth = isSelected ? 2 : isHovered ? 1.6 : 0.9;
      ctx.strokeStyle = isSelected
        ? accentColor
        : isHovered
          ? isLight
            ? 'rgba(15, 23, 42, 0.58)'
            : 'rgba(255, 255, 255, 0.72)'
          : pal.border;
      ctx.stroke();

      // Subtle bright overlay on hover
      if (isHovered && matched) {
        drawRoundedRect(ctx, r.x, r.y, r.w, r.h, radius);
        ctx.fillStyle = isLight ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.1)';
        ctx.fill();
      }

      // Crisp label inside roomy tiles
      if (r.w >= 34 && r.h >= 22) {
        const padX = r.w < 54 ? 5 : 7;
        const padY = 5.5;
        ctx.beginPath();
        ctx.rect(r.x + 1.5, r.y + 1.5, Math.max(0, r.w - 3), Math.max(0, r.h - 3));
        ctx.clip();

        const isRoomy = r.w >= 110 && r.h >= 54;
        ctx.font = `600 ${isRoomy ? 12 : r.w < 52 ? 9.5 : 10.5}px Inter, -apple-system, sans-serif`;
        ctx.fillStyle = pal.text;
        ctx.textBaseline = 'top';
        const label = fitText(ctx, r.node.name, r.w - padX * 2);
        if (label) {
          ctx.fillText(label, r.x + padX, r.y + padY);
        }

        if (r.h >= 38 && r.w >= 46) {
          ctx.font = `500 ${r.w >= 110 ? 10.5 : 9.2}px "JetBrains Mono", monospace`;
          ctx.fillStyle = pal.subtext;
          const sizeLabel = fitText(ctx, formatBytes(r.node.size), r.w - padX * 2);
          ctx.fillText(sizeLabel, r.x + padX, r.y + padY + (isRoomy ? 16 : 13.5));
        }

        if (r.h >= 68 && r.w >= 96) {
          ctx.font = '500 9.5px Inter, sans-serif';
          ctx.fillStyle = pal.subtext;
          ctx.textBaseline = 'bottom';
          const footerLabel = r.node.isDir
            ? `${r.node.files.toLocaleString('en-US')} files`
            : r.node.ext
              ? `.${r.node.ext}`
              : '';
          if (footerLabel) {
            ctx.fillText(fitText(ctx, footerLabel, r.w - padX * 2), r.x + padX, r.y + r.h - padY);
          }
          ctx.textBaseline = 'top';
        }
      }

      ctx.restore();
    }
  }, [rects, size.w, size.h, theme, accentHex, hoveredId, selectedIds, matchMap]);

  function hitTest(clientX: number, clientY: number): TreemapRect | null {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const bounds = canvas.getBoundingClientRect();
    const mx = clientX - bounds.left;
    const my = clientY - bounds.top;

    // Reverse scan so deepest leaf tiles win over enclosing folder groups
    for (let i = rects.length - 1; i >= 0; i--) {
      const r = rects[i];
      if (mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h) {
        return r;
      }
    }
    return null;
  }

  function handleMouseMove(e: React.MouseEvent<HTMLCanvasElement>) {
    const hit = hitTest(e.clientX, e.clientY);
    if (hit) {
      onHover(hit.node.id);
      setPointer({ x: e.clientX, y: e.clientY, rect: hit });
    } else {
      onHover(null);
      setPointer(null);
    }
  }

  function handleMouseLeave() {
    onHover(null);
    setPointer(null);
  }

  function handleClick(e: React.MouseEvent<HTMLCanvasElement>) {
    const hit = hitTest(e.clientX, e.clientY);
    if (!hit) return;
    if (hit.isAggregate) {
      onSelect(hit.parentId, false);
    } else {
      onSelect(hit.node.id, e.ctrlKey || e.metaKey);
    }
  }

  function handleDoubleClick(e: React.MouseEvent<HTMLCanvasElement>) {
    const hit = hitTest(e.clientX, e.clientY);
    if (!hit) return;
    if (hit.isAggregate) {
      const parent = index.byId.get(hit.parentId);
      if (parent && parent.id !== root.id) onZoom(parent);
    } else if (hit.node.isDir) {
      onZoom(hit.node);
    } else {
      const parentId = index.parentById.get(hit.node.id);
      const parent = parentId !== undefined ? index.byId.get(parentId) : undefined;
      if (parent && parent.id !== root.id) onZoom(parent);
    }
  }

  function handleContextMenu(e: React.MouseEvent<HTMLCanvasElement>) {
    e.preventDefault();
    const hit = hitTest(e.clientX, e.clientY);
    if (!hit) return;
    if (hit.isAggregate) {
      const parent = index.byId.get(hit.parentId);
      if (parent) {
        onSelect(parent.id, false);
        onContextMenu(e.clientX, e.clientY, parent);
      }
      return;
    }
    if (!selectedIds.has(hit.node.id)) {
      onSelect(hit.node.id, false);
    }
    onContextMenu(e.clientX, e.clientY, hit.node);
  }

  const tooltip = pointer?.rect;
  const tooltipPath = tooltip
    ? tooltip.isAggregate
      ? `${index.pathById.get(tooltip.parentId) ?? root.name} (grouped smaller items)`
      : (index.pathById.get(tooltip.node.id) ?? tooltip.node.name)
    : '';
  const tooltipLeft = pointer
    ? Math.min(window.innerWidth - 336, pointer.x + 16)
    : 0;
  const tooltipTop = pointer
    ? Math.min(window.innerHeight - 196, Math.max(12, pointer.y + 16))
    : 0;

  const hasPartialContent = (root.children?.length ?? 0) > 0;

  return (
    <div className="treemap-stage" ref={containerRef}>
      <canvas
        key={`${zoomTrigger}-${root.id}`}
        ref={canvasRef}
        id="spacelens-treemap-canvas"
        className="treemap-canvas zoom-anim"
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
        aria-label="Interactive disk space treemap"
      />

      {isScanning && !hasPartialContent && (
        <div className="skeleton-grid" aria-hidden="true">
          <div className="skeleton-tile" />
          <div className="skeleton-tile" />
          <div className="skeleton-tile" />
          <div className="skeleton-tile" />
          <div className="skeleton-tile" />
        </div>
      )}

      {isScanning && (
        <div className="treemap-streaming-badge" role="status" aria-live="polite">
          <Loader2 size={13} className="spin" />
          <span>{scanProgress?.phase ?? 'Scanning…'}</span>
          <span className="mono">{formatCount(scanProgress?.recordsScanned ?? 0)}</span>
          <button className="scan-cancel-inline" onClick={onCancelScan}>
            Cancel
          </button>
        </div>
      )}

      {tooltip && (
        <div
          className="treemap-tooltip"
          style={{ left: tooltipLeft, top: tooltipTop }}
          role="tooltip"
        >
          <div className="tooltip-top">
            <span
              className="cat-dot"
              style={{
                background: tooltip.node.isDir
                  ? 'var(--accent)'
                  : CATEGORY_META[tooltip.node.category].cssVar,
              }}
            />
            <span className="tooltip-name">{tooltip.node.name}</span>
          </div>
          <div className="tooltip-path mono">{tooltipPath}</div>
          <div className="tooltip-grid">
            <span className="tooltip-key">Size</span>
            <span className="tooltip-val mono">{formatBytes(tooltip.node.size)}</span>
            <span className="tooltip-key">% of parent</span>
            <span className="tooltip-val mono">
              {((tooltip.node.size / Math.max(1, tooltip.parentSize)) * 100).toFixed(1)}%
            </span>
            {driveTotalBytes > 0 && (
              <>
                <span className="tooltip-key">% of drive</span>
                <span className="tooltip-val mono">
                  {((tooltip.node.size / driveTotalBytes) * 100).toFixed(2)}%
                </span>
              </>
            )}
            {tooltip.node.isDir ? (
              <>
                <span className="tooltip-key">Contents</span>
                <span className="tooltip-val mono">
                  {formatCount(tooltip.node.files)} files · {formatCount(tooltip.node.folders)} dirs
                </span>
              </>
            ) : (
              <>
                <span className="tooltip-key">Category</span>
                <span className="tooltip-val">{CATEGORY_META[tooltip.node.category].label}</span>
              </>
            )}
            <span className="tooltip-key">Modified</span>
            <span className="tooltip-val">{formatRelativeDate(tooltip.node.modified)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
