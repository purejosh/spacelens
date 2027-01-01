import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  HardDrive,
  LayoutGrid,
  Search,
  Server,
  Settings,
  Usb,
  X,
  Zap,
} from 'lucide-react';
import type { DiskNode, DriveInfo, ScanMode, ThemeMode } from '../types/disk';
import { formatBytes } from '../lib/categories';
import { isTauriRuntime } from '../lib/backend';
import type { ThemeCopy } from '../lib/themeCopy';

export type AppView = 'explorer' | 'archived';

function DriveKindIcon({ drive, size = 14 }: { drive: DriveInfo | null; size?: number }) {
  if (drive?.isRemovable) return <Usb size={size} strokeWidth={1.9} />;
  if (drive?.driveKind === 'Network') return <Server size={size} strokeWidth={1.8} />;
  return <HardDrive size={size} strokeWidth={1.9} />;
}

interface TopBarProps {
  activeView: AppView;
  archivedCount: number;
  drives: DriveInfo[];
  activeDrive: DriveInfo | null;
  activeDriveDisconnected?: boolean;
  drivePickerSignal?: number;
  scanMode: ScanMode;
  breadcrumbs: DiskNode[];
  canGoBack: boolean;
  canGoForward: boolean;
  canGoUp: boolean;
  searchText: string;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  theme: ThemeMode;
  copy?: ThemeCopy;
  onViewChange: (view: AppView) => void;
  onOpenSettings: () => void;
  onSelectDrive: (drive: DriveInfo) => void;
  onRefreshDrives?: () => void;
  onOpenAbout: () => void;
  onGoBack: () => void;
  onGoForward: () => void;
  onGoUp: () => void;
  onNavigateBreadcrumb: (nodeId: number) => void;
  onSearchChange: (val: string) => void;
  onRequestClose?: () => void;
}

