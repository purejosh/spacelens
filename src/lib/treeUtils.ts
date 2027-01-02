import type {
  ActiveFilter,
  DiskNode,
  ExtensionStat,
  FileCategory,
  FlatFileEntry,
  SortDir,
  SortKey,
} from '../types/disk';
import { CATEGORY_ORDER } from './categories';

export interface TreeIndex {
  byId: Map<number, DiskNode>;
  parentById: Map<number, number>;
  pathById: Map<number, string>;
}

export function buildTreeIndex(root: DiskNode): TreeIndex {
  const byId = new Map<number, DiskNode>();
  const parentById = new Map<number, number>();
  const pathById = new Map<number, string>();

  function visit(node: DiskNode, parentId: number | null, path: string): void {
    byId.set(node.id, node);
    if (parentId !== null) parentById.set(node.id, parentId);
    pathById.set(node.id, path);

    if (node.children) {
      const sep = path.endsWith('\\') || path.endsWith('/') ? '' : '\\';
      for (const child of node.children) {
        visit(child, node.id, `${path}${sep}${child.name}`);
      }
    }
  }

  visit(root, null, root.name);
  return { byId, parentById, pathById };
}

export function getBreadcrumbs(nodeId: number, index: TreeIndex): DiskNode[] {
  const chain: DiskNode[] = [];
  let cur: number | undefined = nodeId;
  const seen = new Set<number>();
  while (cur !== undefined && !seen.has(cur)) {
    seen.add(cur);
    const node = index.byId.get(cur);
    if (node) chain.push(node);
    cur = index.parentById.get(cur);
  }
  return chain.reverse();
}

export function sortNodes(nodes: DiskNode[], key: SortKey, dir: SortDir): DiskNode[] {
  const mul = dir === 'asc' ? 1 : -1;
  return nodes.slice().sort((a, b) => {
    switch (key) {
      case 'name':
        return a.name.localeCompare(b.name, undefined, { numeric: true }) * mul;
      case 'size':
      case 'percent':
        return (a.size - b.size) * mul;
      case 'files':
        return (a.files - b.files) * mul;
      case 'folders':
        return (a.folders - b.folders) * mul;
      case 'modified':
        return (a.modified - b.modified) * mul;
    }
  });
}

export function parseSearchQuery(raw: string): {
  text: string;
  extFilter?: string;
  minBytes?: number;
  maxBytes?: number;
  glob?: RegExp;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { text: '' };

  let extFilter: string | undefined;
  let minBytes: number | undefined;
  let maxBytes: number | undefined;
  const tokens: string[] = [];

  for (const part of trimmed.split(/\s+/)) {
    const sizeMatch = part.match(/^([><]=?)\s*(\d+(?:\.\d+)?)\s*(b|kb|mb|gb|tb)?$/i);
    if (sizeMatch) {
      const op = sizeMatch[1];
      const num = parseFloat(sizeMatch[2]);
      const unit = (sizeMatch[3] ?? 'mb').toLowerCase();
      const mult =
        unit === 'tb'
          ? 1024 ** 4
          : unit === 'gb'
            ? 1024 ** 3
            : unit === 'mb'
              ? 1024 ** 2
              : unit === 'kb'
                ? 1024
                : 1;
      const bytes = num * mult;
      if (op.startsWith('>')) minBytes = bytes;
      else maxBytes = bytes;
      continue;
    }

    const extMatch = part.match(/^ext:\.?([a-z0-9_-]+)$/i);
    if (extMatch) {
      extFilter = extMatch[1].toLowerCase();
      continue;
    }

    tokens.push(part);
  }

  const text = tokens.join(' ').toLowerCase();
  let glob: RegExp | undefined;
  if (text.includes('*') || text.includes('?')) {
    const escaped = text
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.');
    glob = new RegExp(escaped, 'i');
  }

  return { text, extFilter, minBytes, maxBytes, glob };
}

export function hasActiveQuery(query: ReturnType<typeof parseSearchQuery>): boolean {
  return Boolean(
    query.text || query.extFilter || query.minBytes !== undefined || query.maxBytes !== undefined,
  );
}

export interface SearchResultsState {
  hasFiltering: boolean;
  hasQuery: boolean;
  matchedIds: Set<number>;
  matchingFiles: FlatFileEntry[];
  matchedBytes: number;
  matchedCount: number;
  extensions: ExtensionStat[];
  categories: Array<{ category: FileCategory; size: number; count: number; percent: number }>;
}

/**
 * Single O(N) post-order pass computing matching node IDs (files + ancestor dirs),
 * matching file list, and filtered category/extension breakdowns in one sweep.
 * Eliminates repeated recursive subtree scans when narrowing queries down to 0 matches.
 */
