import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Columns2,
  HardDrive,
  LayoutGrid,
  ListTree,
  Moon,
  RefreshCw,
  Search,
  Settings,
  Sun,
  X,
  Zap,
} from 'lucide-react';
import type { DiskNode, DriveInfo, LayoutMode, ScanMode, ThemeMode } from '../types/disk';
import { formatBytes } from '../lib/categories';

export type AppView = 'explorer' | 'archived';

interface TopBarProps {
  activeView: AppView;
  archivedCount: number;
  drives: DriveInfo[];
  activeDrive: DriveInfo | null;
  scanMode: ScanMode;
  isScanning: boolean;
  breadcrumbs: DiskNode[];
  canGoBack: boolean;
  canGoUp: boolean;
  searchText: string;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  layoutMode: LayoutMode;
  theme: ThemeMode;
  onViewChange: (view: AppView) => void;
  onOpenSettings: () => void;
  onSelectDrive: (drive: DriveInfo) => void;
  onRescan: () => void;
  onCancelScan: () => void;
  onOpenAbout: () => void;
  onGoBack: () => void;
  onGoUp: () => void;
  onNavigateBreadcrumb: (nodeId: number) => void;
  onSearchChange: (val: string) => void;
  onLayoutChange: (mode: LayoutMode) => void;
  onThemeChange: (theme: ThemeMode) => void;
}

