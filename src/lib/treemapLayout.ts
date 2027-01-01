import type { DiskNode, TreemapRect } from '../types/disk';

interface LayoutItem {
  node: DiskNode;
  area: number;
}

/**
 * Bruls, Huizing & van Wijk squarified treemap subdivision.
 * Produces low-aspect-ratio tiles that look calm and readable at every zoom level.
 */
function squarify(
  items: LayoutItem[],
  x: number,
  y: number,
  w: number,
  h: number,
  out: Array<{ node: DiskNode; x: number; y: number; w: number; h: number }>,
): void {
  if (items.length === 0 || w <= 0 || h <= 0) return;

  let remaining = items.slice();
  let rx = x;
  let ry = y;
  let rw = w;
  let rh = h;

  while (remaining.length > 0 && rw > 0.5 && rh > 0.5) {
    const horizontal = rw >= rh; // split along short side
    const side = horizontal ? rh : rw;
    const row: LayoutItem[] = [];
    let rowSum = 0;
    let bestWorst = Infinity;

    while (remaining.length > 0) {
      const next = remaining[0];
      const testSum = rowSum + next.area;
      const worst = worstAspect(row, next.area, testSum, side);
      if (row.length === 0 || worst <= bestWorst) {
        row.push(next);
        rowSum = testSum;
        bestWorst = worst;
        remaining.shift();
      } else {
        break;
      }
    }

    const totalRemainingArea = remaining.reduce((acc, it) => acc + it.area, rowSum);
    const ratio = totalRemainingArea > 0 ? rowSum / totalRemainingArea : 1;

    if (horizontal) {
      const colW = Math.max(0, rw * ratio);
      let cy = ry;
      for (const item of row) {
        const ih = rowSum > 0 ? rh * (item.area / rowSum) : 0;
        out.push({ node: item.node, x: rx, y: cy, w: colW, h: ih });
        cy += ih;
      }
      rx += colW;
      rw -= colW;
    } else {
      const rowH = Math.max(0, rh * ratio);
      let cx = rx;
      for (const item of row) {
        const iw = rowSum > 0 ? rw * (item.area / rowSum) : 0;
        out.push({ node: item.node, x: cx, y: ry, w: iw, h: rowH });
        cx += iw;
      }
      ry += rowH;
      rh -= rowH;
    }
  }
}

function worstAspect(row: LayoutItem[], nextArea: number, sum: number, side: number): number {
  if (side <= 0 || sum <= 0) return Infinity;
  const s2 = side * side;
  const sum2 = sum * sum;
  let maxA = nextArea;
  let minA = nextArea;
  for (let i = 0; i < row.length; i++) {
    const a = row[i].area;
    if (a > maxA) maxA = a;
    if (a < minA) minA = a;
  }
  if (minA <= 0) return Infinity;
  return Math.max((s2 * maxA) / sum2, sum2 / (s2 * minA));
}

export interface ComputeTreemapOptions {
  maxDepth?: number;
  minTileArea?: number;
  rootPadding?: number;
  groupGap?: number;
}

/**
 * Compute a nested, padded squarified treemap ready for crisp rounded-rect canvas rendering.
 * Top-level folders appear as sleek translucent group frames with crisp header labels.
 */