export function TopBar({
  activeView,
  archivedCount,
  drives,
  activeDrive,
  activeDriveDisconnected = false,
  drivePickerSignal = 0,
  scanMode,
  breadcrumbs,
  canGoBack,
  canGoForward,
  canGoUp,
  searchText,
  searchInputRef,
  theme,
  copy,
  onViewChange,
  onOpenSettings,
  onSelectDrive,
  onRefreshDrives,
  onOpenAbout,
  onGoBack,
  onGoForward,
  onGoUp,
  onNavigateBreadcrumb,
  onSearchChange,
  onRequestClose,
}: TopBarProps) {
  const [driveMenuOpen, setDriveMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const lastSignalRef = useRef(drivePickerSignal);

  useEffect(() => {
    if (drivePickerSignal !== lastSignalRef.current) {
      lastSignalRef.current = drivePickerSignal;
      onRefreshDrives?.();
      setDriveMenuOpen(true);
    }
  }, [drivePickerSignal, onRefreshDrives]);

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

  useEffect(() => {
    if (!searchOpen) return;
    function onDown(ev: MouseEvent) {
      if (searchWrapRef.current && !searchWrapRef.current.contains(ev.target as Node)) {
        setSearchOpen(false);
      }
    }
    function onKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') setSearchOpen(false);
    }
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [searchOpen]);

  // Track window maximized state cleanly inside Tauri desktop
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void (async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const win = getCurrentWindow();
        if (active) setIsMaximized(await win.isMaximized());
        unlisten = await win.onResized(async () => {
          if (active) setIsMaximized(await win.isMaximized());
        });
      } catch {
        // ignore outside Tauri window context
      }
    })();
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  async function handleMinimize() {
    if (!isTauriRuntime()) return;
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().minimize();
  }

  async function handleToggleMaximize() {
    if (!isTauriRuntime()) return;
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const win = getCurrentWindow();
    await win.toggleMaximize();
    setIsMaximized(await win.isMaximized());
  }

  async function handleClose() {
    if (onRequestClose) {
      onRequestClose();
      return;
    }
    if (!isTauriRuntime()) return;
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().close();
  }

  return (
    <header className="topbar frameless-topbar" role="banner" data-tauri-drag-region>
      <div className="topbar-main" data-tauri-drag-region>
        {/* Brand (opens About SpaceLens) */}
        <button
          id="about-brand-btn"
          className="brand-btn"
          onClick={onOpenAbout}
          title="About SpaceLens"
          aria-label="About SpaceLens"
        >
          <div className="brand-mark" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 26 26" fill="none">
              <rect
                width="26"
                height="26"
                rx={theme === 'cyberpunk' ? 5 : 8}
                fill={theme === 'cyberpunk' ? '#090e16' : theme === 'dark' ? '#1c2432' : '#161b26'}
                stroke={theme === 'cyberpunk' ? '#2ce0f0' : undefined}
                strokeWidth={theme === 'cyberpunk' ? 1.15 : undefined}
              />
              <rect x="4" y="4" width="10.5" height="10.5" rx="3" fill={theme === 'cyberpunk' ? '#2ce0f0' : '#5ca2ef'} />
              <rect x="16" y="4" width="6" height="6.5" rx="2.2" fill={theme === 'cyberpunk' ? '#ff456e' : '#e5836b'} />
              <rect x="16" y="12" width="6" height="10" rx="2.2" fill={theme === 'cyberpunk' ? '#42e698' : '#48b8aa'} />
              <rect x="4" y="16" width="10.5" height="6" rx="2.2" fill={theme === 'cyberpunk' ? '#ffe600' : '#e2a74c'} />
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
            {copy?.explorerTab ?? 'Explorer'}
          </button>
          <button
            id="view-archived-tab"
            role="tab"
            aria-selected={activeView === 'archived'}
            className={`view-tab-btn ${activeView === 'archived' ? 'active' : ''}`}
            onClick={() => {
              setDriveMenuOpen(false);
              setSearchOpen(false);
              onViewChange('archived');
            }}
          >
            <Archive size={13} />
            {copy?.archivedTab ?? 'Archived'}
            {archivedCount > 0 && <span className="tab-badge mono">{archivedCount}</span>}
          </button>
        </div>

        {activeView === 'explorer' && (
          <>
            <div className="toolbar-divider" />

        {/* Drive Selector */}
        <div className="drive-picker" ref={pickerRef}>
          <button
            id="drive-selector-btn"
            className="drive-trigger"
            onClick={() => {
              const next = !driveMenuOpen;
              setDriveMenuOpen(next);
              if (next) onRefreshDrives?.();
            }}
            aria-expanded={driveMenuOpen}
            aria-haspopup="listbox"
            title={
              activeDriveDisconnected
                ? `${activeDrive?.label ?? 'Drive'} is disconnected`
                : 'Select drive'
            }
          >
            {activeDriveDisconnected && <span className="status-dot offline" aria-hidden="true" />}
            <DriveKindIcon drive={activeDrive} size={14} />
            <span className="drive-label">
              {activeDrive
                ? activeDrive.id.length === 1
                  ? `${activeDrive.label} (${activeDrive.id}:)`
                  : activeDrive.label
                : 'Select drive'}
            </span>
            {!activeDriveDisconnected && (activeDrive?.supportsMft || scanMode === 'mft') && (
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
                const isActive = activeDrive?.id === drive.id && !activeDriveDisconnected;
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
                        <DriveKindIcon drive={drive} size={14} />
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

        {/* Address bar: slim Back / Forward / Up fused into left edge of breadcrumbs */}
        <div className="address-bar">
          <div className="nav-inline-group">
            <button
              id="nav-back-btn"
              className="nav-inline-btn nav-history-btn"
              disabled={!canGoBack}
              onClick={onGoBack}
              title="Back (Alt+Left / Mouse Back)"
              aria-label="Back"
            >
              <ArrowLeft size={13} />
            </button>
            <button
              id="nav-forward-btn"
              className="nav-inline-btn nav-history-btn"
              disabled={!canGoForward}
              onClick={onGoForward}
              title="Forward (Alt+Right / Mouse Forward)"
              aria-label="Forward"
            >
              <ArrowRight size={13} />
            </button>
            <button
              id="nav-up-btn"
              className="nav-inline-btn"
              disabled={!canGoUp}
              onClick={onGoUp}
              title="Parent folder (Backspace)"
              aria-label="Up one folder"
            >
              <ArrowUp size={13} />
            </button>
          </div>
          <span className="address-sep" aria-hidden="true" />
          <nav className="breadcrumb-bar" aria-label="Folder path" data-tauri-drag-region>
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
        </div>

        {/* Search (collapses into an icon + popover at narrow widths / high zoom) */}
        <div className={`search-wrap ${searchOpen ? 'open' : ''}`} ref={searchWrapRef}>
          <button
            type="button"
            id="compact-search-toggle-btn"
            className={`icon-btn search-toggle-btn ${searchOpen || searchText ? 'active' : ''}`}
            onClick={() => {
              const next = !searchOpen;
              setSearchOpen(next);
              if (next) {
                window.setTimeout(() => {
                  searchInputRef.current?.focus();
                  searchInputRef.current?.select();
                }, 0);
              }
            }}
            title="Search files (/ or Ctrl+K)"
            aria-label="Search files"
            aria-expanded={searchOpen}
          >
            <Search size={15} />
            {searchText && <span className="search-active-dot" aria-hidden="true" />}
          </button>
          <div className="search-box">
            <Search size={14} />
            <input
              ref={searchInputRef}
              id="global-search-input"
              className="search-input"
              type="text"
              value={searchText}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={copy?.searchPlaceholder ?? 'Search (*.iso, >1gb)'}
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
        </div>
          </>
        )}
      </div>

      {/* Unified seamless right-edge chrome: Settings, Minimize, Maximize, Close */}
      <div className="window-controls" role="group" aria-label="Window controls">
        <button
          id="open-settings-btn"
          className="win-ctrl-btn"
          onClick={onOpenSettings}
          title={copy?.settingsTitle ?? 'Settings'}
          aria-label={copy?.settingsTitle ?? 'Settings'}
        >
          <Settings size={14} strokeWidth={1.55} />
        </button>

        <span className="win-ctrl-sep" aria-hidden="true" />

        <button
          id="win-minimize-btn"
          className="win-ctrl-btn"
          onClick={() => void handleMinimize()}
          title="Minimize"
          aria-label="Minimize window"
        >
          <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden="true">
            <line x1="1" y1="5.5" x2="10" y2="5.5" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
          </svg>
        </button>

        <button
          id="win-maximize-btn"
          className="win-ctrl-btn"
          onClick={() => void handleToggleMaximize()}
          title={isMaximized ? 'Restore' : 'Maximize'}
          aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
        >
          {isMaximized ? (
            <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
              <path
                d="M3.2 2.8V1.8C3.2 1.47 3.47 1.2 3.8 1.2H9.2C9.53 1.2 9.8 1.47 9.8 1.8V7.2C9.8 7.53 9.53 7.8 9.2 7.8H8.2"
                stroke="currentColor"
                strokeWidth="1.1"
              />
              <rect x="1.2" y="3.2" width="6.6" height="6.6" rx="0.8" stroke="currentColor" strokeWidth="1.1" />
            </svg>
          ) : (
            <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
              <rect x="1.5" y="1.5" width="8" height="8" rx="0.8" stroke="currentColor" strokeWidth="1.1" />
            </svg>
          )}
        </button>

        <button
          id="win-close-btn"
          className="win-ctrl-btn close"
          onClick={() => void handleClose()}
          title="Close"
          aria-label="Close window"
        >
          <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden="true">
            <line x1="1.8" y1="1.8" x2="9.2" y2="9.2" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
            <line x1="9.2" y1="1.8" x2="1.8" y2="9.2" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </header>
  );
}
