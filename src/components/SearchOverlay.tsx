import { useEffect, useRef } from 'react';
import { FileSearch, Search, X } from 'lucide-react';
import type { ActiveFilter, FlatFileEntry } from '../types/disk';
import { CATEGORY_META, formatBytes, formatCount } from '../lib/categories';

interface SearchOverlayProps {
  open: boolean;
  searchText: string;
  activeFilter: ActiveFilter;
  matchingFiles: FlatFileEntry[];
  matchedCount: number;
  matchedBytes: number;
  hasQuery: boolean;
  noResultsText?: string;
  onSearchChange: (val: string) => void;
  onClearCategory: () => void;
  onClearExt: () => void;
  onClearAll: () => void;
  onSelectFile: (file: FlatFileEntry) => void;
  onViewAllResults: () => void;
  onClose: () => void;
}

const EXAMPLE_CHIPS = [
  { query: '*.iso', desc: 'Wildcards (* or ?)' },
  { query: 'ext:vhdx', desc: 'Filter by file extension' },
  { query: '>1gb', desc: 'Size (> >= < <=, b/kb/mb/gb/tb)' },
  { query: 'ext:mp4 >500mb', desc: 'Combine terms with spaces' },
];

export function SearchOverlay({
  open,
  searchText,
  activeFilter,
  matchingFiles,
  matchedCount,
  matchedBytes,
  hasQuery,
  noResultsText = 'No files match the current query or filter.',
  onSearchChange,
  onClearCategory,
  onClearExt,
  onClearAll,
  onSelectFile,
  onViewAllResults,
  onClose,
}: SearchOverlayProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(t);
  }, [open]);

  if (!open) return null;

  const hasFilterChip = Boolean(activeFilter.category || activeFilter.ext);
  const showResults = hasQuery || hasFilterChip;
  const previewFiles = matchingFiles.slice(0, 8);

  return (
    <div
      className="search-overlay-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Search files"
      onClick={onClose}
    >
      <div className="search-overlay-card glass-panel" onClick={(e) => e.stopPropagation()}>
        <div className="search-overlay-input-row">
          <Search size={16} className="search-overlay-icon" />
          <input
            ref={inputRef}
            id="global-search-input"
            className="search-overlay-input"
            type="text"
            value={searchText}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              } else if (e.key === 'Enter' && showResults) {
                e.preventDefault();
                onViewAllResults();
                onClose();
              }
            }}
            placeholder="Search"
            aria-label="Search files"
          />
          {(searchText || hasFilterChip) && (
            <button
              type="button"
              className="search-overlay-clear"
              onClick={onClearAll}
              title="Clear search and filters"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close search"
            title="Close (Esc)"
          >
            <X size={15} />
          </button>
        </div>

        {hasFilterChip && (
          <div className="search-overlay-chips">
            {activeFilter.category && (
              <span className="search-active-chip">
                <span
                  className="cat-dot"
                  style={{ background: CATEGORY_META[activeFilter.category].cssVar }}
                />
                Category: {CATEGORY_META[activeFilter.category].label}
                <button
                  type="button"
                  onClick={onClearCategory}
                  aria-label={`Remove category filter ${CATEGORY_META[activeFilter.category].label}`}
                >
                  <X size={11} />
                </button>
              </span>
            )}
            {activeFilter.ext && (
              <span className="search-active-chip mono">
                {activeFilter.ext === '(no ext)' ? '(no ext)' : `.${activeFilter.ext}`}
                <button
                  type="button"
                  onClick={onClearExt}
                  aria-label={`Remove extension filter ${activeFilter.ext}`}
                >
                  <X size={11} />
                </button>
              </span>
            )}
          </div>
        )}

        {!showResults ? (
          <div className="search-overlay-help">
            <div className="search-help-title">Search tips</div>
            {EXAMPLE_CHIPS.map((ex) => (
              <div key={ex.query} className="search-help-row">
                <button
                  type="button"
                  className="search-chip mono"
                  onClick={() => {
                    onSearchChange(ex.query);
                    inputRef.current?.focus();
                  }}
                >
                  {ex.query}
                </button>
                <span>{ex.desc}</span>
              </div>
            ))}
            <div className="search-help-note">
              Plain text matches part of any filename (case-insensitive). Default size unit is MB.
              Press <span className="kbd-hint">Enter</span> to view all matches in Results.
            </div>
          </div>
        ) : (
          <div className="search-overlay-results">
            <div className="search-overlay-summary">
              <span className="mono">
                {formatCount(matchedCount)} {matchedCount === 1 ? 'file' : 'files'} ·{' '}
                {formatBytes(matchedBytes)}
              </span>
              {matchedCount > 0 && (
                <button
                  type="button"
                  className="search-view-all-btn"
                  onClick={() => {
                    onViewAllResults();
                    onClose();
                  }}
                >
                  Open in Results
                </button>
              )}
            </div>

            {previewFiles.length === 0 ? (
              <div className="search-overlay-empty">
                <FileSearch size={18} opacity={0.5} />
                <span>{noResultsText}</span>
              </div>
            ) : (
              <div className="search-overlay-list">
                {previewFiles.map((file) => {
                  const meta = CATEGORY_META[file.category];
                  return (
                    <button
                      key={file.id}
                      type="button"
                      className="search-result-row"
                      onClick={() => {
                        onSelectFile(file);
                        onClose();
                      }}
                    >
                      <span className="cat-dot" style={{ background: meta.cssVar }} />
                      <div className="search-result-text">
                        <span className="search-result-name">{file.name}</span>
                        <span className="search-result-path mono">{file.path}</span>
                      </div>
                      <span className="search-result-size mono">{formatBytes(file.size)}</span>
                    </button>
                  );
                })}
                {matchedCount > previewFiles.length && (
                  <button
                    type="button"
                    className="search-more-btn"
                    onClick={() => {
                      onViewAllResults();
                      onClose();
                    }}
                  >
                    View all {formatCount(matchedCount)} matching files in Results…
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