export function computeSearchResults(
  root: DiskNode,
  filter: ActiveFilter,
  query: ReturnType<typeof parseSearchQuery>,
): SearchResultsState {
  const hasFilter = Boolean(filter.category || filter.ext);
  const hasQuery = hasActiveQuery(query);
  const hasFiltering = hasFilter || hasQuery;

  const matchedIds = new Set<number>();
  const matchingFiles: FlatFileEntry[] = [];
  const extMap = new Map<string, { category: FileCategory; size: number; allocated: number; count: number }>();
  const catMap = new Map<FileCategory, { size: number; count: number }>();
  let matchedBytes = 0;
  let matchedCount = 0;

  if (!hasFiltering) {
    return {
      hasFiltering: false,
      hasQuery: false,
      matchedIds,
      matchingFiles,
      matchedBytes: 0,
      matchedCount: 0,
      extensions: [],
      categories: [],
    };
  }

  function fileMatches(node: DiskNode): boolean {
    if (filter.category && node.category !== filter.category) return false;
    if (filter.ext && (node.ext ?? '(no ext)') !== filter.ext) return false;
    if (query.extFilter && (node.ext ?? '') !== query.extFilter) return false;
    if (query.minBytes !== undefined && node.size < query.minBytes) return false;
    if (query.maxBytes !== undefined && node.size > query.maxBytes) return false;
    if (query.glob) return query.glob.test(node.name);
    if (query.text) return node.name.toLowerCase().includes(query.text);
    return true;
  }

  function walk(node: DiskNode, path: string): boolean {
    if (!node.isDir) {
      if (!fileMatches(node)) return false;
      matchedIds.add(node.id);
      matchedBytes += node.size;
      matchedCount += 1;

      const extKey = node.ext ?? '(no ext)';
      const existing = extMap.get(extKey);
      if (existing) {
        existing.size += node.size;
        existing.allocated += node.allocated;
        existing.count += 1;
      } else {
        extMap.set(extKey, {
          category: node.category,
          size: node.size,
          allocated: node.allocated,
          count: 1,
        });
      }

      const c = catMap.get(node.category);
      if (c) {
        c.size += node.size;
        c.count += 1;
      } else {
        catMap.set(node.category, { size: node.size, count: 1 });
      }

      matchingFiles.push({
        id: node.id,
        name: node.name,
        path,
        size: node.size,
        allocated: node.allocated,
        modified: node.modified,
        ext: extKey,
        category: node.category,
        isDir: false,
      });
      return true;
    }

    let anyChildMatched = false;
    if (node.children) {
      const sep = path.endsWith('\\') || path.endsWith('/') ? '' : '\\';
      for (const child of node.children) {
        if (walk(child, `${path}${sep}${child.name}`)) {
          anyChildMatched = true;
        }
      }
    }
    if (anyChildMatched) {
      matchedIds.add(node.id);
    }
    return anyChildMatched;
  }

  walk(root, root.name);
  const total = Math.max(1, matchedBytes);

  const extensions: ExtensionStat[] = Array.from(extMap.entries())
    .map(([ext, v]) => ({
      ext,
      category: v.category,
      size: v.size,
      allocated: v.allocated,
      count: v.count,
      percent: (v.size / total) * 100,
    }))
    .sort((a, b) => b.size - a.size);

  const categories = CATEGORY_ORDER.map((cat) => {
    const v = catMap.get(cat);
    return {
      category: cat,
      size: v?.size ?? 0,
      count: v?.count ?? 0,
      percent: ((v?.size ?? 0) / total) * 100,
    };
  })
    .filter((c) => c.size > 0)
    .sort((a, b) => b.size - a.size);

  matchingFiles.sort((a, b) => b.size - a.size);

  return {
    hasFiltering: true,
    hasQuery,
    matchedIds,
    matchingFiles,
    matchedBytes,
    matchedCount,
    extensions,
    categories,
  };
}

export function nodeMatchesFilter(
  node: DiskNode,
  filter: ActiveFilter,
  query: ReturnType<typeof parseSearchQuery>,
): boolean {
  const hasFilter = Boolean(filter.category || filter.ext);
  const hasQuery = hasActiveQuery(query);
  if (!hasFilter && !hasQuery) return true;

  if (!node.isDir) {
    if (filter.category && node.category !== filter.category) return false;
    if (filter.ext && (node.ext ?? '(no ext)') !== filter.ext) return false;
    if (query.extFilter && (node.ext ?? '') !== query.extFilter) return false;
    if (query.minBytes !== undefined && node.size < query.minBytes) return false;
    if (query.maxBytes !== undefined && node.size > query.maxBytes) return false;
    if (query.glob) return query.glob.test(node.name);
    if (query.text) return node.name.toLowerCase().includes(query.text);
    return true;
  }

  // Directories match if any descendant matches
  if (node.children) {
    for (const child of node.children) {
      if (nodeMatchesFilter(child, filter, query)) return true;
    }
  }
  return false;
}

