import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Flame, HelpCircle, Info, LayoutGrid, Loader2, ShieldAlert, Unplug, X, Zap } from 'lucide-react';
import type {
  ActiveFilter,
  ArchiveProgress,
  ArchiveTarget,
  ArchivedItem,
  DeleteItemResult,
  DiskNode,
  DriveInfo,
  FileCategory,
  FlatFileEntry,
  LayoutMode,
  PausedRestore,
  QueuedTransfer,
  RestoreConflictMode,
  ScanProgress,
  ScanResult,
  ThemeMode,
} from './types/disk';
import {
  addArchiveTarget,
  archiveItem,
  breakArchiveAssociation,
  cancelActiveScan,
  cancelArchiveTransfer,
  detectFallbackPlatform,
  discardInterruptedArchive,
  discardRestorePartial,
  fetchAdminStatus,
  fetchDrives,
  fetchPlatform,
  fetchSystemAccentColor,
  finalizeDeletedArchive,
  getOsScale,
  isTauriRuntime,
  listArchiveTargets,
  listArchivedItems,
  listenDrivesChanged,
  pauseArchiveTransfer,
  permanentlyDeleteItems,
  refreshArchiveHealth,
  removeArchiveTarget,
  restoreItem,
  resumeArchiveItem,
  revealInFileManager,
  runDriveScan,
  setBandwidthLimit,
  setUiZoom,
  trashItems,
  updateArchiveTarget,
  type AppPlatform,
} from './lib/backend';
import { applyAccentPalette } from './lib/accentColor';
import { isValidTheme } from './lib/themes';
import {
  buildIsolatedSubtree,
  buildTreeIndex,
  computeSearchResults,
  computeStaleStats,
  computeSubtreeStats,
  getBreadcrumbs,
  parseSearchQuery,
  pruneNodesByIds,
} from './lib/treeUtils';
import { CATEGORY_META, formatBytes, formatCount } from './lib/categories';
import { getProtectedInfo } from './lib/protectedPaths';
import {
  isCustomNetworkShareId,
  loadSavedNetworkShares,
  saveNetworkShares,
  shareToDriveInfo,
  type SavedNetworkShare,
} from './lib/networkShares';
import {
  checkForUpdates,
  GITHUB_REPO_URL,
  type UpdateCheckResult,
} from './lib/updateChecker';
import { TopBar, type AppView } from './components/TopBar';
import { CapacityBar } from './components/CapacityBar';
import { Treemap } from './components/Treemap';
import { TreeTable } from './components/TreeTable';
import { InspectorRail, type RailTab } from './components/InspectorRail';
import { ContextMenu, type ContextMenuState } from './components/ContextMenu';
import { ArchivedView } from './components/ArchivedView';
import { DisksView } from './components/DisksView';
import { ArchiveSettingsModal } from './components/ArchiveSettingsModal';
import { SettingsModal } from './components/SettingsModal';
import { TransfersModal } from './components/TransfersModal';
import { RestoreConflictDialog } from './components/RestoreConflictDialog';
import { NotificationStack, type AppNotification } from './components/NotificationStack';
import { SearchOverlay } from './components/SearchOverlay';
import {
  AboutDialog,
  DeleteConfirmDialog,
  DeleteErrorsDialog,
} from './components/ConfirmDialog';

function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem('spacelens-theme');
    if (isValidTheme(saved)) return saved;
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

interface PendingDelete {
  ids: number[];
  paths: string[];
  totalBytes: number;
  permanent: boolean;
}

interface DeleteErrorReport {
  succeededCount: number;
  reclaimedBytes: number;
  failures: DeleteItemResult[];
}

interface PendingRestoreConflict {
  item: ArchivedItem;
  existingPath: string;
  isDir: boolean;
}

interface DisconnectedDriveState {
  drive: DriveInfo;
  midScan: boolean;
}

function driveIdentityKey(d: DriveInfo): string {
  return `${d.id}|${d.volumeSerial ?? d.label}`;
}

function isSameMountedDrive(a: DriveInfo, b: DriveInfo): boolean {
  if (a.id !== b.id) return false;
  if (a.volumeSerial && b.volumeSerial) return a.volumeSerial === b.volumeSerial;
  return true;
}

function errorText(err: unknown, fallback: string): string {
  if (typeof err === 'string' && err.trim()) return err;
  if (err instanceof Error && err.message.trim()) return err.message;
  return fallback;
}

function isNetworkSharePath(path: string): boolean {
  const p = path.trim();
  return p.startsWith('\\\\') || p.startsWith('//');
}

function clampUiScale(percent: number): number {
  if (!Number.isFinite(percent)) return 100;
  return Math.max(60, Math.min(200, Math.round(percent / 10) * 10));
}

function getInitialUiScale(): number {
  try {
    const raw = localStorage.getItem('spacelens-ui-scale');
    if (raw) return clampUiScale(Number(raw));
  } catch {
    // ignore storage errors
  }
  return 100;
}

function getInitialBandwidthLimit(): number {
  try {
    const raw = localStorage.getItem('spacelens-bw-limit-mb');
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 0) return Math.min(1000, Math.round(n));
  } catch {
    // ignore storage errors
  }
  return 0;
}