export function TopBar({
  activeView,
  archivedCount,
  drives,
  activeDrive,
  scanMode,
  isScanning,
  breadcrumbs,
  canGoBack,
  canGoUp,
  searchText,
  searchInputRef,
  layoutMode,
  theme,
  onViewChange,
  onOpenSettings,
  onSelectDrive,
  onRescan,
  onCancelScan,
  onOpenAbout,
  onGoBack,
  onGoUp,
  onNavigateBreadcrumb,
  onSearchChange,
  onLayoutChange,
  onThemeChange,
}: TopBarProps) {
  const [driveMenuOpen, setDriveMenuOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!driveMenuOpen) return;
    function onClick(ev: MouseEvent) {
      if (pickerRef.current && !pickerRef.current.contains(ev.target as Node)) {
        setDriveMenuOpen(false);
      }
    }
    window.addEventListener('mousedown', onClick);
    return () => window.removeEventListener('mousedown', onClick);
  }, [driveMenuOpen]);

  return (
    <header className="topbar glass-panel" role="banner">
      {/* Brand (opens About SpaceLens) */}
      <button
        id="about-brand-btn"
        className="brand-btn"
        onClick={onOpenAbout}
        title="About SpaceLens"
        aria-label="About SpaceLens"
      >
        <div className="brand-mark" aria-hidden="true">
          <svg width="26" height="26" viewBox="0 0 26 26" fill="none">
            <rect width="26" height="26" rx="8" fill={theme === 'dark' ? '#1c2432' : '#161b26'} />
            <rect x="4" y="4" width="10.5" height="10.5" rx="3" fill="#5ca2ef" />
            <rect x="16" y="4" width="6" height="6.5" rx="2.2" fill="#e5836b" />
            <rect x="16" y="12" width="6" height="10" rx="2.2" fill="#48b8aa" />
            <rect x="4" y="16" width="10.5" height="6" rx="2.2" fill="#e2a74c" />
          </svg>
        </div>
        <h1 className="brand-name">SpaceLens</h1>
      </button>

      {/* Primary View Switcher */}
      <div className="view-switcher" role="tablist" aria-label="Workspace view">
        <button
          id="view-explorer-tab"
          role="tab"
          aria-selected={activeView === 'explorer'}
          className={`view-tab-btn ${activeView === 'explorer' ? 'active' : ''}`}
          onClick={() => onViewChange('explorer')}
        >
          <LayoutGrid size={13} />
          Explorer
        </button>
        <button
          id="view-archived-tab"
          role="tab"
          aria-selected={activeView === 'archived'}
          className={`view-tab-btn ${activeView === 'archived' ? 'active' : ''}`}
          onClick={() => onViewChange('archived')}
        >
          <Archive size={13} />
          Archived
          {archivedCount > 0 && <span className="tab-badge mono">{archivedCount}</span>}
        </button>
      </div>

      <div className="toolbar-divider" />

      {/* Drive Selector */}
      <div className="drive-picker" ref={pickerRef}>
        <button
          id="drive-selector-btn"
          className="drive-trigger"
          onClick={() => setDriveMenuOpen((o) => !o)}
          aria-expanded={driveMenuOpen}
          aria-haspopup="listbox"
        >
          <HardDrive size={14} strokeWidth={1.9} />
          <span className="drive-label">
            {activeDrive ? `${activeDrive.label} (${activeDrive.id}:)` : 'Select drive'}
          </span>
          {(activeDrive?.supportsMft || scanMode === 'mft') && (
            <span className="mft-pill" title="Direct NTFS Master File Table scanning">
              <Zap size={9} fill="currentColor" strokeWidth={0} />
              MFT
            </span>
          )}
          <ChevronDown size={13} opacity={0.6} />
        </button>

        {driveMenuOpen && (
          <div className="drive-popover" role="listbox" aria-label="Drives">
            {drives.map((drive) => {
              const pct =
                drive.totalBytes > 0
                  ? Math.min(100, Math.round((drive.usedBytes / drive.totalBytes) * 100))
                  : 0;
              const isActive = activeDrive?.id === drive.id;
              return (
                <button
                  key={drive.id}
                  id={`drive-option-${drive.id}`}
                  className={`drive-option ${isActive ? 'active' : ''}`}
                  role="option"
                  aria-selected={isActive}
                  onClick={() => {
                    setDriveMenuOpen(false);
                    onSelectDrive(drive);
                  }}
                >
                  <div className="drive-option-top">
                    <span className="drive-option-title">
                      <HardDrive size={14} strokeWidth={1.8} />
                      {drive.label} ({drive.path})
                    </span>
                    {drive.supportsMft && (
                      <span className="mft-pill">
                        <Zap size={9} fill="currentColor" strokeWidth={0} />
                        MFT
                      </span>
                    )}
                  </div>
                  <div className="drive-meter">
                    <div className="drive-meter-fill" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="drive-option-meta mono">
                    <span>
                      {formatBytes(drive.usedBytes)} / {formatBytes(drive.totalBytes)} ({pct}%)
                    </span>
                    <span>
                      {drive.fsType} · {drive.driveKind}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Back / Up */}
      <div className="nav-group">
        <button
          id="nav-back-btn"
          className="icon-btn"
          disabled={!canGoBack}
          onClick={onGoBack}
          title="Back (Alt+Left)"
          aria-label="Back"
        >
          <ArrowLeft size={15} />
        </button>
        <button
          id="nav-up-btn"
          className="icon-btn"
          disabled={!canGoUp}
          onClick={onGoUp}
          title="Parent folder (Backspace)"
          aria-label="Up one folder"
        >
          <ArrowUp size={15} />
        </button>
      </div>

      {/* Breadcrumbs */}
      <nav className="breadcrumb-bar" aria-label="Folder path">
        {breadcrumbs.map((node, i) => {
          const isLast = i === breadcrumbs.length - 1;
          return (
            <span key={node.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
              {i > 0 && <ChevronRight size={13} className="crumb-sep" />}
              <button
                className={`crumb-btn ${isLast ? 'current' : ''}`}
                onClick={() => onNavigateBreadcrumb(node.id)}
                title={node.name}
              >
                {node.name}
              </button>
            </span>
          );
        })}
      </nav>

      {/* Search */}
      <div className="search-box">
        <Search size={14} />
        <input
          ref={searchInputRef}
          id="global-search-input"
          className="search-input"
          type="text"
          value={searchText}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search, *.iso, >1gb…"
          aria-label="Search files"
        />
        {searchText ? (
          <button
            className="clear-mini"
            onClick={() => onSearchChange('')}
            aria-label="Clear search"
            title="Clear search (Esc)"
          >
            <X size={12} />
          </button>
        ) : (
          <span className="kbd-hint">/</span>
        )}
      </div>

      {/* Scan / Cancel Button */}
      {isScanning ? (
        <button
          id="cancel-scan-btn"
          className="scan-btn"
          onClick={onCancelScan}
          title="Cancel current scan"
        >
          <X size={13} />
          Cancel
        </button>
      ) : (
        <button
          id="scan-drive-btn"
          className="scan-btn"
          onClick={onRescan}
          disabled={!activeDrive}
          title="Rescan current drive"
        >
          <RefreshCw size={13} />
          Scan
        </button>
      )}

      {/* Layout Mode */}
      <div className="segmented" role="group" aria-label="Workspace layout">
        <button
          id="layout-split-btn"
          className={`seg-btn ${layoutMode === 'split' ? 'active' : ''}`}
          onClick={() => onLayoutChange('split')}
          title="Split view"
          aria-label="Split view"
        >
          <Columns2 size={14} style={{ transform: 'rotate(90deg)' }} />
        </button>
        <button
          id="layout-map-btn"
          className={`seg-btn ${layoutMode === 'map' ? 'active' : ''}`}
          onClick={() => onLayoutChange('map')}
          title="Treemap focus"
          aria-label="Treemap focus"
        >
          <LayoutGrid size={14} />
        </button>
        <button
          id="layout-tree-btn"
          className={`seg-btn ${layoutMode === 'tree' ? 'active' : ''}`}
          onClick={() => onLayoutChange('tree')}
          title="Tree focus"
          aria-label="Tree focus"
        >
          <ListTree size={14} />
        </button>
      </div>

      {/* Theme Toggle */}
      <div className="segmented" role="group" aria-label="Color theme">
        <button
          id="theme-light-btn"
          className={`seg-btn ${theme === 'light' ? 'active' : ''}`}
          onClick={() => onThemeChange('light')}
          title="Light mode"
          aria-label="Light mode"
        >
          <Sun size={14} />
        </button>
        <button
          id="theme-dark-btn"
          className={`seg-btn ${theme === 'dark' ? 'active' : ''}`}
          onClick={() => onThemeChange('dark')}
          title="Dark mode"
          aria-label="Dark mode"
        >
          <Moon size={14} />
        </button>
      </div>

      {/* Settings (Archive Targets) */}
      <button
        id="open-settings-btn"
        className="icon-btn"
        onClick={onOpenSettings}
        title="Settings — Archive Targets"
        aria-label="Settings — Archive Targets"
      >
        <Settings size={15} />
      </button>
    </header>
  );
}
