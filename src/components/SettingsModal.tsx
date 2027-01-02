import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronUp,
  Columns2,
  LayoutGrid,
  ListTree,
  Settings,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { LayoutMode, ThemeMode } from '../types/disk';
import type { ThemeCopy } from '../lib/themeCopy';
import { getThemeMeta, THEME_LIST, type ThemeGroup } from '../lib/themes';

const THEME_GROUPS: ThemeGroup[] = ['Light', 'Dark', 'Special'];
type SettingsTab = 'general' | 'transfers';

const MAX_BANDWIDTH_MBS = 1000;
const MIN_SIMULTANEOUS = 1;
const MAX_SIMULTANEOUS = 20;

interface SettingsModalProps {
  theme: ThemeMode;
  layoutMode: LayoutMode;
  uiScale: number;
  osScale: number;
  bandwidthLimitMb: number;
  maxConcurrentTransfers: number;
  copy: ThemeCopy;
  onThemeChange: (theme: ThemeMode) => void;
  onLayoutChange: (mode: LayoutMode) => void;
  onUiScaleChange: (percent: number) => void;
  onBandwidthLimitChange: (mbPerSec: number) => void;
  onMaxConcurrentChange: (count: number) => void;
  onClose: () => void;
}

export function SettingsModal({
  theme,
  layoutMode,
  uiScale,
  osScale,
  bandwidthLimitMb,
  maxConcurrentTransfers,
  copy,
  onThemeChange,
  onLayoutChange,
  onUiScaleChange,
  onBandwidthLimitChange,
  onMaxConcurrentChange,
  onClose,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');

  // UI Scale slider (pointer-up commit + keyboard debounce)
  const [prevUiScale, setPrevUiScale] = useState(uiScale);
  const [draftScale, setDraftScale] = useState(uiScale);
  const debounceScaleRef = useRef<number | null>(null);
  const draggingScaleRef = useRef(false);
  const latestDraftScaleRef = useRef(uiScale);
  const committedScaleRef = useRef(uiScale);

  // Bandwidth slider (step 10 on drag, ±1 on arrow keys, pointer-up commit)
  const [prevBw, setPrevBw] = useState(bandwidthLimitMb);
  const [draftBw, setDraftBw] = useState(bandwidthLimitMb);
  const debounceBwRef = useRef<number | null>(null);
  const draggingBwRef = useRef(false);
  const latestDraftBwRef = useRef(bandwidthLimitMb);
  const committedBwRef = useRef(bandwidthLimitMb);

  // Simultaneous transfers numeric field
  const [concurrentInput, setConcurrentInput] = useState(String(maxConcurrentTransfers));
  const [prevConcurrent, setPrevConcurrent] = useState(maxConcurrentTransfers);

  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement>(null);

  if (uiScale !== prevUiScale) {
    setPrevUiScale(uiScale);
    setDraftScale(uiScale);
  }
  if (bandwidthLimitMb !== prevBw) {
    setPrevBw(bandwidthLimitMb);
    setDraftBw(bandwidthLimitMb);
  }
  if (maxConcurrentTransfers !== prevConcurrent) {
    setPrevConcurrent(maxConcurrentTransfers);
    setConcurrentInput(String(maxConcurrentTransfers));
  }

  useEffect(() => {
    committedScaleRef.current = uiScale;
    if (!draggingScaleRef.current) latestDraftScaleRef.current = uiScale;
  }, [uiScale]);

  useEffect(() => {
    committedBwRef.current = bandwidthLimitMb;
    if (!draggingBwRef.current) latestDraftBwRef.current = bandwidthLimitMb;
  }, [bandwidthLimitMb]);

  useEffect(() => {
    if (!themeMenuOpen) return;
    function onOutside(e: MouseEvent) {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
    }
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [themeMenuOpen]);

  useEffect(() => {
    function finishDrag() {
      if (draggingScaleRef.current) {
        draggingScaleRef.current = false;
        if (debounceScaleRef.current !== null) {
          window.clearTimeout(debounceScaleRef.current);
          debounceScaleRef.current = null;
        }
        const next = latestDraftScaleRef.current;
        if (next !== committedScaleRef.current) {
          committedScaleRef.current = next;
          onUiScaleChange(next);
        }
      }
      if (draggingBwRef.current) {
        draggingBwRef.current = false;
        if (debounceBwRef.current !== null) {
          window.clearTimeout(debounceBwRef.current);
          debounceBwRef.current = null;
        }
        const next = latestDraftBwRef.current;
        if (next !== committedBwRef.current) {
          committedBwRef.current = next;
          onBandwidthLimitChange(next);
        }
      }
    }
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      if (debounceScaleRef.current !== null) window.clearTimeout(debounceScaleRef.current);
      if (debounceBwRef.current !== null) window.clearTimeout(debounceBwRef.current);
    };
  }, [onUiScaleChange, onBandwidthLimitChange]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (themeMenuOpen) {
          e.stopPropagation();
          setThemeMenuOpen(false);
        } else {
          onClose();
        }
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, themeMenuOpen]);

  function handleScaleSliderInput(next: number) {
    setDraftScale(next);
    latestDraftScaleRef.current = next;
    if (draggingScaleRef.current) return;
    if (debounceScaleRef.current !== null) window.clearTimeout(debounceScaleRef.current);
    debounceScaleRef.current = window.setTimeout(() => {
      debounceScaleRef.current = null;
      if (next !== committedScaleRef.current) {
        committedScaleRef.current = next;
        onUiScaleChange(next);
      }
    }, 350);
  }

  function handleScalePointerDown() {
    draggingScaleRef.current = true;
    if (debounceScaleRef.current !== null) {
      window.clearTimeout(debounceScaleRef.current);
      debounceScaleRef.current = null;
    }
  }

  function handleResetScale() {
    draggingScaleRef.current = false;
    if (debounceScaleRef.current !== null) {
      window.clearTimeout(debounceScaleRef.current);
      debounceScaleRef.current = null;
    }
    setDraftScale(100);
    latestDraftScaleRef.current = 100;
    committedScaleRef.current = 100;
    onUiScaleChange(100);
  }

  function commitBw(nextRaw: number, immediate = false) {
    const next = Math.max(0, Math.min(MAX_BANDWIDTH_MBS, Math.round(nextRaw)));
    setDraftBw(next);
    latestDraftBwRef.current = next;
    if (debounceBwRef.current !== null) {
      window.clearTimeout(debounceBwRef.current);
      debounceBwRef.current = null;
    }
    if (immediate) {
      if (next !== committedBwRef.current) {
        committedBwRef.current = next;
        onBandwidthLimitChange(next);
      }
      return;
    }
    debounceBwRef.current = window.setTimeout(() => {
      debounceBwRef.current = null;
      if (next !== committedBwRef.current) {
        committedBwRef.current = next;
        onBandwidthLimitChange(next);
      }
    }, 260);
  }

  function handleBwSliderInput(next: number) {
    if (draggingBwRef.current) {
      const snapped = Math.max(0, Math.min(MAX_BANDWIDTH_MBS, Math.round(next / 10) * 10));
      setDraftBw(snapped);
      latestDraftBwRef.current = snapped;
      return;
    }
    commitBw(next, false);
  }

  function handleBwPointerDown() {
    draggingBwRef.current = true;
    if (debounceBwRef.current !== null) {
      window.clearTimeout(debounceBwRef.current);
      debounceBwRef.current = null;
    }
  }

  function handleBwKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (
      e.key === 'ArrowRight' ||
      e.key === 'ArrowUp' ||
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowDown'
    ) {
      e.preventDefault();
      const delta = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : -1;
      const step = e.shiftKey ? 10 : 1;
      commitBw(latestDraftBwRef.current + delta * step, false);
    }
  }

  function commitConcurrent(raw: number) {
    const clamped = Math.max(MIN_SIMULTANEOUS, Math.min(MAX_SIMULTANEOUS, Math.round(raw)));
    setConcurrentInput(String(clamped));
    if (clamped !== maxConcurrentTransfers) {
      onMaxConcurrentChange(clamped);
    }
  }

  const effectivePct = Math.round(osScale * draftScale);
  const activeTheme = getThemeMeta(theme);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={onClose}
    >
      <div className="modal-card glass-panel settings-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header" style={{ alignItems: 'center' }}>
          <div className="modal-icon">
            <Settings size={17} />
          </div>
          <div className="modal-title-group" style={{ flex: 1 }}>
            <h2 id="settings-modal-title" className="modal-title">
              {copy.settingsTitle}
            </h2>
            <p className="modal-desc">{copy.settingsSubtitle}</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close settings">
            <X size={15} />
          </button>
        </div>

        <div className="settings-tabs" role="tablist" aria-label="Settings sections">
          <button
            type="button"
            id="settings-tab-general"
            role="tab"
            aria-selected={activeTab === 'general'}
            className={`settings-tab-btn ${activeTab === 'general' ? 'active' : ''}`}
            onClick={() => setActiveTab('general')}
          >
            <SlidersHorizontal size={13} />
            General
          </button>
          <button
            type="button"
            id="settings-tab-transfers"
            role="tab"
            aria-selected={activeTab === 'transfers'}
            className={`settings-tab-btn ${activeTab === 'transfers' ? 'active' : ''}`}
            onClick={() => {
              setThemeMenuOpen(false);
              setActiveTab('transfers');
            }}
          >
            <ArrowLeftRight size={13} />
            Transfers
          </button>
        </div>

        {activeTab === 'general' ? (
          <>
            <div className="settings-group">
              <div className="settings-section-label">Theme</div>
              <div className="theme-select-wrap" ref={themeMenuRef}>
                <button
                  type="button"
                  id="settings-theme-dropdown-btn"
                  className={`theme-select-trigger ${themeMenuOpen ? 'open' : ''}`}
                  aria-haspopup="listbox"
                  aria-expanded={themeMenuOpen}
                  onClick={() => setThemeMenuOpen((o) => !o)}
                >
                  <span className="theme-select-left">
                    <span className="theme-swatches" aria-hidden="true">
                      {activeTheme.swatches.map((hex, i) => (
                        <span
                          key={i}
                          className="theme-swatch-dot"
                          style={{ background: hex }}
                        />
                      ))}
                    </span>
                    <span className="theme-select-label">{activeTheme.label}</span>
                    {activeTheme.isPro && <span className="pro-badge">PRO</span>}
                    <span className="theme-select-group-tag">{activeTheme.group}</span>
                  </span>
                  <ChevronDown
                    size={14}
                    style={{
                      opacity: 0.7,
                      transform: themeMenuOpen ? 'rotate(180deg)' : undefined,
                      transition: 'transform 140ms ease',
                    }}
                  />
                </button>

                {themeMenuOpen && (
                  <div className="theme-select-menu glass-panel" role="listbox" aria-label="Color theme">
                    {THEME_GROUPS.map((group) => {
                      const items = THEME_LIST.filter((t) => t.group === group);
                      return (
                        <div key={group} className="theme-select-section">
                          <div className="theme-select-group-label">{group}</div>
                          {items.map((item) => {
                            const selected = item.id === theme;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                id={`settings-theme-${item.id}-btn`}
                                role="option"
                                aria-selected={selected}
                                className={`theme-select-option ${selected ? 'active' : ''}`}
                                onClick={() => {
                                  onThemeChange(item.id);
                                  setThemeMenuOpen(false);
                                }}
                              >
                                <span className="theme-swatches" aria-hidden="true">
                                  {item.swatches.map((hex, i) => (
                                    <span
                                      key={i}
                                      className="theme-swatch-dot"
                                      style={{ background: hex }}
                                    />
                                  ))}
                                </span>
                                <span className="theme-select-opt-label">{item.label}</span>
                                {item.isPro && <span className="pro-badge">PRO</span>}
                                {selected && <Check size={13} style={{ color: 'var(--accent-text)' }} />}
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="settings-group">
              <div className="settings-section-label">Layout</div>
              <div className="settings-segmented" role="group" aria-label="Workspace layout">
                <button
                  id="settings-layout-split-btn"
                  className={`settings-seg-btn ${layoutMode === 'split' ? 'active' : ''}`}
                  onClick={() => onLayoutChange('split')}
                >
                  <Columns2 size={14} style={{ transform: 'rotate(90deg)' }} />
                  Split
                </button>
                <button
                  id="settings-layout-map-btn"
                  className={`settings-seg-btn ${layoutMode === 'map' ? 'active' : ''}`}
                  onClick={() => onLayoutChange('map')}
                >
                  <LayoutGrid size={14} />
                  Treemap
                </button>
                <button
                  id="settings-layout-tree-btn"
                  className={`settings-seg-btn ${layoutMode === 'tree' ? 'active' : ''}`}
                  onClick={() => onLayoutChange('tree')}
                >
                  <ListTree size={14} />
                  Tree
                </button>
              </div>
            </div>

            <div className="settings-group">
              <div className="settings-scale-header">
                <label htmlFor="settings-ui-scale-slider" className="settings-section-label">
                  UI Scale
                </label>
                <div className="settings-scale-readout mono">
                  <span>{draftScale}%</span>
                  {osScale > 1.01 && (
                    <span className="settings-scale-eff">· {effectivePct}% eff.</span>
                  )}
                  {draftScale !== 100 && (
                    <button
                      type="button"
                      id="settings-ui-scale-reset-btn"
                      className="settings-scale-reset"
                      onClick={handleResetScale}
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
              <div className="settings-scale-wrap">
                <span className="settings-scale-bound mono">60%</span>
                <input
                  id="settings-ui-scale-slider"
                  type="range"
                  className="settings-scale-slider"
                  min={60}
                  max={200}
                  step={10}
                  value={draftScale}
                  onPointerDown={handleScalePointerDown}
                  onChange={(e) => handleScaleSliderInput(Number(e.target.value))}
                  aria-label="UI scale multiplier"
                />
                <span className="settings-scale-bound mono">200%</span>
              </div>
              <p className="settings-scale-hint">
                Shortcuts: <span className="kbd-hint">Ctrl</span> <span className="kbd-hint">−</span> /{' '}
                <span className="kbd-hint">+</span> to resize · <span className="kbd-hint">Ctrl</span>{' '}
                <span className="kbd-hint">0</span> to reset
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="settings-group">
              <div className="settings-scale-header">
                <label htmlFor="settings-bw-slider" className="settings-section-label settings-label-row">
                  Bandwidth Limit
                  <span className="pro-badge">PRO</span>
                </label>
                <div className="settings-scale-readout mono">
                  <span>{draftBw === 0 ? 'Unlimited' : `${draftBw} MB/s`}</span>
                  {draftBw !== 0 && (
                    <button
                      type="button"
                      id="settings-bw-reset-btn"
                      className="settings-scale-reset"
                      onClick={() => commitBw(0, true)}
                    >
                      Unlimited
                    </button>
                  )}
                </div>
              </div>
              <div className="settings-scale-wrap">
                <span className="settings-scale-bound mono">∞</span>
                <input
                  id="settings-bw-slider"
                  type="range"
                  className="settings-scale-slider"
                  min={0}
                  max={MAX_BANDWIDTH_MBS}
                  step={1}
                  value={draftBw}
                  onPointerDown={handleBwPointerDown}
                  onKeyDown={handleBwKeyDown}
                  onChange={(e) => handleBwSliderInput(Number(e.target.value))}
                  aria-label="Aggregate bandwidth limit in MB/s"
                />
                <span className="settings-scale-bound mono">{MAX_BANDWIDTH_MBS}</span>
              </div>
              <p className="settings-scale-hint">
                Drag in <strong>10 MB/s</strong> steps · focus slider and use{' '}
                <span className="kbd-hint">←</span> / <span className="kbd-hint">→</span> for ±1 MB/s.
                Applies immediately to ongoing and queued transfers.
              </p>
            </div>

            <div className="settings-group">
              <div className="settings-inline-row">
                <div className="settings-inline-copy">
                  <label htmlFor="settings-concurrent-input" className="settings-section-label">
                    Simultaneous Transfers
                  </label>
                  <p className="settings-scale-hint" style={{ marginTop: 2 }}>
                    New jobs past this limit wait in the queue. Lowering won&apos;t pause active
                    transfers; raising starts queued jobs immediately.
                  </p>
                </div>
                <div className="stepper-control">
                  <input
                    id="settings-concurrent-input"
                    type="number"
                    className="stepper-input mono"
                    min={MIN_SIMULTANEOUS}
                    max={MAX_SIMULTANEOUS}
                    value={concurrentInput}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setConcurrentInput(raw);
                      const parsed = Number.parseInt(raw, 10);
                      if (Number.isFinite(parsed) && parsed >= MIN_SIMULTANEOUS && parsed <= MAX_SIMULTANEOUS) {
                        onMaxConcurrentChange(parsed);
                      }
                    }}
                    onBlur={() => {
                      const parsed = Number.parseInt(concurrentInput, 10);
                      commitConcurrent(Number.isFinite(parsed) ? parsed : maxConcurrentTransfers);
                    }}
                    aria-label="Maximum simultaneous transfers"
                  />
                  <div className="stepper-arrows">
                    <button
                      type="button"
                      className="stepper-arrow-btn"
                      disabled={maxConcurrentTransfers >= MAX_SIMULTANEOUS}
                      onClick={() => commitConcurrent(maxConcurrentTransfers + 1)}
                      aria-label="Increase simultaneous transfers"
                    >
                      <ChevronUp size={11} />
                    </button>
                    <button
                      type="button"
                      className="stepper-arrow-btn"
                      disabled={maxConcurrentTransfers <= MIN_SIMULTANEOUS}
                      onClick={() => commitConcurrent(maxConcurrentTransfers - 1)}
                      aria-label="Decrease simultaneous transfers"
                    >
                      <ChevronDown size={11} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}

        <div className="modal-actions">
          {copy.deckStamp && <span className="settings-deck-stamp mono">{copy.deckStamp}</span>}
          <button className="modal-btn secondary" onClick={onClose} autoFocus>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