export function computeTreemapLayout(
  root: DiskNode,
  width: number,
  height: number,
  options: ComputeTreemapOptions = {},
): TreemapRect[] {
  const {
    maxDepth = 3,
    minTileArea = 180,
    rootPadding = 6,
    groupGap = 4,
  } = options;

  const rects: TreemapRect[] = [];

  function layoutDir(
    node: DiskNode,
    x: number,
    y: number,
    w: number,
    h: number,
    depth: number,
  ): void {
    const children = (node.children ?? []).filter((c) => c.size > 0);
    if (children.length === 0 || w < 10 || h < 10) return;

    const totalSize = children.reduce((s, c) => s + c.size, 0);
    if (totalSize <= 0) return;

    const area = w * h;
    const sortedItems: LayoutItem[] = children
      .map((child) => ({
        node: child,
        area: (child.size / totalSize) * area,
      }))
      .sort((a, b) => b.area - a.area);

    // Aggregate sub-pixel tiny tail items into one proportional cluster tile so folders
    // like WinSxS or node_modules fill their true footprint instead of leaving a blank hole.
    const tinyAreaFloor = depth === 0 ? 48 : 30;
    const splitIdx = sortedItems.findIndex((it) => it.area < tinyAreaFloor);
    let items: LayoutItem[] = sortedItems;
    const aggregateIds = new Map<number, number>(); // synthetic id -> entry count

    if (splitIdx !== -1 && sortedItems.length - splitIdx >= 2) {
      const tail = sortedItems.slice(splitIdx);
      let aggSize = 0;
      let aggAlloc = 0;
      let aggFiles = 0;
      let aggFolders = 0;
      let aggMod = 0;
      let aggArea = 0;
      const catWeights = new Map<DiskNode['category'], number>();

      for (const it of tail) {
        aggSize += it.node.size;
        aggAlloc += it.node.allocated;
        aggFiles += it.node.files;
        aggFolders += it.node.isDir ? it.node.folders + 1 : 0;
        if (it.node.modified > aggMod) aggMod = it.node.modified;
        aggArea += it.area;
        catWeights.set(it.node.category, (catWeights.get(it.node.category) ?? 0) + it.node.size);
      }

      let dominant: DiskNode['category'] = 'other';
      let bestW = 0;
      for (const [cat, wt] of catWeights.entries()) {
        if (wt > bestW) {
          bestW = wt;
          dominant = cat;
        }
      }

      const syntheticId = -(Math.abs(node.id) * 16 + depth + 1);
      aggregateIds.set(syntheticId, tail.length);
      const aggNode: DiskNode = {
        id: syntheticId,
        name: `${tail.length.toLocaleString('en-US')} smaller items`,
        isDir: true,
        size: aggSize,
        allocated: aggAlloc,
        files: aggFiles,
        folders: aggFolders,
        modified: aggMod,
        category: dominant,
      };
      items = [...sortedItems.slice(0, splitIdx), { node: aggNode, area: aggArea }];
    }

    const placed: Array<{ node: DiskNode; x: number; y: number; w: number; h: number }> = [];
    squarify(items, x, y, w, h, placed);

    for (const p of placed) {
      const isAgg = aggregateIds.has(p.node.id);
      const baseGap = depth === 0 ? groupGap : 2.5;
      const minDim = Math.min(p.w, p.h);
      const gap = minDim >= 14 ? baseGap : minDim >= 7 ? 1.2 : minDim >= 3 ? 0.5 : 0;
      const gx = p.x + gap * 0.5;
      const gy = p.y + gap * 0.5;
      const gw = Math.max(0, p.w - gap);
      const gh = Math.max(0, p.h - gap);

      if (gw < 1 || gh < 1) continue;

      const hasExpandableChildren =
        !isAgg &&
        p.node.isDir &&
        Boolean(p.node.children && p.node.children.length > 0) &&
        depth < maxDepth - 1 &&
        gw >= 58 &&
        gh >= 46 &&
        gw * gh >= minTileArea * 4;

      if (hasExpandableChildren) {
        const headerHeight = depth === 0 ? 20 : 16;
        const innerPad = depth === 0 ? 4 : 3;
        rects.push({
          node: p.node,
          x: gx,
          y: gy,
          w: gw,
          h: gh,
          depth,
          isGroup: true,
          headerHeight,
          parentId: node.id,
          parentSize: node.size || totalSize,
        });
        layoutDir(
          p.node,
          gx + innerPad,
          gy + headerHeight,
          gw - innerPad * 2,
          gh - headerHeight - innerPad,
          depth + 1,
        );
      } else {
        rects.push({
          node: p.node,
          x: gx,
          y: gy,
          w: gw,
          h: gh,
          depth,
          isGroup: false,
          isAggregate: isAgg,
          aggregateCount: isAgg ? aggregateIds.get(p.node.id) : undefined,
          headerHeight: 0,
          parentId: node.id,
          parentSize: node.size || totalSize,
        });
      }
    }
  }

  layoutDir(
    root,
    rootPadding,
    rootPadding,
    Math.max(0, width - rootPadding * 2),
    Math.max(0, height - rootPadding * 2),
    0,
  );

  return rects;
}
