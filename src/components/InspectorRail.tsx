import { FileSearch, HelpCircle, Layers, RotateCcw } from 'lucide-react';
import type {
  ActiveFilter,
  ExtensionStat,
  FileCategory,
  FlatFileEntry,
} from '../types/disk';
import { CATEGORY_META, formatBytes, formatCompactCount } from '../lib/categories';

export type RailTab = 'types' | 'files';

interface InspectorRailProps {
  tab: RailTab;
  onTabChange: (tab: RailTab) => void;
  categories: Array<{ category: FileCategory; size: number; count: number; percent: number }>;
  extensions: ExtensionStat[];
  files: FlatFileEntry[];
  matchedCount: number;
  activeFilter: ActiveFilter;
  isolatedFilter?: ActiveFilter | null;
  isHeatmapMode?: boolean;
  staleLabel?: string;
  isQueryActive: boolean;
  searchText: string;
  selectedId: number | null;
  onToggleCategory: (category: FileCategory) => void;
  onToggleExt: (ext: string, category: FileCategory) => void;
  onIsolateCategory?: (category: FileCategory) => void;
  onIsolateExt?: (ext: string, category: FileCategory) => void;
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
  matchedCount,
  activeFilter,
  isolatedFilter = null,
  isHeatmapMode = false,
  staleLabel,
  isQueryActive,
  searchText,
  selectedId,
  onToggleCategory,
  onToggleExt,
  onIsolateCategory,
  onIsolateExt,
  onClearFilter,
  onSelectFile,
  onHoverFile,
  onApplySearch,
  noResultsText,
}: InspectorRailProps) {
  const maxCatSize = Math.max(1, categories[0]?.size ?? 1);
  const maxExtSize = Math.max(1, extensions[0]?.size ?? 1);

  const filteredFiles = files.slice(0, 120);
  const hasFilter = Boolean(activeFilter.category || activeFilter.ext);
  const hasIsolation = Boolean(isolatedFilter?.category || isolatedFilter?.ext);
  const hasAnyConstraint = hasFilter || hasIsolation || isQueryActive;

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
          {(isQueryActive || isHeatmapMode) && (
            <span className="rail-filter-dot" aria-label="Filtered view" />
          )}
        </button>
        <button
          id="rail-tab-files"
          role="tab"
          aria-selected={tab === 'files'}
          className={`rail-tab ${tab === 'files' ? 'active' : ''}`}
          onClick={() => onTabChange('files')}
        >
          <FileSearch size={13} />
          {isQueryActive ? 'Results' : isHeatmapMode ? 'Stale Files' : 'Top Files'}
        </button>
      </div>

      {tab === 'types' ? (
        <div className="rail-scroll">
          <div className="rail-section-label">
            <span className="help-label-group">
              {isHeatmapMode && staleLabel
                ? `Stale Categories (${staleLabel})`
                : isQueryActive
                  ? 'Categories (Filtered)'
                  : 'Categories'}
              <span className="help-tip-wrap rail-tip" tabIndex={0} aria-label="File Types click help">
                <HelpCircle size={12} className="help-tip-icon" />
                <span className="help-tip-popover" role="tooltip">
                  Single-click to highlight · Double-click to isolate in treemap
                </span>
              </span>
            </span>
            {hasAnyConstraint && (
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
              const isIsolated =
                isolatedFilter?.category === cat.category && !isolatedFilter?.ext;
              const isActive =
                isIsolated || (activeFilter.category === cat.category && !activeFilter.ext);
              const isDimmed = Boolean(activeFilter.category && activeFilter.category !== cat.category);
              const meta = CATEGORY_META[cat.category];
              return (
                <button
                  key={cat.category}
                  className={`type-row ${isActive ? 'active' : ''} ${isIsolated ? 'isolated' : ''} ${isDimmed ? 'dimmed' : ''}`}
                  onClick={(e) => {
                    if (e.detail >= 2) return;
                    onToggleCategory(cat.category);
                  }}
                  onDoubleClick={() => onIsolateCategory?.(cat.category)}
                  title={`Click to highlight ${meta.label} · Double-click to isolate`}
                >
                  <div className="type-row-top">
                    <div className="type-row-left">
                      <span className="cat-dot" style={{ background: meta.cssVar }} />
                      <span className="type-ext-label">{meta.label}</span>
                      {isIsolated && <span className="isolated-mini-tag">Isolated</span>}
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
            {categories.length === 0 && (
              <div className="rail-empty-inline">
                {isHeatmapMode ? 'No stale files in this range.' : 'No matching categories.'}
              </div>
            )}
          </div>

          <div className="rail-section-label">
            <span>
              {isHeatmapMode && staleLabel
                ? `Stale Extensions (${staleLabel})`
                : isQueryActive
                  ? 'Extensions (Filtered)'
                  : 'Extensions'}
            </span>
            <span className="mono">{extensions.length}</span>
          </div>

          {extensions.slice(0, 48).map((ext) => {
            const isIsolated = isolatedFilter?.ext === ext.ext;
            const isActive = isIsolated || activeFilter.ext === ext.ext;
            const isDimmed = Boolean(activeFilter.ext && !isActive);
            const meta = CATEGORY_META[ext.category];
            const label = ext.ext === '(no ext)' ? '(no ext)' : `.${ext.ext}`;
            return (
              <button
                key={ext.ext}
                className={`type-row ${isActive ? 'active' : ''} ${isIsolated ? 'isolated' : ''} ${isDimmed ? 'dimmed' : ''}`}
                onClick={(e) => {
                  if (e.detail >= 2) return;
                  onToggleExt(ext.ext, ext.category);
                }}
                onDoubleClick={() => onIsolateExt?.(ext.ext, ext.category)}
                title={`${label} · ${ext.count.toLocaleString()} files · ${ext.percent.toFixed(1)}% · Double-click to isolate`}
              >
                <div className="type-row-top">
                  <div className="type-row-left">
                    <span className="cat-dot" style={{ background: meta.cssVar }} />
                    <span className="type-ext-label mono">{label}</span>
                    <span className="type-count mono">{formatCompactCount(ext.count)}</span>
                    {isIsolated && <span className="isolated-mini-tag">Isolated</span>}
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
            <span>
              {isQueryActive
                ? 'Matching Files'
                : isHeatmapMode && staleLabel
                  ? `Stale Files (${staleLabel})`
                  : 'Largest Files'}
            </span>
            <span className="mono">
              {hasAnyConstraint && matchedCount > filteredFiles.length
                ? `${filteredFiles.length} / ${matchedCount}`
                : matchedCount || filteredFiles.length}
            </span>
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