function getInitialMaxConcurrent(): number {
  try {
    const raw = localStorage.getItem('spacelens-max-concurrent');
    const n = Number.parseInt(raw ?? '', 10);
    if (Number.isFinite(n) && n >= 1 && n <= 20) return n;
  } catch {
    // ignore storage errors
  }
  return 3;
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [uiScale, setUiScale] = useState<number>(getInitialUiScale);
  const [osScale, setOsScale] = useState<number>(1);
  const uiScaleRef = useRef<number>(uiScale);
  const [bandwidthLimitMb, setBandwidthLimitMb] = useState<number>(getInitialBandwidthLimit);
  const [maxConcurrentTransfers, setMaxConcurrentTransfers] = useState<number>(getInitialMaxConcurrent);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [platform, setPlatform] = useState<AppPlatform>(detectFallbackPlatform);
  const [systemAccent, setSystemAccent] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<AppView>('explorer');

  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [disconnectedDrive, setDisconnectedDrive] = useState<DisconnectedDriveState | null>(null);
  const [drivePickerSignal, setDrivePickerSignal] = useState(0);

  const [zoomId, setZoomId] = useState<number | null>(null);
  const [backStack, setBackStack] = useState<number[]>([]);
  const [forwardStack, setForwardStack] = useState<number[]>([]);
  const [zoomTrigger, setZoomTrigger] = useState(0);

  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const [primarySelectedId, setPrimarySelectedId] = useState<number | null>(null);
  const [hoveredId, setHoveredId] = useState<number | null>(null);
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>({});
  const [isolatedFilter, setIsolatedFilter] = useState<ActiveFilter | null>(null);
  const [mapViewMode, setMapViewMode] = useState<'treemap' | 'heatmap'>('treemap');
  const [staleDays, setStaleDays] = useState<90 | 180 | 365 | 730>(180);
  const [heatmapNowMs, setHeatmapNowMs] = useState<number>(() => Date.now());
  const [searchText, setSearchText] = useState('');
  const deferredSearchText = useDeferredValue(searchText);
  const [searchOpen, setSearchOpen] = useState(false);
  const [railTab, setRailTab] = useState<RailTab>('types');
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('split');
  const [splitRatio, setSplitRatio] = useState(0.58);
  const [draggingSplit, setDraggingSplit] = useState(false);

  // Archive & Restore state
  const [archiveTargets, setArchiveTargets] = useState<ArchiveTarget[]>([]);
  const [archivedItems, setArchivedItems] = useState<ArchivedItem[]>([]);
  const [activeTransfers, setActiveTransfers] = useState<Record<string, ArchiveProgress>>({});
  const [queuedTransfers, setQueuedTransfers] = useState<QueuedTransfer[]>([]);
  const [pausedRestores, setPausedRestores] = useState<Record<string, PausedRestore>>({});
  const [isRefreshingArchive, setIsRefreshingArchive] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [archiveSettingsOpen, setArchiveSettingsOpen] = useState(false);
  const [transfersOpen, setTransfersOpen] = useState(false);
  const [pendingArchiveDelete, setPendingArchiveDelete] = useState<{
    item: ArchivedItem;
    permanent: boolean;
    networkShare: boolean;
  } | null>(null);
  const [closePromptOpen, setClosePromptOpen] = useState(false);
  const [restoreConflict, setRestoreConflict] = useState<PendingRestoreConflict | null>(null);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [deleteErrors, setDeleteErrors] = useState<DeleteErrorReport | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [savedShares, setSavedShares] = useState<SavedNetworkShare[]>(() =>
    loadSavedNetworkShares(),
  );
  const [updateState, setUpdateState] = useState<UpdateCheckResult>({
    status: 'idle',
    latestVersion: null,
    releaseUrl: `${GITHUB_REPO_URL}/releases/latest`,
  });

  const primaryColRef = useRef<HTMLDivElement | null>(null);
  const notifSeqRef = useRef(0);
  const scanAbortRef = useRef<AbortController | null>(null);
  const preScanResultRef = useRef<ScanResult | null>(null);
  const scanResultRef = useRef<ScanResult | null>(null);
  const knownDrivesRef = useRef<Set<string> | null>(null);
  const drivesRefreshInFlightRef = useRef(false);
  const drivesRefreshQueuedRef = useRef(false);
  const activeViewRef = useRef<AppView>('explorer');
  const disconnectedDriveRef = useRef<DisconnectedDriveState | null>(null);
  const activeTransfersRef = useRef<Record<string, ArchiveProgress>>({});
  const inFlightKeysRef = useRef<Set<string>>(new Set());
  const queuedTransfersRef = useRef<QueuedTransfer[]>([]);
  const maxConcurrentRef = useRef<number>(maxConcurrentTransfers);
  const drainQueueRef = useRef<() => void>(() => {});
  const allowCloseRef = useRef(false);

  useEffect(() => {
    scanResultRef.current = scanResult;
  }, [scanResult]);

  useEffect(() => {
    activeViewRef.current = activeView;
  }, [activeView]);

  useEffect(() => {
    disconnectedDriveRef.current = disconnectedDrive;
  }, [disconnectedDrive]);

  useEffect(() => {
    activeTransfersRef.current = activeTransfers;
  }, [activeTransfers]);

  useEffect(() => {
    queuedTransfersRef.current = queuedTransfers;
  }, [queuedTransfers]);

  useEffect(() => {
    maxConcurrentRef.current = maxConcurrentTransfers;
  }, [maxConcurrentTransfers]);

  useEffect(() => {
    void setBandwidthLimit(bandwidthLimitMb);
    try {
      localStorage.setItem('spacelens-bw-limit-mb', String(bandwidthLimitMb));
    } catch {
      // ignore storage errors
    }
  }, [bandwidthLimitMb]);

  useEffect(() => {
    void fetchAdminStatus().then(setIsAdmin).catch(() => {});
  }, []);

  // Intercept OS window close (Alt+F4, taskbar close, etc.) while transfers are running.
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void (async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const win = getCurrentWindow();
        const un = await win.onCloseRequested((ev) => {
          if (!allowCloseRef.current && Object.keys(activeTransfersRef.current).length > 0) {
            ev.preventDefault();
            setClosePromptOpen(true);
          }
        });
        if (active) unlisten = un;
        else un();
      } catch {
        // ignore outside Tauri window context
      }
    })();
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const dismissNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const pushNotification = useCallback(
    (notif: Omit<AppNotification, 'revision' | 'durationMs'> & { durationMs?: number }) => {
      const durationMs = notif.durationMs ?? 8000;
      setNotifications((prev) => {
        const idx = prev.findIndex((n) => n.id === notif.id);
        if (idx >= 0) {
          // Update existing notification in place (no remount, no animation flash, timeout extended).
          const next = [...prev];
          next[idx] = {
            ...next[idx],
            ...notif,
            durationMs,
            revision: next[idx].revision + 1,
          };
          return next;
        }
        return [...prev, { ...notif, durationMs, revision: 1 }];
      });
    },
    [],
  );

  const showToast = useCallback(
    (msg: string) => {
      notifSeqRef.current += 1;
      pushNotification({
        id: `status-${notifSeqRef.current}`,
        kind: 'info',
        title: msg,
        icon: 'check',
        durationMs: 6500,
      });
    },
    [pushNotification],
  );

  // Apply theme to document root & persist (SpaceLens key, no alias).
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('spacelens-theme', theme);
    } catch {
      // ignore
    }
    applyAccentPalette(systemAccent, theme);
  }, [theme, systemAccent]);

  useEffect(() => {
    uiScaleRef.current = uiScale;
  }, [uiScale]);

  // Read OS DPI scale once and restore saved UI zoom multiplier without popping a launch toast.
  useEffect(() => {
    let active = true;
    void getOsScale().then((scale) => {
      if (active) setOsScale(scale);
    });
    const initial = uiScaleRef.current;
    if (initial !== 100) {
      void setUiZoom(initial).catch(() => {
        // ignore if unsupported
      });
    }
    return () => {
      active = false;
    };
  }, []);

  const applyUiScale = useCallback(
    (nextPercent: number, notify = true) => {
      const clamped = clampUiScale(nextPercent);
      const changed = clamped !== uiScaleRef.current;
      uiScaleRef.current = clamped;
      setUiScale(clamped);
      try {
        localStorage.setItem('spacelens-ui-scale', String(clamped));
      } catch {
        // ignore storage errors
      }
      void setUiZoom(clamped).catch(() => {
        // ignore if unsupported
      });
      if (notify && changed) {
        pushNotification({
          id: 'ui-zoom',
          kind: 'info',
          title: `UI scale: ${clamped}%`,
          message: 'Ctrl + 0 to reset',
          icon: 'zoom',
          durationMs: 5000,
        });
      }
    },
    [pushNotification],
  );

  // Read OS platform and Windows user accent color once at startup, asynchronously (non-blocking, no watcher).
  useEffect(() => {
    let active = true;
    void fetchPlatform().then((p) => {
      if (active) setPlatform(p);
    });
    void fetchSystemAccentColor().then((hex) => {
      if (active && hex) setSystemAccent(hex);
    });
    return () => {
      active = false;
    };
  }, []);

  const loadArchiveState = useCallback(async () => {
    try {
      const [targets, items] = await Promise.all([listArchiveTargets(), listArchivedItems()]);
      setArchiveTargets(targets);
      setArchivedItems(items);
    } catch {
      // keep silent on initial load if DB isn't ready
    }
  }, []);

  const handleRefreshArchiveHealth = useCallback(async () => {
    setIsRefreshingArchive(true);
    try {
      const [targets, items] = await Promise.all([listArchiveTargets(), refreshArchiveHealth()]);
      setArchiveTargets(targets);
      setArchivedItems(items);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Health check failed');
    } finally {
      setIsRefreshingArchive(false);
    }
  }, [showToast]);

  const handleViewChange = useCallback(
    (view: AppView) => {
      setActiveView(view);
      if (view === 'archived') {
        void handleRefreshArchiveHealth();
      }
    },
    [handleRefreshArchiveHealth],
  );

  const handleCancelScan = useCallback(() => {
    if (!scanAbortRef.current) return;
    scanAbortRef.current.abort();
    scanAbortRef.current = null;
    void cancelActiveScan();
    setIsScanning(false);
    setScanProgress(null);
    const prev = preScanResultRef.current;
    setScanResult(prev);
    if (prev) {
      setZoomId(prev.root.id);
      setBackStack([]);
      setForwardStack([]);
    }
    showToast('Scan cancelled');
  }, [showToast]);

  const executeScan = useCallback(
    async (drive: DriveInfo) => {
      if (scanAbortRef.current) {
        scanAbortRef.current.abort();
        void cancelActiveScan();
      }

      const controller = new AbortController();
      scanAbortRef.current = controller;
      preScanResultRef.current = scanResultRef.current;

      setDisconnectedDrive(null);
      setIsScanning(true);
      setScanProgress({
        phase: 'Scanning…',
        recordsScanned: 0,
        totalRecordsEstimate: null,
        elapsedMs: 0,
        percent: 4,
      });

      try {
        const result = await runDriveScan(drive, {
          signal: controller.signal,
          onProgress: (p) => {
            if (!controller.signal.aborted) setScanProgress(p);
          },
          onPartial: (partial) => {
            if (controller.signal.aborted) return;
            setScanResult(partial);
            setZoomId((cur) => (cur === null || cur === partial.root.id ? partial.root.id : cur));
          },
        });
        if (controller.signal.aborted) return;
        setScanResult(result);
        setZoomId(result.root.id);
        setBackStack([]);
        setForwardStack([]);
        setSelectedIds(new Set([result.root.id]));
        setPrimarySelectedId(result.root.id);
        setHoveredId(null);
        setActiveFilter({});
        setZoomTrigger((t) => t + 1);
      } catch (err) {
        if (controller.signal.aborted) return;
        const msg = err instanceof Error ? err.message : 'Scan failed';
        if (msg !== 'Scan cancelled') {
          showToast(msg);
        }
        if (preScanResultRef.current) {
          setScanResult(preScanResultRef.current);
        }
      } finally {
        if (scanAbortRef.current === controller) {
          scanAbortRef.current = null;
          setIsScanning(false);
          setScanProgress(null);
        }
      }
    },
    [showToast],
  );

  const refreshDrives = useCallback(async () => {
    if (drivesRefreshInFlightRef.current) {
      drivesRefreshQueuedRef.current = true;
      return;
    }
    drivesRefreshInFlightRef.current = true;
    try {
      do {
        drivesRefreshQueuedRef.current = false;
        const nextDrives = await fetchDrives();
        const nextKeys = new Set(nextDrives.map(driveIdentityKey));
        const prevKeys = knownDrivesRef.current;

        setDrives(nextDrives);
        knownDrivesRef.current = nextKeys;

        if (prevKeys) {
          const added = nextDrives.filter((d) => !prevKeys.has(driveIdentityKey(d)));
          let removedAny = false;
          for (const k of prevKeys) {
            if (!nextKeys.has(k)) {
              removedAny = true;
              break;
            }
          }

          if (added.length > 0) {
            const newest = added[added.length - 1];
            const idPart = newest.id.length === 1 ? `${newest.id}:` : newest.path;
            const sizePart = newest.totalBytes > 0 ? ` · ${formatBytes(newest.totalBytes)}` : '';
            const fsPart = newest.fsType && newest.fsType !== 'POSIX' ? ` · ${newest.fsType}` : '';
            pushNotification({
              id: `drive-${driveIdentityKey(newest)}`,
              kind: 'drive',
              title: 'New drive detected',
              message: `${newest.label} (${idPart})${sizePart}${fsPart}`,
              icon: newest.isRemovable ? 'usb' : 'hdd',
              durationMs: 8000,
              action: {
                id: 'drive-toast-scan-btn',
                label: 'Scan',
                onClick: () => {
                  setActiveView('explorer');
                  void executeScan(newest);
                },
              },
            });
          }

          // If on the Archived tab, re-check target health when drives arrive or leave.
          if ((added.length > 0 || removedAny) && activeViewRef.current === 'archived') {
            void handleRefreshArchiveHealth();
          }
        }

        const activeScan = scanResultRef.current;
        if (
          activeScan &&
          activeScan.mode !== 'demo' &&
          !isCustomNetworkShareId(activeScan.drive.id)
        ) {
          const stillConnected = nextDrives.some((d) => isSameMountedDrive(d, activeScan.drive));
          if (!stillConnected && !disconnectedDriveRef.current) {
            const wasScanning = Boolean(scanAbortRef.current);
            if (scanAbortRef.current) {
              scanAbortRef.current.abort();
              scanAbortRef.current = null;
              void cancelActiveScan();
              setIsScanning(false);
              setScanProgress(null);
            }
            setDisconnectedDrive({ drive: activeScan.drive, midScan: wasScanning });
          } else if (stillConnected && disconnectedDriveRef.current) {
            setDisconnectedDrive(null);
          }
        }
      } while (drivesRefreshQueuedRef.current);
    } catch {
      // ignore transient enumeration failures
    } finally {
      drivesRefreshInFlightRef.current = false;
      drivesRefreshQueuedRef.current = false;
    }
  }, [executeScan, handleRefreshArchiveHealth, pushNotification]);

  // Launch freeze fix: allow UI init + first paint to complete BEFORE fetching drives, archive state, or scanning.
  useEffect(() => {
    let cancelled = false;
    let unlistenDrives: (() => void) | undefined;
    const rafId = window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        if (cancelled) return;
        void loadArchiveState();
        void fetchDrives().then((list) => {
          if (cancelled || list.length === 0) return;
          knownDrivesRef.current = new Set(list.map(driveIdentityKey));
          setDrives(list);
          void executeScan(list[0]);
        });
        void listenDrivesChanged(() => {
          if (!cancelled) void refreshDrives();
        }).then((un) => {
          if (cancelled) un();
          else unlistenDrives = un;
        });
      }, 0);
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      unlistenDrives?.();
      scanAbortRef.current?.abort();
    };
  }, [executeScan, loadArchiveState, refreshDrives]);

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

  const subtreeStats = useMemo(() => {
    if (!zoomNode) return { extensions: [], categories: [], topFiles: [] };
    return computeSubtreeStats(zoomNode);
  }, [zoomNode]);

  const parsedSearchQuery = useMemo(
    () => parseSearchQuery(deferredSearchText),
    [deferredSearchText],
  );

  const searchState = useMemo(() => {
    if (!zoomNode) {
      return {
        hasFiltering: false,
        hasQuery: false,
        matchedIds: new Set<number>(),
        matchingFiles: [] as FlatFileEntry[],
        matchedBytes: 0,
        matchedCount: 0,
        extensions: [],
        categories: [],
      };
    }
    return computeSearchResults(zoomNode, activeFilter, parsedSearchQuery);
  }, [zoomNode, activeFilter, parsedSearchQuery]);

  const staleLabel = useMemo(() => {
    switch (staleDays) {
      case 90:
        return '> 3m';
      case 180:
        return '> 6m';
      case 365:
        return '> 1y';
      case 730:
        return '> 2y';
    }
  }, [staleDays]);

  const staleCutoffMs = useMemo(
    () => (mapViewMode === 'heatmap' ? heatmapNowMs - staleDays * 86_400_000 : 0),
    [mapViewMode, heatmapNowMs, staleDays],
  );

  const staleStats = useMemo(() => {
    if (!zoomNode || mapViewMode !== 'heatmap') return null;
    return computeStaleStats(zoomNode, staleCutoffMs, activeFilter);
  }, [zoomNode, mapViewMode, staleCutoffMs, activeFilter]);

  const treemapDisplayRoot = useMemo(() => {
    if (!zoomNode) return null;
    if (!isolatedFilter || (!isolatedFilter.category && !isolatedFilter.ext)) return zoomNode;
    return buildIsolatedSubtree(zoomNode, isolatedFilter);
  }, [zoomNode, isolatedFilter]);

  const isolatedLabel = useMemo(() => {
    if (!isolatedFilter) return null;
    if (isolatedFilter.ext) return isolatedFilter.ext === '(no ext)' ? '(no ext)' : `.${isolatedFilter.ext}`;
    if (isolatedFilter.category) return CATEGORY_META[isolatedFilter.category].label;
    return null;
  }, [isolatedFilter]);

  const matchedIdsOrNull = searchState.hasFiltering ? searchState.matchedIds : null;

  const handleSelectNode = useCallback((id: number, additive = false) => {
    setPrimarySelectedId(id);
    setSelectedIds((prev) => {
      if (!additive) return new Set([id]);
      const next = new Set(prev);
      if (next.has(id) && next.size > 1) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const navigateToFolder = useCallback(
    (targetId: number) => {
      if (!treeIndex) return;
      const target = treeIndex.byId.get(targetId);
      if (!target || !target.isDir || target.id === zoomId) return;
      if (zoomId !== null) {
        setBackStack((prev) => [...prev, zoomId]);
        setForwardStack([]);
      }
      setZoomId(target.id);
      setSelectedIds(new Set([target.id]));
      setPrimarySelectedId(target.id);
      setHoveredId(null);
      setZoomTrigger((t) => t + 1);
    },
    [treeIndex, zoomId],
  );

  const handleGoBack = useCallback(() => {
    if (backStack.length === 0) return;
    const dest = backStack[backStack.length - 1];
    setBackStack((prev) => prev.slice(0, -1));
    if (zoomId !== null) {
      setForwardStack((fwd) => [...fwd, zoomId]);
    }
    setZoomId(dest);
    setSelectedIds(new Set([dest]));
    setPrimarySelectedId(dest);
    setHoveredId(null);
    setZoomTrigger((t) => t + 1);
  }, [backStack, zoomId]);

  const handleGoForward = useCallback(() => {
    if (forwardStack.length === 0) return;
    const dest = forwardStack[forwardStack.length - 1];
    setForwardStack((prev) => prev.slice(0, -1));
    if (zoomId !== null) {
      setBackStack((bk) => [...bk, zoomId]);
    }
    setZoomId(dest);
    setSelectedIds(new Set([dest]));
    setPrimarySelectedId(dest);
    setHoveredId(null);
    setZoomTrigger((t) => t + 1);
  }, [forwardStack, zoomId]);

  const handleGoUp = useCallback(() => {
    if (!treeIndex || zoomId === null) return;
    const parentId = treeIndex.parentById.get(zoomId);
    if (parentId !== undefined) navigateToFolder(parentId);
  }, [treeIndex, zoomId, navigateToFolder]);

  const handleSearchChange = useCallback((val: string) => {
    setSearchText(val);
    if (val.trim().length > 0) setRailTab('files');
  }, []);

  const pruneTreeAfterRemoval = useCallback(
    (removedIds: Set<number>, reclaimedBytes: number) => {
      if (!scanResult || removedIds.size === 0) return;
      const nextRoot = pruneNodesByIds(scanResult.root, removedIds);
      const nextStats = computeSubtreeStats(nextRoot);
      const updatedDrive: DriveInfo = {
        ...scanResult.drive,
        usedBytes: Math.max(0, scanResult.drive.usedBytes - reclaimedBytes),
        freeBytes:
          scanResult.drive.totalBytes > 0
            ? Math.min(scanResult.drive.totalBytes, scanResult.drive.freeBytes + reclaimedBytes)
            : scanResult.drive.freeBytes + reclaimedBytes,
      };
      setScanResult({
        ...scanResult,
        drive: updatedDrive,
        root: nextRoot,
        totalFiles: nextRoot.files,
        totalFolders: nextRoot.folders,
        extensions: nextStats.extensions,
        topFiles: nextStats.topFiles.slice(0, 250),
      });
      setSelectedIds(new Set());
      setPrimarySelectedId(null);
      if (zoomId !== null && removedIds.has(zoomId)) {
        setZoomId(nextRoot.id);
      }
    },
    [scanResult, zoomId],
  );

  // Archive & transfer queue workflow
  const executeArchiveJob = useCallback(
    async (
      sourcePath: string,
      targetId: string,
      sizeBytes: number,
      fileCount: number,
      isDir: boolean,
      nodeId?: number,
    ) => {
      const key = `archive:${sourcePath}`;
      inFlightKeysRef.current.add(key);
      let refreshedInProgressRow = false;
      setActiveTransfers((prev) => ({
        ...prev,
        [key]: {
          op: 'archive',
          itemPath: sourcePath,
          bytesCopied: 0,
          totalBytes: sizeBytes,
          filesCopied: 0,
          totalFiles: fileCount,
        },
      }));
      try {
        const created = await archiveItem(
          sourcePath,
          targetId,
          (p) => {
            setActiveTransfers((prev) => ({
              ...prev,
              [key]: prev[key]?.stopping
                ? { ...p, stopping: prev[key].stopping, stoppingAt: prev[key].stoppingAt, bytesPerSec: 0 }
                : p,
            }));
            if (!refreshedInProgressRow && p.itemId) {
              refreshedInProgressRow = true;
              void listArchivedItems()
                .then((items) => setArchivedItems(items))
                .catch(() => {});
            }
          },
          { isDir, sizeBytes, fileCount },
        );
        if (nodeId !== undefined) pruneTreeAfterRemoval(new Set([nodeId]), sizeBytes);
        setArchivedItems((prev) => [created, ...prev.filter((i) => i.id !== created.id)]);
        showToast(
          `Archived to ${created.targetLabel} · ${formatBytes(sizeBytes)} freed locally`,
        );
      } catch (err) {
        const msg = errorText(err, 'Archive failed');
        showToast(
          msg === 'Archive paused' ? 'Archive paused — progress saved for resume' : msg,
        );
        void loadArchiveState();
      } finally {
        inFlightKeysRef.current.delete(key);
        setActiveTransfers((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
        drainQueueRef.current();
      }
    },
    [pruneTreeAfterRemoval, loadArchiveState, showToast],
  );

  const executeRestoreJob = useCallback(
    async (
      item: ArchivedItem,
      mode: RestoreConflictMode,
      customDestDir?: string,
      initialBytes = 0,
    ) => {
      const key = `restore:${item.id}`;
      inFlightKeysRef.current.add(key);
      let lastProgress: ArchiveProgress = {
        itemId: item.id,
        op: 'restore',
        itemPath: item.sourcePath,
        bytesCopied: initialBytes,
        totalBytes: item.sizeBytes,
        filesCopied: 0,
        totalFiles: item.fileCount,
        resumedFromBytes: initialBytes > 0 ? initialBytes : undefined,
        phase: initialBytes > 0 ? 'verifying' : undefined,
      };
      setPausedRestores((prev) => {
        if (!prev[item.id]) return prev;
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      setActiveTransfers((prev) => ({
        ...prev,
        [key]: lastProgress,
      }));
      try {
        const resp = await restoreItem(item.id, mode, customDestDir, (p) => {
          setActiveTransfers((prev) => {
            const cur = prev[key];
            const keepBytes =
              p.phase === 'verifying' && cur && cur.bytesCopied > p.bytesCopied
                ? cur.bytesCopied
                : p.bytesCopied;
            const nextProg: ArchiveProgress = cur?.stopping
              ? {
                  ...p,
                  bytesCopied: keepBytes,
                  stopping: cur.stopping,
                  stoppingAt: cur.stoppingAt,
                  bytesPerSec: 0,
                }
              : { ...p, bytesCopied: keepBytes };
            lastProgress = nextProg;
            return { ...prev, [key]: nextProg };
          });
        });
        if (resp.outcome === 'conflict') {
          setRestoreConflict({
            item,
            existingPath: resp.existingPath,
            isDir: resp.isDir,
          });
          return;
        }
        setArchivedItems((prev) => prev.filter((i) => i.id !== item.id));
        showToast(`Restored to ${resp.restoredPath} (${formatBytes(resp.sizeBytes)})`);
      } catch (err) {
        const msg = errorText(err, 'Restore failed');
        if (msg === 'Restore paused') {
          setPausedRestores((prev) => ({
            ...prev,
            [item.id]: {
              item,
              conflictMode: mode,
              customDestDir,
              bytesCopied: lastProgress.bytesCopied,
              totalBytes: lastProgress.totalBytes || item.sizeBytes,
              filesCopied: lastProgress.filesCopied,
              totalFiles: lastProgress.totalFiles || item.fileCount,
            },
          }));
          showToast('Restore paused — progress saved for resume');
        } else {
          showToast(msg);
          void handleRefreshArchiveHealth();
        }
      } finally {
        inFlightKeysRef.current.delete(key);
        setActiveTransfers((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
        drainQueueRef.current();
      }
    },
    [handleRefreshArchiveHealth, showToast],
  );

  const executeResumeJob = useCallback(
    async (item: ArchivedItem) => {
      const key = `resume:${item.id}`;
      inFlightKeysRef.current.add(key);
      setArchivedItems((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, status: 'in_progress' } : i)),
      );
      const initialBytes = item.bytesCopied ?? 0;
      setActiveTransfers((prev) => ({
        ...prev,
        [key]: {
          itemId: item.id,
          op: 'archive',
          itemPath: item.sourcePath,
          bytesCopied: initialBytes,
          totalBytes: item.sizeBytes,
          filesCopied: 0,
          totalFiles: item.fileCount,
          resumedFromBytes: initialBytes,
          phase: initialBytes > 0 ? 'verifying' : undefined,
        },
      }));
      try {
        const completed = await resumeArchiveItem(item.id, (p) => {
          setActiveTransfers((prev) => {
            const cur = prev[key];
            const keepBytes =
              p.phase === 'verifying' && cur && cur.bytesCopied > p.bytesCopied
                ? cur.bytesCopied
                : p.bytesCopied;
            return {
              ...prev,
              [key]: cur?.stopping
                ? {
                    ...p,
                    bytesCopied: keepBytes,
                    stopping: cur.stopping,
                    stoppingAt: cur.stoppingAt,
                    bytesPerSec: 0,
                  }
                : { ...p, bytesCopied: keepBytes },
            };
          });
        });
        setArchivedItems((prev) => [completed, ...prev.filter((i) => i.id !== completed.id)]);
        showToast(
          `Resumed and archived to ${completed.targetLabel} · ${formatBytes(completed.sizeBytes)} freed locally`,
        );
      } catch (err) {
        const msg = errorText(err, 'Resume failed');
        showToast(
          msg === 'Archive paused' ? 'Archive paused — progress saved for resume' : msg,
        );
        void loadArchiveState();
      } finally {
        inFlightKeysRef.current.delete(key);
        setActiveTransfers((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
        drainQueueRef.current();
      }
    },
    [loadArchiveState, showToast],
  );

  const drainTransferQueue = useCallback(() => {
    const started: QueuedTransfer[] = [];
    let queue = queuedTransfersRef.current;
    while (queue.length > 0 && inFlightKeysRef.current.size < maxConcurrentRef.current) {
      const [head, ...rest] = queue;
      queue = rest;
      started.push(head);
      if (head.kind === 'archive' && head.targetId) {
        inFlightKeysRef.current.add(`archive:${head.itemPath}`);
      } else if (head.kind === 'resume' && head.item) {
        inFlightKeysRef.current.add(`resume:${head.item.id}`);
      } else if (head.kind === 'restore' && head.item) {
        inFlightKeysRef.current.add(`restore:${head.item.id}`);
      }
    }
    if (started.length === 0) return;
    queuedTransfersRef.current = queue;
    setQueuedTransfers(queue);
    for (const q of started) {
      if (q.kind === 'archive' && q.targetId) {
        void executeArchiveJob(q.itemPath, q.targetId, q.totalBytes, q.totalFiles, Boolean(q.isDir));
      } else if (q.kind === 'resume' && q.item) {
        void executeResumeJob(q.item);
      } else if (q.kind === 'restore' && q.item) {
        void executeRestoreJob(
          q.item,
          q.conflictMode ?? 'fail_if_exists',
          q.customDestDir,
          q.initialBytes ?? 0,
        );
      }
    }
  }, [executeArchiveJob, executeResumeJob, executeRestoreJob]);

  useEffect(() => {
    drainQueueRef.current = drainTransferQueue;
  }, [drainTransferQueue]);

  const handleMaxConcurrentChange = useCallback((next: number) => {
    const clamped = Math.max(1, Math.min(20, Math.round(next)));
    maxConcurrentRef.current = clamped;
    setMaxConcurrentTransfers(clamped);
    try {
      localStorage.setItem('spacelens-max-concurrent', String(clamped));
    } catch {
      // ignore storage errors
    }
    // Never intercept ongoing transfers when lowering; start queued jobs immediately when raising.
    drainQueueRef.current();
  }, []);

  const handleRemoveQueued = useCallback((queueId: string) => {
    const next = queuedTransfersRef.current.filter((q) => q.id !== queueId);
    queuedTransfersRef.current = next;
    setQueuedTransfers(next);
  }, []);

  const handleArchiveNode = useCallback(
    async (node: DiskNode, path: string, targetId: string) => {
      if (disconnectedDrive) {
        showToast('Drive is disconnected — archiving unavailable');
        return;
      }
      if (scanResult && node.id === scanResult.root.id) {
        showToast('Cannot archive a drive root directory');
        return;
      }
      const protectedInfo = getProtectedInfo(path);
      if (protectedInfo) {
        showToast(protectedInfo.advice);
        return;
      }
      const key = `archive:${path}`;
      if (inFlightKeysRef.current.has(key)) return;
      if (inFlightKeysRef.current.size >= maxConcurrentRef.current) {
        const tgt = archiveTargets.find((t) => t.id === targetId);
        const qid = `q-arc:${path}`;
        if (!queuedTransfersRef.current.some((q) => q.id === qid)) {
          const entry: QueuedTransfer = {
            id: qid,
            kind: 'archive',
            itemPath: path,
            totalBytes: node.size,
            totalFiles: node.files,
            targetLabel: tgt?.label,
            targetId,
            isDir: node.isDir,
            enqueuedAt: Date.now(),
          };
          const next = [...queuedTransfersRef.current, entry];
          queuedTransfersRef.current = next;
          setQueuedTransfers(next);
        }
        showToast(
          `Queued transfer (${inFlightKeysRef.current.size}/${maxConcurrentRef.current} active) — view in Active Transfers`,
        );
        return;
      }
      await executeArchiveJob(path, targetId, node.size, node.files, node.isDir, node.id);
    },
    [archiveTargets, disconnectedDrive, executeArchiveJob, scanResult, showToast],
  );

  const runRestore = useCallback(
    async (
      item: ArchivedItem,
      mode: RestoreConflictMode,
      customDestDir?: string,
      initialBytes = 0,
    ) => {
      const key = `restore:${item.id}`;
      if (inFlightKeysRef.current.has(key)) return;
      if (inFlightKeysRef.current.size >= maxConcurrentRef.current) {
        const qid = `q-rst:${item.id}`;
        if (!queuedTransfersRef.current.some((q) => q.id === qid)) {
          const entry: QueuedTransfer = {
            id: qid,
            kind: 'restore',
            itemPath: item.sourcePath,
            totalBytes: item.sizeBytes,
            totalFiles: item.fileCount,
            targetLabel: item.targetLabel,
            itemId: item.id,
            item,
            conflictMode: mode,
            customDestDir,
            initialBytes,
            enqueuedAt: Date.now(),
          };
          const next = [...queuedTransfersRef.current, entry];
          queuedTransfersRef.current = next;
          setQueuedTransfers(next);
        }
        showToast(
          `Queued restore (${inFlightKeysRef.current.size}/${maxConcurrentRef.current} active) — view in Active Transfers`,
        );
        return;
      }
      await executeRestoreJob(item, mode, customDestDir, initialBytes);
    },
    [executeRestoreJob, showToast],
  );

  const handleResumePausedRestore = useCallback(
    (paused: PausedRestore) => {
      void runRestore(paused.item, paused.conflictMode, paused.customDestDir, paused.bytesCopied);
    },
    [runRestore],
  );

  const handleDiscardPausedRestore = useCallback(
    async (paused: PausedRestore) => {
      try {
        await discardRestorePartial(paused.item.id, paused.customDestDir);
        setPausedRestores((prev) => {
          const next = { ...prev };
          delete next[paused.item.id];
          return next;
        });
        showToast('Cancelled restore — partial local files removed, archive copy preserved');
      } catch (err) {
        showToast(errorText(err, 'Failed to clean up paused restore'));
      }
    },
    [showToast],
  );

  const markTransferStopping = useCallback(
    (itemId: string | undefined, itemPath: string | undefined, stopping: 'pausing' | 'cancelling') => {
      const stoppingAt = Date.now();
      setActiveTransfers((prev) => {
        let changed = false;
        const next: Record<string, ArchiveProgress> = { ...prev };
        for (const [k, v] of Object.entries(prev)) {
          if ((itemId && v.itemId === itemId) || (itemPath && v.itemPath === itemPath)) {
            next[k] = { ...v, stopping, stoppingAt: v.stoppingAt ?? stoppingAt, bytesPerSec: 0 };
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    },
    [],
  );

  const handleCancelTransfer = useCallback(
    async (item: ArchivedItem) => {
      markTransferStopping(item.id, item.sourcePath, 'cancelling');
      const cancelledById = await cancelArchiveTransfer(item.id);
      const cancelled = cancelledById || (await cancelArchiveTransfer(item.sourcePath));
      if (cancelled) {
        showToast('Cancelling transfer — cleaning up partial files…');
      } else {
        showToast('No active transfer found for this item');
      }
    },
    [markTransferStopping, showToast],
  );

  const handleCancelOneProgress = useCallback(
    async (p: ArchiveProgress) => {
      markTransferStopping(p.itemId, p.itemPath, 'cancelling');
      const cancelled =
        (p.itemId ? await cancelArchiveTransfer(p.itemId) : false) ||
        (await cancelArchiveTransfer(p.itemPath));
      if (cancelled) {
        showToast('Cancelling transfer — cleaning up partial files…');
      } else {
        showToast('Transfer already finishing or not found');
      }
    },
    [markTransferStopping, showToast],
  );

  const handleCancelAllTransfers = useCallback(async () => {
    const entries = Object.values(activeTransfersRef.current);
    let any = false;
    for (const p of entries) {
      markTransferStopping(p.itemId, p.itemPath, 'cancelling');
      const ok =
        (p.itemId ? await cancelArchiveTransfer(p.itemId) : false) ||
        (await cancelArchiveTransfer(p.itemPath));
      if (ok) any = true;
    }
    if (any) {
      showToast('Cancelling active transfers — cleaning up partial files…');
    }
  }, [markTransferStopping, showToast]);

  const handlePauseTransfer = useCallback(
    async (item: ArchivedItem) => {
      markTransferStopping(item.id, item.sourcePath, 'pausing');
      const ok =
        (await pauseArchiveTransfer(item.id)) || (await pauseArchiveTransfer(item.sourcePath));
      if (ok) {
        showToast('Pausing transfer — saving checkpoint…');
      } else {
        showToast('No active transfer found to pause');
      }
    },
    [markTransferStopping, showToast],
  );

  const handlePauseOneProgress = useCallback(
    async (p: ArchiveProgress) => {
      markTransferStopping(p.itemId, p.itemPath, 'pausing');
      const ok =
        (p.itemId ? await pauseArchiveTransfer(p.itemId) : false) ||
        (await pauseArchiveTransfer(p.itemPath));
      if (ok) {
        showToast('Pausing transfer — saving checkpoint…');
      } else {
        showToast('Transfer already finishing or cannot be paused');
      }
    },
    [markTransferStopping, showToast],
  );

  const handlePauseAllTransfers = useCallback(async () => {
    const entries = Object.values(activeTransfersRef.current);
    let any = false;
    for (const p of entries) {
      markTransferStopping(p.itemId, p.itemPath, 'pausing');
      const ok =
        (p.itemId ? await pauseArchiveTransfer(p.itemId) : false) ||
        (await pauseArchiveTransfer(p.itemPath));
      if (ok) any = true;
    }
    if (any) {
      showToast('Pausing transfers — saving checkpoints…');
    }
  }, [markTransferStopping, showToast]);

  const handleResumeTransfer = useCallback(
    async (item: ArchivedItem) => {
      const key = `resume:${item.id}`;
      if (inFlightKeysRef.current.has(key)) return;
      if (inFlightKeysRef.current.size >= maxConcurrentRef.current) {
        const qid = `q-res:${item.id}`;
        if (!queuedTransfersRef.current.some((q) => q.id === qid)) {
          const entry: QueuedTransfer = {
            id: qid,
            kind: 'resume',
            itemPath: item.sourcePath,
            totalBytes: item.sizeBytes,
            totalFiles: item.fileCount,
            targetLabel: item.targetLabel,
            itemId: item.id,
            item,
            initialBytes: item.bytesCopied ?? 0,
            enqueuedAt: Date.now(),
          };
          const next = [...queuedTransfersRef.current, entry];
          queuedTransfersRef.current = next;
          setQueuedTransfers(next);
        }
        showToast(
          `Queued resume (${inFlightKeysRef.current.size}/${maxConcurrentRef.current} active) — view in Active Transfers`,
        );
        return;
      }
      await executeResumeJob(item);
    },
    [executeResumeJob, showToast],
  );

  const handleDiscardInterrupted = useCallback(
    async (item: ArchivedItem) => {
      try {
        await discardInterruptedArchive(item.id);
        setArchivedItems((prev) => prev.filter((i) => i.id !== item.id));
        showToast('Removed partial archive files and tracking record');
      } catch (err) {
        showToast(errorText(err, 'Failed to clean up interrupted archive'));
        void handleRefreshArchiveHealth();
      }
    },
    [handleRefreshArchiveHealth, showToast],
  );

  const handleDeleteArchive = useCallback((item: ArchivedItem) => {
    const networkShare =
      isNetworkSharePath(item.targetFullPath) || isNetworkSharePath(item.targetRootPath);
    setPendingArchiveDelete({ item, permanent: networkShare, networkShare });
  }, []);

  const executePendingArchiveDelete = useCallback(async () => {
    if (!pendingArchiveDelete) return;
    const req = pendingArchiveDelete;
    setPendingArchiveDelete(null);

    const results = req.permanent
      ? await permanentlyDeleteItems([req.item.targetFullPath])
      : await trashItems([req.item.targetFullPath]);
    const res = results[0];

    if (!res) {
      showToast('Failed to delete archived item');
      return;
    }
    if (!req.permanent && res.trashUnavailable) {
      setPendingArchiveDelete({ item: req.item, permanent: true, networkShare: false });
      return;
    }
    if (!res.ok) {
      showToast(res.error ?? 'Failed to delete archived item');
      return;
    }

    try {
      await finalizeDeletedArchive(req.item.id);
      setArchivedItems((prev) => prev.filter((i) => i.id !== req.item.id));
      const bin = platform === 'windows' ? 'Recycle Bin' : 'Trash';
      const verb = req.permanent ? 'Permanently deleted archive' : `Moved archive to ${bin}`;
      showToast(`${verb} · ${formatBytes(req.item.sizeBytes)} freed`);
    } catch (err) {
      showToast(
        `Deleted files, but failed to clear tracking record: ${errorText(err, 'Unknown error')}`,
      );
      void handleRefreshArchiveHealth();
    }
  }, [pendingArchiveDelete, platform, handleRefreshArchiveHealth, showToast]);

  const handleRequestClose = useCallback(() => {
    if (Object.keys(activeTransfersRef.current).length > 0) {
      setClosePromptOpen(true);
      return;
    }
    if (!isTauriRuntime()) return;
    void (async () => {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      allowCloseRef.current = true;
      await getCurrentWindow().close();
    })();
  }, []);

  const handleCancelAndClose = useCallback(async () => {
    setClosePromptOpen(false);
    await handleCancelAllTransfers();
    // Give streaming workers a brief moment to remove .spacelens_part and in_progress rows.
    await new Promise((r) => window.setTimeout(r, 450));
    if (!isTauriRuntime()) return;
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    allowCloseRef.current = true;
    await getCurrentWindow().close();
  }, [handleCancelAllTransfers]);

  const handlePauseAndClose = useCallback(async () => {
    setClosePromptOpen(false);
    await handlePauseAllTransfers();
    // Give streaming workers a brief moment to flush tail hashes and save SQLite checkpoints.
    await new Promise((r) => window.setTimeout(r, 650));
    if (!isTauriRuntime()) return;
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    allowCloseRef.current = true;
    await getCurrentWindow().close();
  }, [handlePauseAllTransfers]);

  const handleBreakAssociation = useCallback(
    async (item: ArchivedItem) => {
      try {
        await breakArchiveAssociation(item.id);
        setArchivedItems((prev) => prev.filter((i) => i.id !== item.id));
        showToast('Removed broken archive tracking record');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Cannot break association');
      }
    },
    [showToast],
  );

  // Build delete prompt from current selection (excluding the drive root itself).
  const requestDeleteSelection = useCallback(() => {
    if (activeView !== 'explorer' || !scanResult || !treeIndex || selectedIds.size === 0 || isScanning) {
      return;
    }
    if (disconnectedDrive) {
      showToast('Drive is disconnected — delete unavailable');
      return;
    }
    const rootId = scanResult.root.id;
    const targetIds: number[] = [];
    for (const id of selectedIds) {
      if (id === rootId || !treeIndex.byId.has(id)) continue;
      let coveredByAncestor = false;
      let cur = treeIndex.parentById.get(id);
      while (cur !== undefined) {
        if (selectedIds.has(cur) && cur !== rootId) {
          coveredByAncestor = true;
          break;
        }
        cur = treeIndex.parentById.get(cur);
      }
      if (!coveredByAncestor) targetIds.push(id);
    }

    if (targetIds.length === 0) {
      showToast('Select one or more files or folders to delete');
      return;
    }

    const allowedIds: number[] = [];
    let skippedProtected = 0;
    let firstProtectedAdvice: string | null = null;
    for (const id of targetIds) {
      const p = treeIndex.pathById.get(id) ?? '';
      const info = getProtectedInfo(p);
      if (info) {
        skippedProtected += 1;
        if (!firstProtectedAdvice) firstProtectedAdvice = info.advice;
      } else {
        allowedIds.push(id);
      }
    }

    if (allowedIds.length === 0) {
      showToast(firstProtectedAdvice ?? 'Protected Windows items cannot be deleted here');
      return;
    }
    if (skippedProtected > 0) {
      showToast(
        `Skipped ${skippedProtected} protected Windows item${skippedProtected === 1 ? '' : 's'}`,
      );
    }

    const paths = allowedIds.map((id) => treeIndex.pathById.get(id) ?? '');
    const totalBytes = allowedIds.reduce(
      (sum, id) => sum + (treeIndex.byId.get(id)?.size ?? 0),
      0,
    );
    setPendingDelete({ ids: allowedIds, paths, totalBytes, permanent: false });
  }, [activeView, disconnectedDrive, scanResult, treeIndex, selectedIds, isScanning, showToast]);

  const executePendingDelete = useCallback(async () => {
    if (!pendingDelete || !scanResult || !treeIndex) return;
    const req = pendingDelete;
    setPendingDelete(null);

    const results = req.permanent
      ? await permanentlyDeleteItems(req.paths)
      : await trashItems(req.paths);

    const pathToId = new Map<string, number>();
    req.ids.forEach((id, i) => pathToId.set(req.paths[i], id));

    const removedIds = new Set<number>();
    let reclaimedBytes = 0;
    const trashUnavailableItems: DeleteItemResult[] = [];
    const hardFailures: DeleteItemResult[] = [];

    for (const r of results) {
      const id = pathToId.get(r.path);
      if (r.ok && id !== undefined) {
        removedIds.add(id);
        reclaimedBytes += treeIndex.byId.get(id)?.size ?? 0;
      } else if (!req.permanent && r.trashUnavailable) {
        trashUnavailableItems.push(r);
      } else {
        hardFailures.push(r);
      }
    }

    pruneTreeAfterRemoval(removedIds, reclaimedBytes);

    if (trashUnavailableItems.length > 0) {
      const uIds = trashUnavailableItems
        .map((r) => pathToId.get(r.path))
        .filter((id): id is number => id !== undefined);
      const uPaths = trashUnavailableItems.map((r) => r.path);
      const uBytes = uIds.reduce((sum, id) => sum + (treeIndex.byId.get(id)?.size ?? 0), 0);
      if (removedIds.size > 0) {
        const bin = platform === 'windows' ? 'Recycle Bin' : 'Trash';
        showToast(
          `Moved ${removedIds.size} item${removedIds.size === 1 ? '' : 's'} to ${bin} (${formatBytes(reclaimedBytes)} reclaimed)`,
        );
      }
      setPendingDelete({ ids: uIds, paths: uPaths, totalBytes: uBytes, permanent: true });
      return;
    }

    if (hardFailures.length > 0) {
      setDeleteErrors({
        succeededCount: removedIds.size,
        reclaimedBytes,
        failures: hardFailures,
      });
      return;
    }

    if (removedIds.size > 0) {
      const bin = platform === 'windows' ? 'Recycle Bin' : 'Trash';
      const verb = req.permanent ? 'Permanently deleted' : `Moved to ${bin}:`;
      showToast(
        `${verb} ${removedIds.size} item${removedIds.size === 1 ? '' : 's'} · ${formatBytes(reclaimedBytes)} reclaimed`,
      );
    }
  }, [pendingDelete, scanResult, treeIndex, platform, pruneTreeAfterRemoval, showToast]);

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
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
          e.preventDefault();
          applyUiScale(uiScaleRef.current + 10);
          return;
        }
        if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') {
          e.preventDefault();
          applyUiScale(uiScaleRef.current - 10);
          return;
        }
        if (e.key === '0' || e.code === 'Numpad0') {
          e.preventDefault();
          applyUiScale(100);
          return;
        }
      }

      const target = e.target as HTMLElement | null;
      const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

      if (
        pendingDelete ||
        pendingArchiveDelete ||
        deleteErrors ||
        aboutOpen ||
        settingsOpen ||
        archiveSettingsOpen ||
        transfersOpen ||
        closePromptOpen ||
        restoreConflict
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (activeView === 'explorer') setSearchOpen(true);
        return;
      }

      if (e.key === '/' && !isInput) {
        e.preventDefault();
        if (activeView === 'explorer') setSearchOpen(true);
        return;
      }

      if (e.key === 'Escape') {
        if (searchOpen) {
          setSearchOpen(false);
          return;
        }
        if (contextMenu) {
          setContextMenu(null);
          return;
        }
        if (searchText) {
          setSearchText('');
          return;
        }
        if (isolatedFilter) {
          setIsolatedFilter(null);
          setActiveFilter({});
          return;
        }
        if (activeFilter.category || activeFilter.ext) {
          setActiveFilter({});
          return;
        }
      }

      if (isInput) return;

      if (e.key === 'Delete') {
        e.preventDefault();
        requestDeleteSelection();
      } else if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        handleGoBack();
      } else if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        handleGoForward();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleGoUp();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    aboutOpen,
    activeFilter,
    activeView,
    applyUiScale,
    archiveSettingsOpen,
    closePromptOpen,
    contextMenu,
    deleteErrors,
    isolatedFilter,
    handleGoBack,
    handleGoForward,
    handleGoUp,
    pendingArchiveDelete,
    pendingDelete,
    requestDeleteSelection,
    restoreConflict,
    searchOpen,
    searchText,
    settingsOpen,
    transfersOpen,
  ]);

  // Global Mouse Back (button 3) / Forward (button 4) navigation
  useEffect(() => {
    function blockDefault(e: MouseEvent) {
      if (e.button === 3 || e.button === 4) {
        e.preventDefault();
      }
    }
    function onMouseUp(e: MouseEvent) {
      if (e.button === 3) {
        e.preventDefault();
        if (activeView === 'archived') {
          setActiveView('explorer');
        } else {
          handleGoBack();
        }
      } else if (e.button === 4) {
        e.preventDefault();
        if (activeView === 'explorer') {
          handleGoForward();
        }
      }
    }
    window.addEventListener('mousedown', blockDefault);
    window.addEventListener('auxclick', blockDefault);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousedown', blockDefault);
      window.removeEventListener('auxclick', blockDefault);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [activeView, handleGoBack, handleGoForward]);

  const handleToggleCategory = useCallback((category: FileCategory) => {
    setIsolatedFilter(null);
    setActiveFilter((prev) =>
      prev.category === category && !prev.ext ? {} : { category },
    );
  }, []);

  const handleToggleExt = useCallback((ext: string, _category: FileCategory) => {
    setIsolatedFilter(null);
    setActiveFilter((prev) => (prev.ext === ext ? {} : { ext }));
  }, []);

  const handleIsolateCategory = useCallback((category: FileCategory) => {
    setIsolatedFilter((prev) => {
      const same = prev?.category === category && !prev?.ext;
      if (same) {
        setActiveFilter({});
        return null;
      }
      setActiveFilter({ category });
      return { category };
    });
  }, []);

  const handleIsolateExt = useCallback((ext: string, _category: FileCategory) => {
    setIsolatedFilter((prev) => {
      const same = prev?.ext === ext;
      if (same) {
        setActiveFilter({});
        return null;
      }
      setActiveFilter({ ext });
      return { ext };
    });
  }, []);

  const handleSelectFileResult = useCallback(
    (file: FlatFileEntry) => {
      if (!treeIndex) return;
      const parentId = treeIndex.parentById.get(file.id);
      if (parentId !== undefined && zoomNode && parentId !== zoomNode.id) {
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
      handleSelectNode(file.id, false);
    },
    [treeIndex, zoomNode, handleSelectNode],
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
      const count = selectedIds.has(node.id) ? selectedIds.size : 1;
      setContextMenu({ x, y, node, path, selectedCount: count });
    },
    [treeIndex, selectedIds],
  );

  const selectedNode =
    primarySelectedId !== null && treeIndex
      ? (treeIndex.byId.get(primarySelectedId) ?? null)
      : null;
  const selectedPath =
    selectedNode && treeIndex ? (treeIndex.pathById.get(selectedNode.id) ?? selectedNode.name) : '';

  const isZoomed = Boolean(scanResult && zoomNode && zoomNode.id !== scanResult.root.id);
  const canGoUp = Boolean(zoomNode && treeIndex && treeIndex.parentById.has(zoomNode.id));

  const combinedDrives = useMemo(() => {
    const shareDrives = savedShares.map(shareToDriveInfo);
    return [...drives, ...shareDrives];
  }, [drives, savedShares]);

  const handleAddShare = useCallback(
    (label: string, path: string) => {
      const entry: SavedNetworkShare = {
        id: `net:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        label,
        path,
        addedAt: Date.now(),
      };
      setSavedShares((prev) => {
        const next = [...prev, entry];
        saveNetworkShares(next);
        return next;
      });
      showToast(`Added network share "${label}" — scans may take longer than local drives`);
    },
    [showToast],
  );

  const handleRemoveShare = useCallback(
    (shareId: string) => {
      setSavedShares((prev) => {
        const next = prev.filter((s) => s.id !== shareId);
        saveNetworkShares(next);
        return next;
      });
      showToast('Removed saved network share');
    },
    [showToast],
  );

  const handleCheckUpdates = useCallback(async (silent = false) => {
    setUpdateState((prev) => ({
      ...prev,
      status: 'checking',
      error: undefined,
    }));
    const result = await checkForUpdates();
    setUpdateState(result);
    if (!silent && result.status === 'available') {
      showToast(`Update available: SpaceLens v${result.latestVersion}`);
    }
  }, [showToast]);

  // Silent non-blocking update check once after startup.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void handleCheckUpdates(true);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [handleCheckUpdates]);

  const interruptedCount = useMemo(
    () =>
      archivedItems.filter((i) => i.status === 'interrupted').length +
      Object.keys(pausedRestores).length,
    [archivedItems, pausedRestores],
  );

  const transferSummary = useMemo(() => {
    const list = Object.values(activeTransfers);
    if (list.length === 0) return null;
    let bytesCopied = 0;
    let totalBytes = 0;
    let hasArchive = false;
    let hasRestore = false;
    let allCancelling = true;
    let allPausing = true;
    for (const p of list) {
      bytesCopied += p.bytesCopied;
      totalBytes += p.totalBytes;
      if (p.op === 'archive') hasArchive = true;
      else hasRestore = true;
      if (p.stopping !== 'cancelling') allCancelling = false;
      if (p.stopping !== 'pausing') allPausing = false;
    }
    const percent = totalBytes > 0 ? Math.min(100, Math.round((bytesCopied / totalBytes) * 100)) : 0;
    const baseLabel =
      hasArchive && !hasRestore
        ? 'Transferring'
        : hasRestore && !hasArchive
          ? 'Restoring'
          : 'Transferring';
    const label = allCancelling
      ? 'Cancelling…'
      : allPausing
        ? 'Pausing…'
        : list.length > 1
          ? `${baseLabel} (${list.length})`
          : baseLabel;
    return { count: list.length, bytesCopied, totalBytes, percent, label, hasArchive, hasRestore };
  }, [activeTransfers]);

  return (
    <div className="app-shell">
      <TopBar
        activeView={activeView}
        archivedCount={archivedItems.length}
        drives={combinedDrives}
        activeDrive={scanResult?.drive ?? combinedDrives[0] ?? null}
        activeDriveDisconnected={Boolean(disconnectedDrive)}
        drivePickerSignal={drivePickerSignal}
        scanMode={scanResult?.mode ?? 'demo'}
        breadcrumbs={breadcrumbs}
        canGoBack={backStack.length > 0}
        canGoForward={forwardStack.length > 0}
        canGoUp={canGoUp}
        searchText={searchText}
        hasActiveFilter={Boolean(activeFilter.category || activeFilter.ext)}
        theme={theme}
        updateAvailable={updateState.status === 'available' ? updateState.latestVersion : null}
        onViewChange={handleViewChange}
        onOpenAllDisks={() => {
          void refreshDrives();
          setActiveView('disks');
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onSelectDrive={(drive) => {
          setActiveView('explorer');
          void executeScan(drive);
        }}
        onRefreshDrives={() => void refreshDrives()}
        onOpenAbout={() => setAboutOpen(true)}
        onGoBack={handleGoBack}
        onGoForward={handleGoForward}
        onGoUp={handleGoUp}
        onNavigateBreadcrumb={navigateToFolder}
        onOpenSearch={() => setSearchOpen(true)}
        onClearSearch={() => {
          setSearchText('');
          setActiveFilter({});
          setIsolatedFilter(null);
        }}
        onRequestClose={handleRequestClose}
      />

      {activeView === 'explorer' && scanResult && zoomNode && (
        <CapacityBar
          drive={scanResult.drive}
          zoomNode={zoomNode}
          isZoomed={isZoomed}
          isScanning={isScanning}
          driveDisconnected={Boolean(disconnectedDrive)}
          categories={subtreeStats.categories}
          elapsedMs={scanResult.elapsedMs}
          activeFilter={activeFilter}
          onToggleCategory={handleToggleCategory}
          onClearFilter={() => {
            setActiveFilter({});
            setIsolatedFilter(null);
            setSearchText('');
          }}
          onRescan={() => scanResult && void executeScan(scanResult.drive)}
          onCancelScan={handleCancelScan}
        />
      )}

      {activeView === 'explorer' && disconnectedDrive && (
        <div className="disconnect-banner glass-panel" role="status" aria-live="polite">
          <div className="disconnect-banner-main">
            <Unplug size={14} className="disconnect-banner-icon" />
            <span>
              {disconnectedDrive.midScan ? (
                <>
                  Scan stopped — <strong>{disconnectedDrive.drive.label}</strong> (
                  <span className="mono">{disconnectedDrive.drive.path}</span>) was disconnected.
                  Showing partial read-only snapshot.
                </>
              ) : (
                <>
                  <strong>{disconnectedDrive.drive.label}</strong> (
                  <span className="mono">{disconnectedDrive.drive.path}</span>) was disconnected —
                  showing last scan snapshot (read-only).
                </>
              )}
            </span>
          </div>
          <button
            id="disconnect-switch-drive-btn"
            className="disconnect-switch-btn"
            onClick={() => setDrivePickerSignal((s) => s + 1)}
          >
            Switch drive
          </button>
        </div>
      )}

      {activeView === 'explorer' &&
        zoomNode &&
        treeIndex &&
        (() => {
          const info = getProtectedInfo(treeIndex.pathById.get(zoomNode.id) ?? '');
          if (!info) return null;
          return (
            <div className="protected-banner glass-panel" role="note" aria-label={info.title}>
              <ShieldAlert size={15} className="protected-banner-icon" />
              <div className="protected-banner-body">
                <div className="protected-banner-title">
                  {info.title} — {info.shortNote}
                </div>
                <div className="protected-banner-advice">{info.advice}</div>
              </div>
            </div>
          );
        })()}

      <main className="workspace">
        {activeView === 'disks' ? (
          <DisksView
            drives={combinedDrives}
            activeDrive={scanResult?.drive ?? null}
            isAdmin={isAdmin}
            onRefresh={() => void refreshDrives()}
            onSelectDrive={(drive) => {
              setActiveView('explorer');
              void executeScan(drive);
            }}
            onAddShare={handleAddShare}
            onRemoveShare={handleRemoveShare}
            onOpenPath={(p) => void handleReveal(p)}
            onBack={() => setActiveView('explorer')}
          />
        ) : activeView === 'archived' ? (
          <ArchivedView
            items={archivedItems}
            targets={archiveTargets}
            activeTransfers={activeTransfers}
            queuedTransfers={queuedTransfers}
            pausedRestores={pausedRestores}
            isRefreshing={isRefreshingArchive}
            onRefreshHealth={() => void handleRefreshArchiveHealth()}
            onOpenSettings={() => setArchiveSettingsOpen(true)}
            onOpenTransfers={() => setTransfersOpen(true)}
            onRestore={(item) => void runRestore(item, 'fail_if_exists')}
            onDeleteArchive={handleDeleteArchive}
            onPauseTransfer={(item) => void handlePauseTransfer(item)}
            onResumeTransfer={(item) => void handleResumeTransfer(item)}
            onDiscardInterrupted={(item) => void handleDiscardInterrupted(item)}
            onResumePausedRestore={handleResumePausedRestore}
            onDiscardPausedRestore={(pr) => void handleDiscardPausedRestore(pr)}
            onRemoveQueued={handleRemoveQueued}
            onCancelTransfer={(item) => void handleCancelTransfer(item)}
            onBreakAssociation={(item) => void handleBreakAssociation(item)}
            onCopyPath={(p) => void handleCopyPath(p)}
            onOpenPath={(p) => void handleReveal(p)}
          />
        ) : (
          <>
            <div className="primary-column" ref={primaryColRef}>
              {layoutMode !== 'tree' && (
                <section
                  className="treemap-pane glass-panel"
                  style={{
                    flex: layoutMode === 'map' ? '1 1 auto' : `0 0 ${Math.round(splitRatio * 100)}%`,
                  }}
                  aria-label="Treemap visualization"
                >
                  <div className="pane-header">
                    <div className="pane-title">
                      <div className="map-mode-tabs" role="tablist" aria-label="Visualization mode">
                        <button
                          type="button"
                          id="map-tab-treemap"
                          role="tab"
                          aria-selected={mapViewMode === 'treemap'}
                          className={`map-mode-tab ${mapViewMode === 'treemap' ? 'active' : ''}`}
                          onClick={() => setMapViewMode('treemap')}
                        >
                          <LayoutGrid size={12.5} />
                          Treemap
                        </button>
                        <button
                          type="button"
                          id="map-tab-heatmap"
                          role="tab"
                          aria-selected={mapViewMode === 'heatmap'}
                          className={`map-mode-tab ${mapViewMode === 'heatmap' ? 'active' : ''}`}
                          onClick={() => {
                            setHeatmapNowMs(Date.now());
                            setMapViewMode('heatmap');
                          }}
                        >
                          <Flame size={12.5} />
                          Heatmap
                        </button>
                      </div>

                      <span className="help-tip-wrap" tabIndex={0} aria-label="Treemap navigation help">
                        <HelpCircle size={13} className="help-tip-icon" />
                        <span className="help-tip-popover" role="tooltip">
                          Click to select · Ctrl+Click multi-select · Double-click folder to zoom
                        </span>
                      </span>

                      {isolatedLabel && (
                        <button
                          type="button"
                          id="clear-isolation-chip"
                          className="isolated-chip"
                          onClick={() => {
                            setIsolatedFilter(null);
                            setActiveFilter({});
                          }}
                          title="Exit isolated view (Esc)"
                        >
                          <span>Isolated: {isolatedLabel}</span>
                          <X size={11} />
                        </button>
                      )}

                      {mapViewMode === 'heatmap' && (
                        <div className="stale-range-chips" role="group" aria-label="Stale file threshold">
                          {([90, 180, 365, 730] as const).map((days) => (
                            <button
                              key={days}
                              type="button"
                              className={`stale-chip mono ${staleDays === days ? 'active' : ''}`}
                              onClick={() => setStaleDays(days)}
                            >
                              {days === 90 ? '>3m' : days === 180 ? '>6m' : days === 365 ? '>1y' : '>2y'}
                            </button>
                          ))}
                          <span className="heatmap-legend" aria-hidden="true">
                            <span>New</span>
                            <span className="heatmap-legend-bar" />
                            <span>Stale</span>
                          </span>
                        </div>
                      )}
                    </div>
                    {zoomNode && (
                      <span className="pane-subtitle mono">
                        {isolatedFilter && treemapDisplayRoot
                          ? `${formatBytes(treemapDisplayRoot.size)} · ${formatCount(treemapDisplayRoot.files)} files`
                          : mapViewMode === 'heatmap' && staleStats
                            ? `${formatBytes(staleStats.totalBytes)} stale · ${formatCount(staleStats.totalCount)} files`
                            : `${formatBytes(zoomNode.size)} · ${formatCount(zoomNode.files)} files`}
                      </span>
                    )}
                  </div>

                  {scanResult && zoomNode && treeIndex ? (
                    treemapDisplayRoot ? (
                      <Treemap
                        root={treemapDisplayRoot}
                        driveTotalBytes={scanResult.drive.totalBytes}
                        index={treeIndex}
                        theme={theme}
                        accentHex={systemAccent}
                        colorMode={mapViewMode === 'heatmap' ? 'age' : 'category'}
                        staleCutoffMs={mapViewMode === 'heatmap' ? staleCutoffMs : undefined}
                        selectedIds={selectedIds}
                        hoveredId={hoveredId}
                        matchedIds={
                          isolatedFilter
                            ? searchState.hasQuery
                              ? searchState.matchedIds
                              : null
                            : matchedIdsOrNull
                        }
                        isScanning={isScanning}
                        zoomTrigger={zoomTrigger}
                        onSelect={handleSelectNode}
                        onHover={setHoveredId}
                        onZoom={(node) => navigateToFolder(node.id)}
                        onContextMenu={openContextMenu}
                      />
                    ) : (
                      <div className="treemap-stage empty-state">
                        <span>No files match {isolatedLabel} in this folder.</span>
                        <button
                          type="button"
                          className="modal-btn secondary"
                          style={{ marginTop: 8 }}
                          onClick={() => {
                            setIsolatedFilter(null);
                            setActiveFilter({});
                          }}
                        >
                          Exit Isolated View
                        </button>
                      </div>
                    )
                  ) : (
                    <div className="treemap-stage">
                      <div className="skeleton-grid" aria-hidden="true">
                        <div className="skeleton-tile" />
                        <div className="skeleton-tile" />
                        <div className="skeleton-tile" />
                        <div className="skeleton-tile" />
                        <div className="skeleton-tile" />
                      </div>
                    </div>
                  )}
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
                    selectedIds={selectedIds}
                    primarySelectedId={primarySelectedId}
                    hoveredId={hoveredId}
                    matchedIds={matchedIdsOrNull}
                    onSelect={handleSelectNode}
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
              categories={
                mapViewMode === 'heatmap' && staleStats
                  ? staleStats.categories
                  : searchState.hasQuery
                    ? searchState.categories
                    : subtreeStats.categories
              }
              extensions={
                mapViewMode === 'heatmap' && staleStats
                  ? staleStats.extensions
                  : searchState.hasQuery
                    ? searchState.extensions
                    : subtreeStats.extensions
              }
              files={
                searchState.hasQuery
                  ? searchState.matchingFiles
                  : mapViewMode === 'heatmap' && staleStats
                    ? staleStats.files
                    : searchState.hasFiltering
                      ? searchState.matchingFiles
                      : subtreeStats.topFiles
              }
              matchedCount={
                searchState.hasQuery
                  ? searchState.matchedCount
                  : mapViewMode === 'heatmap' && staleStats
                    ? staleStats.filteredCount
                    : searchState.hasFiltering
                      ? searchState.matchedCount
                      : subtreeStats.topFiles.length
              }
              activeFilter={activeFilter}
              isolatedFilter={isolatedFilter}
              isHeatmapMode={mapViewMode === 'heatmap'}
              staleLabel={staleLabel}
              isQueryActive={searchState.hasQuery}
              searchText={searchText}
              selectedId={primarySelectedId}
              onToggleCategory={handleToggleCategory}
              onToggleExt={handleToggleExt}
              onIsolateCategory={handleIsolateCategory}
              onIsolateExt={handleIsolateExt}
              onClearFilter={() => {
                setActiveFilter({});
                setIsolatedFilter(null);
                setSearchText('');
              }}
              onSelectFile={handleSelectFileResult}
              onHoverFile={setHoveredId}
              onApplySearch={handleSearchChange}
            />
          </>
        )}
      </main>

      <footer className="status-bar">
        <div className="status-left">
          {transferSummary ? (
            <button
              id="open-transfers-btn"
              type="button"
              className="scan-pill clickable"
              role="status"
              aria-live="polite"
              title="Click to view active transfers"
              onClick={() => setTransfersOpen(true)}
            >
              <Loader2 size={11} className="spin" />
              <span>
                {transferSummary.label} {transferSummary.percent}%
              </span>
              <span className="mono">
                {formatBytes(transferSummary.bytesCopied)} / {formatBytes(transferSummary.totalBytes)}
              </span>
            </button>
          ) : interruptedCount > 0 ? (
            <button
              id="open-interrupted-transfers-btn"
              type="button"
              className="scan-pill interrupted clickable"
              role="status"
              aria-live="polite"
              title="Click to view paused or interrupted transfers"
              onClick={() => setTransfersOpen(true)}
            >
              <AlertTriangle size={11} />
              <span>
                {interruptedCount} Interrupted
              </span>
            </button>
          ) : isScanning ? (
            <span className="scan-pill" role="status" aria-live="polite">
              <Loader2 size={11} className="spin" />
              <span>{scanProgress?.phase ?? 'Scanning…'}</span>
              {scanProgress && scanProgress.recordsScanned > 0 && (
                <span className="mono">{formatCount(scanProgress.recordsScanned)}</span>
              )}
              <button className="scan-cancel-inline" onClick={handleCancelScan}>
                Cancel
              </button>
            </span>
          ) : scanResult?.mode === 'mft' || !isTauriRuntime() ? (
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

          {activeView === 'explorer' &&
            (selectedIds.size > 1 ? (
              <span className="status-selection mono">{selectedIds.size} items selected</span>
            ) : (
              selectedNode &&
              selectedNode.id !== zoomNode?.id && (
                <span className="status-selection mono" title={selectedPath}>
                  {selectedNode.name} ({formatBytes(selectedNode.size)})
                </span>
              )
            ))}
        </div>

        {theme === 'edgerunner' && (
          <div className="cyber-status-center">
            <span className="cyber-hatch" aria-hidden="true" />
            <span className="cyber-brand-jp" tabIndex={0} aria-label="スペースレンズ — It says SpaceLens, choom!">
              <span className="cyber-slash" aria-hidden="true">//</span>
              スペースレンズ
              <span className="cyber-slash" aria-hidden="true">//</span>
              <span className="cyber-jp-tooltip" role="tooltip">
                It says SpaceLens, choom!
              </span>
            </span>
            <span className="cyber-hatch" aria-hidden="true" />
          </div>
        )}

        <div className="status-right">
          <span className="shortcut-pill hide-md">
            <span className="kbd-hint">Del</span> {platform === 'windows' ? 'recycle' : 'trash'}
          </span>
          <span className="shortcut-pill hide-md">
            <span className="kbd-hint">/</span> search
          </span>
          <span className="shortcut-pill hide-md">
            <span className="kbd-hint">⌫</span> up
          </span>
        </div>
      </footer>

      {contextMenu && (
        <ContextMenu
          menu={contextMenu}
          hasFilter={Boolean(activeFilter.category || activeFilter.ext)}
          archiveTargets={archiveTargets}
          driveDisconnected={Boolean(disconnectedDrive)}
          onClose={() => setContextMenu(null)}
          onZoom={(node) => navigateToFolder(node.id)}
          onCopyPath={(p) => void handleCopyPath(p)}
          onReveal={(p) => void handleReveal(p)}
          onFilterExt={(ext) => setActiveFilter({ ext })}
          onClearFilter={() => setActiveFilter({})}
          onArchive={(node, path, targetId) => void handleArchiveNode(node, path, targetId)}
          onOpenArchiveSettings={() => setArchiveSettingsOpen(true)}
          onDelete={requestDeleteSelection}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          theme={theme}
          layoutMode={layoutMode}
          uiScale={uiScale}
          osScale={osScale}
          bandwidthLimitMb={bandwidthLimitMb}
          maxConcurrentTransfers={maxConcurrentTransfers}
          onThemeChange={setTheme}
          onLayoutChange={setLayoutMode}
          onUiScaleChange={(pct) => applyUiScale(pct)}
          onBandwidthLimitChange={setBandwidthLimitMb}
          onMaxConcurrentChange={handleMaxConcurrentChange}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {archiveSettingsOpen && (
        <ArchiveSettingsModal
          targets={archiveTargets}
          onClose={() => setArchiveSettingsOpen(false)}
          onAdd={async (label, rootPath) => {
            const added = await addArchiveTarget(label, rootPath);
            setArchiveTargets((prev) => [...prev, added]);
          }}
          onUpdate={async (id, label, rootPath) => {
            const updated = await updateArchiveTarget(id, label, rootPath);
            setArchiveTargets((prev) => prev.map((t) => (t.id === id ? updated : t)));
          }}
          onRemove={async (id) => {
            await removeArchiveTarget(id);
            setArchiveTargets((prev) => prev.filter((t) => t.id !== id));
          }}
        />
      )}

      {restoreConflict && (
        <RestoreConflictDialog
          existingPath={restoreConflict.existingPath}
          isDir={restoreConflict.isDir}
          onCancel={() => setRestoreConflict(null)}
          onResolve={(mode, customDir) => {
            const item = restoreConflict.item;
            setRestoreConflict(null);
            void runRestore(item, mode, customDir);
          }}
        />
      )}

      {pendingDelete && (
        <DeleteConfirmDialog
          itemCount={pendingDelete.ids.length}
          totalBytes={pendingDelete.totalBytes}
          permanent={pendingDelete.permanent}
          platform={platform}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => void executePendingDelete()}
        />
      )}

      {deleteErrors && (
        <DeleteErrorsDialog
          succeededCount={deleteErrors.succeededCount}
          reclaimedBytes={deleteErrors.reclaimedBytes}
          failures={deleteErrors.failures}
          onClose={() => setDeleteErrors(null)}
        />
      )}

      {transfersOpen && (
        <TransfersModal
          activeTransfers={activeTransfers}
          queuedTransfers={queuedTransfers}
          archivedItems={archivedItems}
          pausedRestores={pausedRestores}
          onPauseOne={(p) => void handlePauseOneProgress(p)}
          onCancelOne={(p) => void handleCancelOneProgress(p)}
          onCancelAll={() => void handleCancelAllTransfers()}
          onRemoveQueued={handleRemoveQueued}
          onResumeInterrupted={(item) => void handleResumeTransfer(item)}
          onDiscardInterrupted={(item) => void handleDiscardInterrupted(item)}
          onResumePausedRestore={handleResumePausedRestore}
          onDiscardPausedRestore={(pr) => void handleDiscardPausedRestore(pr)}
          onClose={() => setTransfersOpen(false)}
        />
      )}

      {pendingArchiveDelete && (
        <DeleteConfirmDialog
          itemCount={1}
          totalBytes={pendingArchiveDelete.item.sizeBytes}
          permanent={pendingArchiveDelete.permanent}
          networkShare={pendingArchiveDelete.networkShare}
          platform={platform}
          onCancel={() => setPendingArchiveDelete(null)}
          onConfirm={() => void executePendingArchiveDelete()}
        />
      )}

      {closePromptOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="close-transfer-title"
          onClick={() => setClosePromptOpen(false)}
        >
          <div className="modal-card glass-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-icon danger">
                <AlertTriangle size={18} />
              </div>
              <div className="modal-title-group">
                <h2 id="close-transfer-title" className="modal-title">
                  Transfer in progress
                </h2>
                <p className="modal-desc">
                  You&apos;re transferring data right now (
                  {transferSummary
                    ? `${transferSummary.count} item${transferSummary.count === 1 ? '' : 's'}, ${transferSummary.percent}% complete`
                    : 'active job'}
                  ).{' '}
                  {transferSummary?.hasArchive
                    ? 'You can pause archive transfers to resume where they left off next time, or cancel and clean up partial files.'
                    : 'Closing SpaceLens will cancel active transfers and clean up partial files.'}{' '}
                  Your original source files will remain safe.
                </p>
              </div>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="modal-btn secondary"
                onClick={() => setClosePromptOpen(false)}
                autoFocus
              >
                Keep Running
              </button>
              {transferSummary?.hasArchive && (
                <button
                  type="button"
                  className="modal-btn primary"
                  onClick={() => void handlePauseAndClose()}
                >
                  Pause &amp; Close
                </button>
              )}
              <button
                type="button"
                className="modal-btn danger"
                onClick={() => void handleCancelAndClose()}
              >
                Cancel &amp; Close
              </button>
            </div>
          </div>
        </div>
      )}

      {aboutOpen && (
        <AboutDialog
          theme={theme}
          platform={platform}
          updateState={updateState}
          onCheckUpdates={() => void handleCheckUpdates(false)}
          onClose={() => setAboutOpen(false)}
        />
      )}

      <SearchOverlay
        open={searchOpen}
        searchText={searchText}
        activeFilter={activeFilter}
        matchingFiles={searchState.matchingFiles}
        matchedCount={searchState.matchedCount}
        matchedBytes={searchState.matchedBytes}
        hasQuery={searchState.hasQuery}
        onSearchChange={setSearchText}
        onClearCategory={() => setActiveFilter((prev) => ({ ...prev, category: undefined }))}
        onClearExt={() => setActiveFilter((prev) => ({ ...prev, ext: undefined }))}
        onClearAll={() => {
          setSearchText('');
          setActiveFilter({});
        }}
        onSelectFile={handleSelectFileResult}
        onViewAllResults={() => setRailTab('files')}
        onClose={() => setSearchOpen(false)}
      />

      <NotificationStack items={notifications} onDismiss={dismissNotification} />
    </div>
  );
}

export default App;
