import { useMemo } from 'react';
import { FileSearch, Layers, RotateCcw } from 'lucide-react';
import type {
  ActiveFilter,
  ExtensionStat,
  FileCategory,
  FlatFileEntry,
} from '../types/disk';
import { CATEGORY_META, formatBytes, formatCompactCount } from '../lib/categories';
import { parseSearchQuery } from '../lib/treeUtils';

export type RailTab = 'types' | 'files';

interface InspectorRailProps {
  tab: RailTab;
  onTabChange: (tab: RailTab) => void;
  categories: Array<{ category: FileCategory; size: number; count: number; percent: number }>;
  extensions: ExtensionStat[];
  files: FlatFileEntry[];
  activeFilter: ActiveFilter;
  searchText: string;
  selectedId: number | null;
  onToggleCategory: (category: FileCategory) => void;
  onToggleExt: (ext: string, category: FileCategory) => void;
  onClearFilter: () => void;
  onSelectFile: (file: FlatFileEntry) => void;
  onHoverFile: (id: number | null) => void;
  onApplySearch?: (query: string) => void;
  noResultsText?: string;
}

export function InspectorRail({
  tab,
  onTabChange,
  categories,
  extensions,
  files,
  activeFilter,
  searchText,
  selectedId,
  onToggleCategory,
  onToggleExt,
  onClearFilter,
  onSelectFile,
  onHoverFile,
  onApplySearch,
  noResultsText,
}: InspectorRailProps) {
  const maxCatSize = Math.max(1, categories[0]?.size ?? 1);
  const maxExtSize = Math.max(1, extensions[0]?.size ?? 1);

  const parsedQuery = useMemo(() => parseSearchQuery(searchText), [searchText]);

  const filteredFiles = useMemo(() => {
    const out: FlatFileEntry[] = [];
    for (const f of files) {
      if (activeFilter.category && f.category !== activeFilter.category) continue;
      if (activeFilter.ext && f.ext !== activeFilter.ext) continue;
      if (parsedQuery.extFilter && f.ext !== parsedQuery.extFilter) continue;
      if (parsedQuery.minBytes !== undefined && f.size < parsedQuery.minBytes) continue;
      if (parsedQuery.maxBytes !== undefined && f.size > parsedQuery.maxBytes) continue;
      if (parsedQuery.glob && !parsedQuery.glob.test(f.name)) continue;
      if (!parsedQuery.glob && parsedQuery.text && !f.name.toLowerCase().includes(parsedQuery.text)) {
        continue;
      }
      out.push(f);
      if (out.length >= 120) break;
    }
    return out;
  }, [files, activeFilter, parsedQuery]);

  const hasFilter = Boolean(activeFilter.category || activeFilter.ext);

  return (
    <aside className="inspector-rail glass-panel" aria-label="File type breakdown and search">
      <div className="rail-tabs" role="tablist">
        <button
          id="rail-tab-types"
          role="tab"
          aria-selected={tab === 'types'}
          className={`rail-tab ${tab === 'types' ? 'active' : ''}`}
          onClick={() => onTabChange('types')}
        >
          <Layers size={13} />
          File Types
        </button>
        <button
          id="rail-tab-files"
          role="tab"
          aria-selected={tab === 'files'}
          className={`rail-tab ${tab === 'files' ? 'active' : ''}`}
          onClick={() => onTabChange('files')}
        >
          <FileSearch size={13} />
          {searchText.trim() ? 'Results' : 'Top Files'}
        </button>
      </div>

      {tab === 'types' ? (
        <div className="rail-scroll">
          <div className="rail-section-label">
            <span>Categories</span>
            {hasFilter && (
              <button
                onClick={onClearFilter}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  color: 'var(--accent-text)',
                  fontSize: 10.5,
                  textTransform: 'none',
                  letterSpacing: 0,
                }}
              >
                <RotateCcw size={10} />
                Reset
              </button>
            )}
          </div>

          <div className="cat-grid">
            {categories.map((cat) => {
              const isActive = activeFilter.category === cat.category && !activeFilter.ext;
              const isDimmed = Boolean(activeFilter.category && activeFilter.category !== cat.category);
              const meta = CATEGORY_META[cat.category];
              return (
                <button
                  key={cat.category}
                  className={`type-row ${isActive ? 'active' : ''} ${isDimmed ? 'dimmed' : ''}`}
                  onClick={() => onToggleCategory(cat.category)}
                  title={`Filter by ${meta.label}`}
                >
                  <div className="type-row-top">
                    <div className="type-row-left">
                      <span className="cat-dot" style={{ background: meta.cssVar }} />
                      <span className="type-ext-label">{meta.label}</span>
                    </div>
                    <span className="type-size mono">{formatBytes(cat.size)}</span>
                  </div>
                  <div className="type-bar-track">
                    <div
                      className="type-bar-fill"
                      style={{
                        width: `${Math.max(2, (cat.size / maxCatSize) * 100)}%`,
                        background: meta.cssVar,
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          <div className="rail-section-label">
            <span>Extensions</span>
            <span className="mono">{extensions.length}</span>
          </div>

          {extensions.slice(0, 48).map((ext) => {
            const isActive = activeFilter.ext === ext.ext;
            const isDimmed = Boolean(activeFilter.ext && !isActive);
            const meta = CATEGORY_META[ext.category];
            const label = ext.ext === '(no ext)' ? '(no ext)' : `.${ext.ext}`;
            return (
              <button
                key={ext.ext}
                className={`type-row ${isActive ? 'active' : ''} ${isDimmed ? 'dimmed' : ''}`}
                onClick={() => onToggleExt(ext.ext, ext.category)}
                title={`${label} · ${ext.count.toLocaleString()} files · ${ext.percent.toFixed(1)}%`}
              >
                <div className="type-row-top">
                  <div className="type-row-left">
                    <span className="cat-dot" style={{ background: meta.cssVar }} />
                    <span className="type-ext-label mono">{label}</span>
                    <span className="type-count mono">{formatCompactCount(ext.count)}</span>
                  </div>
                  <span className="type-size mono">{formatBytes(ext.size)}</span>
                </div>
                <div className="type-bar-track">
                  <div
                    className="type-bar-fill"
                    style={{
                      width: `${Math.max(2, (ext.size / maxExtSize) * 100)}%`,
                      background: meta.cssVar,
                    }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="rail-scroll">
          <div className="rail-section-label">
            <span>{searchText.trim() ? 'Matching Files' : 'Largest Files'}</span>
            <span className="mono">{filteredFiles.length}</span>
          </div>

          {filteredFiles.length === 0 ? (
            <div className="empty-state">
              <FileSearch size={22} opacity={0.5} />
              <span>{noResultsText ?? 'No files match the current query or filter.'}</span>
              {(searchText || hasFilter) && (
                <button
                  onClick={onClearFilter}
                  style={{ color: 'var(--accent-text)', fontWeight: 600, marginTop: 4 }}
                >
                  Clear filters
                </button>
              )}

              <div className="search-help" role="note" aria-label="Search syntax guide">
                <div className="search-help-title">Search tips</div>
                <div className="search-help-row">
                  <button
                    type="button"
                    className="search-chip mono"
                    onClick={() => onApplySearch?.('*.iso')}
                  >
                    *.iso
                  </button>
                  <span>Wildcards (<code>*</code> or <code>?</code>)</span>
                </div>
                <div className="search-help-row">
                  <button
                    type="button"
                    className="search-chip mono"
                    onClick={() => onApplySearch?.('ext:vhdx')}
                  >
                    ext:vhdx
                  </button>
                  <span>Filter by file extension</span>
                </div>
                <div className="search-help-row">
                  <button
                    type="button"
                    className="search-chip mono"
                    onClick={() => onApplySearch?.('>1gb')}
                  >
                    &gt;1gb
                  </button>
                  <span>Size: <code>&gt;</code> <code>&gt;=</code> <code>&lt;</code> <code>&lt;=</code> (b, kb, mb, gb, tb)</span>
                </div>
                <div className="search-help-row">
                  <button
                    type="button"
                    className="search-chip mono"
                    onClick={() => onApplySearch?.('ext:mp4 >500mb')}
                  >
                    ext:mp4 &gt;500mb
                  </button>
                  <span>Combine terms with spaces</span>
                </div>
                <div className="search-help-note">
                  Plain text matches part of any filename (case-insensitive). Default size unit is MB.
                </div>
              </div>
            </div>
          ) : (
            filteredFiles.map((file) => {
              const isSel = selectedId === file.id;
              return (
                <button
                  key={file.id}
                  className={`file-result-row ${isSel ? 'selected' : ''}`}
                  onClick={() => onSelectFile(file)}
                  onMouseEnter={() => onHoverFile(file.id)}
                  onMouseLeave={() => onHoverFile(null)}
                  title={file.path}
                >
                  <div className="file-result-top">
                    <div className="file-result-name">
                      <span
                        className="cat-dot"
                        style={{ background: CATEGORY_META[file.category].cssVar }}
                      />
                      <span>{file.name}</span>
                    </div>
                    <span className="type-size mono">{formatBytes(file.size)}</span>
                  </div>
                  <div className="file-result-path mono">{file.path}</div>
                </button>
              );
            })
          )}
        </div>
      )}
    </aside>
  );
}
