import { RefreshCw, X } from 'lucide-react';
import type { ActiveFilter, DiskNode, DriveInfo, FileCategory } from '../types/disk';
import { CATEGORY_META, formatBytes, formatCompactCount, formatDuration } from '../lib/categories';
import type { ThemeCopy } from '../lib/themeCopy';

interface CapacityBarProps {
  drive: DriveInfo | null;
  zoomNode: DiskNode;
  isZoomed: boolean;
  isScanning: boolean;
  driveDisconnected?: boolean;
  copy?: ThemeCopy;
  categories: Array<{ category: FileCategory; size: number; count: number; percent: number }>;
  elapsedMs: number;
  activeFilter: ActiveFilter;
  onToggleCategory: (category: FileCategory) => void;
  onClearFilter: () => void;
  onRescan: () => void;
  onCancelScan: () => void;
}

export function CapacityBar({
  drive,
  zoomNode,
  isZoomed,
  isScanning,
  driveDisconnected = false,
  copy,
  categories,
  elapsedMs,
  activeFilter,
  onToggleCategory,
  onClearFilter,
  onRescan,
  onCancelScan,
}: CapacityBarProps) {
  const denominator =
    !isZoomed && drive && drive.totalBytes > 0 ? drive.totalBytes : Math.max(1, zoomNode.size);
  const usedPct = Math.min(100, Math.round((zoomNode.size / denominator) * 100));

  return (
    <section className="summary-strip glass-panel" aria-label="Storage summary">
      <div className="capacity-bar-wrap">
        <div className="capacity-meta">
          <span>
            <strong>{zoomNode.name}</strong> ·{' '}
            <span className="mono">{formatBytes(zoomNode.size)}</span>
            {!isZoomed && drive && drive.totalBytes > 0 && (
              <>
                {' '}
                of <span className="mono">{formatBytes(drive.totalBytes)}</span> ({usedPct}% used ·{' '}
                <span className="mono">{formatBytes(drive.freeBytes)}</span> free)
              </>
            )}
          </span>
          {(activeFilter.category || activeFilter.ext) && (
            <span className="filter-chip">
              <span
                className="cat-dot"
                style={{
                  background: activeFilter.category
                    ? CATEGORY_META[activeFilter.category].cssVar
                    : 'var(--accent)',
                }}
              />
              {activeFilter.ext
                ? `.${activeFilter.ext}`
                : CATEGORY_META[activeFilter.category!].label}
              <button onClick={onClearFilter} aria-label="Clear filter" title="Clear filter">
                <X size={11} />
              </button>
            </span>
          )}
        </div>

        <div className="capacity-track" role="img" aria-label="Disk space usage by file category">
          {categories.map((item) => {
            const widthPct = (item.size / denominator) * 100;
            if (widthPct < 0.35) return null;
            const isDimmed = Boolean(activeFilter.category && activeFilter.category !== item.category);
            return (
              <button
                key={item.category}
                className={`capacity-seg ${isDimmed ? 'dimmed' : ''}`}
                style={{
                  width: `${widthPct}%`,
                  background: CATEGORY_META[item.category].cssVar,
                }}
                onClick={() => onToggleCategory(item.category)}
                title={`${CATEGORY_META[item.category].label}: ${formatBytes(item.size)} (${item.percent.toFixed(1)}%) — click to filter`}
                aria-label={`Filter by ${CATEGORY_META[item.category].label}`}
              />
            );
          })}
        </div>
      </div>

      <div className="summary-stats">
        <div className="stat-pair">
          <span className="stat-label">Files</span>
          <span className="stat-val mono">{formatCompactCount(zoomNode.files)}</span>
        </div>
        <div className="stat-pair hide-md">
          <span className="stat-label">Folders</span>
          <span className="stat-val mono">{formatCompactCount(zoomNode.folders)}</span>
        </div>
        <div className="stat-pair">
          <span className="stat-label">Scan Time</span>
          <span className="stat-val mono">{formatDuration(elapsedMs)}</span>
        </div>

        <div className="toolbar-divider" />

        {isScanning ? (
          <button
            id="cancel-scan-btn"
            className="scan-btn"
            onClick={onCancelScan}
            title="Cancel current scan"
          >
            <X size={13} />
            {copy?.cancel ?? 'Cancel'}
          </button>
        ) : (
          <button
            id="scan-drive-btn"
            className="scan-btn"
            onClick={onRescan}
            disabled={!drive || driveDisconnected}
            title={driveDisconnected ? 'Drive is disconnected' : 'Rescan current drive'}
          >
            <RefreshCw size={13} />
            {copy?.scan ?? 'Scan'}
          </button>
        )}
      </div>
    </section>
  );
}
