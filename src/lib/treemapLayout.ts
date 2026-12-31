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
    const items: LayoutItem[] = children
      .map((child) => ({
        node: child,
        area: (child.size / totalSize) * area,
      }))
      .sort((a, b) => b.area - a.area);

    const placed: Array<{ node: DiskNode; x: number; y: number; w: number; h: number }> = [];
    squarify(items, x, y, w, h, placed);

    for (const p of placed) {
      const gap = depth === 0 ? groupGap : 2.5;
      const gx = p.x + gap * 0.5;
      const gy = p.y + gap * 0.5;
      const gw = Math.max(0, p.w - gap);
      const gh = Math.max(0, p.h - gap);

      if (gw < 2.5 || gh < 2.5 || gw * gh < 9) continue;

      const hasExpandableChildren =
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