export function computeSubtreeStats(root: DiskNode): {
  extensions: ExtensionStat[];
  categories: Array<{ category: FileCategory; size: number; count: number; percent: number }>;
  topFiles: FlatFileEntry[];
} {
  const extMap = new Map<string, { category: FileCategory; size: number; allocated: number; count: number }>();
  const catMap = new Map<FileCategory, { size: number; count: number }>();
  const files: FlatFileEntry[] = [];

  function walk(node: DiskNode, path: string): void {
    if (!node.isDir) {
      const extKey = node.ext ?? '(no ext)';
      const existing = extMap.get(extKey);
      if (existing) {
        existing.size += node.size;
        existing.allocated += node.allocated;
        existing.count += 1;
      } else {
        extMap.set(extKey, {
          category: node.category,
          size: node.size,
          allocated: node.allocated,
          count: 1,
        });
      }

      const c = catMap.get(node.category);
      if (c) {
        c.size += node.size;
        c.count += 1;
      } else {
        catMap.set(node.category, { size: node.size, count: 1 });
      }

      files.push({
        id: node.id,
        name: node.name,
        path,
        size: node.size,
        allocated: node.allocated,
        modified: node.modified,
        ext: extKey,
        category: node.category,
        isDir: false,
      });
      return;
    }

    if (node.children) {
      const sep = path.endsWith('\\') || path.endsWith('/') ? '' : '\\';
      for (const child of node.children) {
        walk(child, `${path}${sep}${child.name}`);
      }
    }
  }

  walk(root, root.name);
  const total = Math.max(1, root.size);

  const extensions: ExtensionStat[] = Array.from(extMap.entries())
    .map(([ext, v]) => ({
      ext,
      category: v.category,
      size: v.size,
      allocated: v.allocated,
      count: v.count,
      percent: (v.size / total) * 100,
    }))
    .sort((a, b) => b.size - a.size);

  const categories = CATEGORY_ORDER.map((cat) => {
    const v = catMap.get(cat);
    return {
      category: cat,
      size: v?.size ?? 0,
      count: v?.count ?? 0,
      percent: ((v?.size ?? 0) / total) * 100,
    };
  })
    .filter((c) => c.size > 0)
    .sort((a, b) => b.size - a.size);

  files.sort((a, b) => b.size - a.size);

  return { extensions, categories, topFiles: files };
}

/**
 * Return a new tree with the specified node IDs removed and all ancestor sizes,
 * file/folder counts, and dominant categories recomputed accurately.
 */
export function pruneNodesByIds(root: DiskNode, removedIds: Set<number>): DiskNode {
  if (removedIds.size === 0) return root;

  function prune(node: DiskNode): DiskNode | null {
    if (removedIds.has(node.id)) return null;
    if (!node.isDir || !node.children) return node;

    let changed = false;
    const nextChildren: DiskNode[] = [];
    for (const child of node.children) {
      const kept = prune(child);
      if (kept === null) {
        changed = true;
      } else {
        if (kept !== child) changed = true;
        nextChildren.push(kept);
      }
    }

    if (!changed) return node;

    let size = 0;
    let allocated = 0;
    let files = 0;
    let folders = 0;
    let modified = 0;
    const catWeights = new Map<FileCategory, number>();

    for (const ch of nextChildren) {
      size += ch.size;
      allocated += ch.allocated;
      files += ch.files;
      folders += ch.isDir ? ch.folders + 1 : 0;
      if (ch.modified > modified) modified = ch.modified;
      catWeights.set(ch.category, (catWeights.get(ch.category) ?? 0) + ch.size);
    }

    let dominant: FileCategory = 'other';
    let best = 0;
    for (const [cat, weight] of catWeights.entries()) {
      if (weight > best) {
        best = weight;
        dominant = cat;
      }
    }

    nextChildren.sort((a, b) => b.size - a.size);
    return {
      ...node,
      size,
      allocated,
      files,
      folders,
      modified,
      category: dominant,
      children: nextChildren,
    };
  }

  return prune(root) ?? { ...root, size: 0, allocated: 0, files: 0, folders: 0, children: [] };
}

/**
 * Builds a filtered clone of `root` containing only files matching `filter`
 * (category and/or extension) with recomputed parent sizes and counts, preserving
 * original node IDs so selection, context menus, Delete, and Archive stay synced.
 */
