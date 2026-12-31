import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Info, LayoutGrid, Zap } from 'lucide-react';
import type {
  ActiveFilter,
  DiskNode,
  DriveInfo,
  FileCategory,
  FlatFileEntry,
  LayoutMode,
  ScanProgress,
  ScanResult,
  ThemeMode,
} from './types/disk';
import { fetchDrives, isTauriRuntime, revealInFileManager, runDriveScan } from './lib/backend';
import { buildTreeIndex, computeSubtreeStats, getBreadcrumbs } from './lib/treeUtils';
import { formatBytes, formatCount } from './lib/categories';
import { TopBar } from './components/TopBar';
import { CapacityBar } from './components/CapacityBar';
import { Treemap } from './components/Treemap';
import { TreeTable } from './components/TreeTable';
import { InspectorRail, type RailTab } from './components/InspectorRail';
import { ContextMenu, type ContextMenuState } from './components/ContextMenu';

function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem('canopy-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);

  const [zoomId, setZoomId] = useState<number | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  const [zoomTrigger, setZoomTrigger] = useState(0);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [hoveredId, setHoveredId] = useState<number | null>(null);
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>({});
  const [searchText, setSearchText] = useState('');
  const [railTab, setRailTab] = useState<RailTab>('types');
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('split');
  const [splitRatio, setSplitRatio] = useState(0.58);
  const [draggingSplit, setDraggingSplit] = useState(false);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const primaryColRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2300);
  }, []);

  // Apply theme to document root & persist
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('canopy-theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const executeScan = useCallback(async (drive: DriveInfo, animate = true) => {
    setIsScanning(true);
    setScanProgress({
      phase: 'Reading NTFS $MFT',
      recordsScanned: 0,
      totalRecordsEstimate: null,
      elapsedMs: 0,
      percent: 8,
    });
    try {
      const result = await runDriveScan(drive, (p) => setScanProgress(p), animate);
      setScanResult(result);
      setZoomId(result.root.id);
      setHistory([]);
      setSelectedId(result.root.id);
      setHoveredId(null);
      setActiveFilter({});
      setZoomTrigger((t) => t + 1);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Scan failed');
    } finally {
      setIsScanning(false);
      setScanProgress(null);
    }
  }, [showToast]);

  // Initial load
  useEffect(() => {
    let mounted = true;
    fetchDrives().then((list) => {
      if (!mounted || list.length === 0) return;
      setDrives(list);
      // Fast instant initial load so the treemap renders immediately without waiting
      executeScan(list[0], false);
    });
    return () => {
      mounted = false;
    };
  }, [executeScan]);

  const treeIndex = useMemo(
    () => (scanResult ? buildTreeIndex(scanResult.root) : null),
    [scanResult],
  );

  const zoomNode = useMemo<DiskNode | null>(() => {
    if (!scanResult || !treeIndex) return null;
    if (zoomId !== null && treeIndex.byId.has(zoomId)) {
      const n = treeIndex.byId.get(zoomId)!;
      if (n.isDir) return n;
    }
    return scanResult.root;
  }, [scanResult, treeIndex, zoomId]);

  const breadcrumbs = useMemo(() => {
    if (!zoomNode || !treeIndex) return [];
    return getBreadcrumbs(zoomNode.id, treeIndex);
  }, [zoomNode, treeIndex]);

  // Recompute category, extension, and top-file stats for whichever folder is zoomed
  const subtreeStats = useMemo(() => {
    if (!zoomNode) return { extensions: [], categories: [], topFiles: [] };
    return computeSubtreeStats(zoomNode);
  }, [zoomNode]);

  const navigateToFolder = useCallback(
    (targetId: number) => {
      if (!treeIndex) return;
      const target = treeIndex.byId.get(targetId);
      if (!target || !target.isDir || target.id === zoomId) return;
      if (zoomId !== null) setHistory((h) => [...h, zoomId]);
      setZoomId(target.id);
      setSelectedId(target.id);
      setHoveredId(null);
      setZoomTrigger((t) => t + 1);
    },
    [treeIndex, zoomId],
  );

  const handleGoBack = useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const next = prev.slice(0, -1);
      const dest = prev[prev.length - 1];
      setZoomId(dest);
      setSelectedId(dest);
      setZoomTrigger((t) => t + 1);
      return next;
    });
  }, []);

  const handleGoUp = useCallback(() => {
    if (!treeIndex || zoomId === null) return;
    const parentId = treeIndex.parentById.get(zoomId);
    if (parentId !== undefined) navigateToFolder(parentId);
  }, [treeIndex, zoomId, navigateToFolder]);

  // Auto-switch inspector to Search Results when typing a query
  const handleSearchChange = useCallback((val: string) => {
    setSearchText(val);
    if (val.trim().length > 0) setRailTab('files');
  }, []);

  // Resizable split drag handling
  useEffect(() => {
    if (!draggingSplit) return;
    function onMove(e: MouseEvent) {
      const col = primaryColRef.current;
      if (!col) return;
      const bounds = col.getBoundingClientRect();
      const ratio = (e.clientY - bounds.top) / Math.max(1, bounds.height);
      setSplitRatio(Math.max(0.24, Math.min(0.8, ratio)));
    }
    function onUp() {
      setDraggingSplit(false);
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [draggingSplit]);

  // Global keyboard shortcuts
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (e.key === '/' && !isInput) {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (e.key === 'Escape') {
        if (contextMenu) {
          setContextMenu(null);
          return;
        }
        if (searchText) {
          setSearchText('');
          searchInputRef.current?.blur();
          return;
        }
        if (activeFilter.category || activeFilter.ext) {
          setActiveFilter({});
          return;
        }
      }

      if (isInput) return;

      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        handleGoBack();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleGoUp();
      } else if (e.key.toLowerCase() === 't') {
        setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeFilter, contextMenu, handleGoBack, handleGoUp, searchText]);

  const handleToggleCategory = useCallback((category: FileCategory) => {
    setActiveFilter((prev) =>
      prev.category === category && !prev.ext ? {} : { category },
    );
  }, []);

  const handleToggleExt = useCallback((ext: string, _category: FileCategory) => {
    setActiveFilter((prev) => (prev.ext === ext ? {} : { ext }));
  }, []);

  const handleSelectFileResult = useCallback(
    (file: FlatFileEntry) => {
      if (!treeIndex) return;
      const parentId = treeIndex.parentById.get(file.id);
      if (parentId !== undefined && zoomNode && parentId !== zoomNode.id) {
        // Jump into parent only if current zoom does not contain this node
        let cur: number | undefined = parentId;
        let inside = false;
        while (cur !== undefined) {
          if (cur === zoomNode.id) {
            inside = true;
            break;
          }
          cur = treeIndex.parentById.get(cur);
        }
        if (!inside) {
          setZoomId(parentId);
          setZoomTrigger((t) => t + 1);
        }
      }
      setSelectedId(file.id);
    },
    [treeIndex, zoomNode],
  );

  const handleCopyPath = useCallback(
    async (path: string) => {
      try {
        await navigator.clipboard.writeText(path);
        showToast(`Copied path: ${path}`);
      } catch {
        showToast(path);
      }
    },
    [showToast],
  );

  const handleReveal = useCallback(
    async (path: string) => {
      const opened = await revealInFileManager(path);
      if (!opened) {
        showToast('Desktop Explorer reveal runs inside the Tauri app — path copied');
        try {
          await navigator.clipboard.writeText(path);
        } catch {
          // ignore
        }
      }
    },
    [showToast],
  );

  const openContextMenu = useCallback(
    (x: number, y: number, node: DiskNode) => {
      if (!treeIndex) return;
      const path = treeIndex.pathById.get(node.id) ?? node.name;
      setContextMenu({ x, y, node, path });
    },
    [treeIndex],
  );

  const selectedNode =
    selectedId !== null && treeIndex ? (treeIndex.byId.get(selectedId) ?? null) : null;
  const selectedPath =
    selectedNode && treeIndex ? (treeIndex.pathById.get(selectedNode.id) ?? selectedNode.name) : '';

  const isZoomed = Boolean(scanResult && zoomNode && zoomNode.id !== scanResult.root.id);
  const canGoUp = Boolean(
    zoomNode && treeIndex && treeIndex.parentById.has(zoomNode.id),
  );

  return (
    <div className="app-shell">
      <TopBar
        drives={drives}
        activeDrive={scanResult?.drive ?? drives[0] ?? null}
        scanMode={scanResult?.mode ?? 'demo'}
        isScanning={isScanning}
        breadcrumbs={breadcrumbs}
        canGoBack={history.length > 0}
        canGoUp={canGoUp}
        searchText={searchText}
        searchInputRef={searchInputRef}
        layoutMode={layoutMode}
        theme={theme}
        onSelectDrive={(drive) => executeScan(drive, true)}
        onRescan={() => scanResult && executeScan(scanResult.drive, true)}
        onGoBack={handleGoBack}
        onGoUp={handleGoUp}
        onNavigateBreadcrumb={navigateToFolder}
        onSearchChange={handleSearchChange}
        onLayoutChange={setLayoutMode}
        onThemeChange={setTheme}
      />

      {scanResult && zoomNode && (
        <CapacityBar
          drive={scanResult.drive}
          zoomNode={zoomNode}
          isZoomed={isZoomed}
          categories={subtreeStats.categories}
          elapsedMs={scanResult.elapsedMs}
          activeFilter={activeFilter}
          onToggleCategory={handleToggleCategory}
          onClearFilter={() => {
            setActiveFilter({});
            setSearchText('');
          }}
        />
      )}

      <main className="workspace">
        <div className="primary-column" ref={primaryColRef}>
          {layoutMode !== 'tree' && scanResult && zoomNode && treeIndex && (
            <section
              className="treemap-pane glass-panel"
              style={{
                flex: layoutMode === 'map' ? '1 1 auto' : `0 0 ${Math.round(splitRatio * 100)}%`,
              }}
              aria-label="Treemap visualization"
            >
              <div className="pane-header">
                <div className="pane-title">
                  <LayoutGrid size={13} />
                  Treemap
                  <span className="pane-subtitle">
                    · Click to select, double-click folder to zoom
                  </span>
                </div>
                <span className="pane-subtitle mono">
                  {formatBytes(zoomNode.size)} · {formatCount(zoomNode.files)} files
                </span>
              </div>
              <Treemap
                root={zoomNode}
                driveTotalBytes={scanResult.drive.totalBytes}
                index={treeIndex}
                theme={theme}
                selectedId={selectedId}
                hoveredId={hoveredId}
                activeFilter={activeFilter}
                searchText={searchText}
                isScanning={isScanning}
                scanProgress={scanProgress}
                zoomTrigger={zoomTrigger}
                onSelect={setSelectedId}
                onHover={setHoveredId}
                onZoom={(node) => navigateToFolder(node.id)}
                onContextMenu={openContextMenu}
              />
            </section>
          )}

          {layoutMode === 'split' && (
            <div
              className={`split-handle ${draggingSplit ? 'dragging' : ''}`}
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize treemap and folder tree"
              onMouseDown={(e) => {
                e.preventDefault();
                setDraggingSplit(true);
              }}
            />
          )}

          {layoutMode !== 'map' && scanResult && zoomNode && treeIndex && (
            <div style={{ flex: 1, minHeight: 150, display: 'flex', flexDirection: 'column' }}>
              <TreeTable
                root={zoomNode}
                index={treeIndex}
                selectedId={selectedId}
                hoveredId={hoveredId}
                activeFilter={activeFilter}
                searchText={searchText}
                onSelect={setSelectedId}
                onHover={setHoveredId}
                onZoom={(node) => navigateToFolder(node.id)}
                onContextMenu={openContextMenu}
              />
            </div>
          )}
        </div>

        <InspectorRail
          tab={railTab}
          onTabChange={setRailTab}
          categories={subtreeStats.categories}
          extensions={subtreeStats.extensions}
          files={subtreeStats.topFiles}
          activeFilter={activeFilter}
          searchText={searchText}
          selectedId={selectedId}
          onToggleCategory={handleToggleCategory}
          onToggleExt={handleToggleExt}
          onClearFilter={() => {
            setActiveFilter({});
            setSearchText('');
          }}
          onSelectFile={handleSelectFileResult}
          onHoverFile={setHoveredId}
        />
      </main>

      <footer className="status-bar">
        <div className="status-left">
          {scanResult?.mode === 'mft' || !isTauriRuntime() ? (
            <span className="mft-pill">
              <Zap size={9} fill="currentColor" strokeWidth={0} />
              {isTauriRuntime() ? 'NTFS MFT Active' : 'Preview Mode · NTFS MFT Engine Ready'}
            </span>
          ) : (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                color: scanResult?.warning ? 'var(--cat-image)' : undefined,
              }}
              title={scanResult?.warning ?? 'Using parallel filesystem fallback'}
            >
              <Info size={12} />
              {scanResult?.warning ? 'Fallback Mode (hover for reason)' : 'Parallel FS Fallback'}
            </span>
          )}
          {selectedNode && (
            <span className="status-selection mono" title={selectedPath}>
              {selectedPath} ({formatBytes(selectedNode.size)})
            </span>
          )}
        </div>

        <div className="status-right">
          <span className="shortcut-pill hide-md">
            <span className="kbd-hint">/</span> search
          </span>
          <span className="shortcut-pill hide-md">
            <span className="kbd-hint">⌫</span> up
          </span>
          <span className="shortcut-pill hide-md">
            <span className="kbd-hint">T</span> theme
          </span>
        </div>
      </footer>

      {contextMenu && (
        <ContextMenu
          menu={contextMenu}
          hasFilter={Boolean(activeFilter.category || activeFilter.ext)}
          onClose={() => setContextMenu(null)}
          onZoom={(node) => navigateToFolder(node.id)}
          onCopyPath={handleCopyPath}
          onReveal={handleReveal}
          onFilterExt={(ext) => setActiveFilter({ ext })}
          onClearFilter={() => setActiveFilter({})}
        />
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          <Check size={13} style={{ color: 'var(--badge-mft-text)' }} />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

export default App;