export function buildIsolatedSubtree(root: DiskNode, filter: ActiveFilter): DiskNode | null {
  if (!filter.category && !filter.ext) return root;

  function cloneFiltered(node: DiskNode): DiskNode | null {
    if (!node.isDir) {
      if (filter.category && node.category !== filter.category) return null;
      if (filter.ext && (node.ext ?? '(no ext)') !== filter.ext) return null;
      return node;
    }
    if (!node.children || node.children.length === 0) return null;

    const kept: DiskNode[] = [];
    let size = 0;
    let allocated = 0;
    let files = 0;
    let folders = 0;
    let modified = 0;
    const catWeights = new Map<FileCategory, number>();

    for (const ch of node.children) {
      const next = cloneFiltered(ch);
      if (!next) continue;
      kept.push(next);
      size += next.size;
      allocated += next.allocated;
      files += next.files;
      folders += next.isDir ? next.folders + 1 : 0;
      if (next.modified > modified) modified = next.modified;
      catWeights.set(next.category, (catWeights.get(next.category) ?? 0) + next.size);
    }

    if (kept.length === 0 || size === 0) return null;

    let dominant: FileCategory = filter.category ?? 'other';
    if (!filter.category) {
      let best = 0;
      for (const [cat, weight] of catWeights.entries()) {
        if (weight > best) {
          best = weight;
          dominant = cat;
        }
      }
    }

    kept.sort((a, b) => b.size - a.size);
    return {
      ...node,
      size,
      allocated,
      files,
      folders,
      modified,
      category: dominant,
      children: kept,
    };
  }

  return cloneFiltered(root);
}

export interface StaleStats {
  totalBytes: number;
  totalCount: number;
  filteredCount: number;
  categories: Array<{ category: FileCategory; size: number; count: number; percent: number }>;
  extensions: ExtensionStat[];
  files: FlatFileEntry[];
}

/**
 * Single O(N) pass collecting stale files (modified > 0 && modified <= cutoffMs)
 * along with category/extension breakdowns and largest-first file list.
 * Categories and extensions stay unfiltered so single-click highlights/dims
 * matching rows (matching Treemap mode) without hiding siblings before double-click.
 */
export function computeStaleStats(
  root: DiskNode,
  cutoffMs: number,
  activeFilter?: ActiveFilter,
): StaleStats {
  const files: FlatFileEntry[] = [];
  const extMap = new Map<string, { category: FileCategory; size: number; allocated: number; count: number }>();
  const catMap = new Map<FileCategory, { size: number; count: number }>();
  let totalBytes = 0;
  let totalCount = 0;
  let filteredCount = 0;

  function walk(node: DiskNode, path: string): void {
    if (!node.isDir) {
      if (node.modified <= 0 || node.modified > cutoffMs) return;

      totalBytes += node.size;
      totalCount += 1;

      const extKey = node.ext ?? '(no ext)';
      const ex = extMap.get(extKey);
      if (ex) {
        ex.size += node.size;
        ex.allocated += node.allocated;
        ex.count += 1;
      } else {
        extMap.set(extKey, {
          category: node.category,
          size: node.size,
          allocated: node.allocated,
          count: 1,
        });
      }

      const c = catMap.get(node.category);
      if (c) {
        c.size += node.size;
        c.count += 1;
      } else {
        catMap.set(node.category, { size: node.size, count: 1 });
      }

      if (activeFilter?.category && node.category !== activeFilter.category) return;
      if (activeFilter?.ext && extKey !== activeFilter.ext) return;

      filteredCount += 1;
      files.push({
        id: node.id,
        name: node.name,
        path,
        size: node.size,
        allocated: node.allocated,
        modified: node.modified,
        ext: extKey,
        category: node.category,
        isDir: false,
      });
      return;
    }

    if (node.children) {
      const sep = path.endsWith('\\') || path.endsWith('/') ? '' : '\\';
      for (const ch of node.children) {
        walk(ch, `${path}${sep}${ch.name}`);
      }
    }
  }

  walk(root, root.name);
  const denom = Math.max(1, totalBytes);

  const extensions: ExtensionStat[] = Array.from(extMap.entries())
    .map(([ext, v]) => ({
      ext,
      category: v.category,
      size: v.size,
      allocated: v.allocated,
      count: v.count,
      percent: (v.size / denom) * 100,
    }))
    .sort((a, b) => b.size - a.size);

  const categories = CATEGORY_ORDER.map((category) => {
    const entry = catMap.get(category);
    return {
      category,
      size: entry?.size ?? 0,
      count: entry?.count ?? 0,
      percent: ((entry?.size ?? 0) / denom) * 100,
    };
  })
    .filter((c) => c.size > 0)
    .sort((a, b) => b.size - a.size);

  files.sort((a, b) => b.size - a.size);

  return {
    totalBytes,
    totalCount,
    filteredCount,
    categories,
    extensions,
    files: files.slice(0, 250),
  };
}
