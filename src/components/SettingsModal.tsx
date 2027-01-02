import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Columns2, LayoutGrid, ListTree, Settings, X } from 'lucide-react';
import type { LayoutMode, ThemeMode } from '../types/disk';
import type { ThemeCopy } from '../lib/themeCopy';
import { getThemeMeta, THEME_LIST, type ThemeGroup } from '../lib/themes';

const THEME_GROUPS: ThemeGroup[] = ['Light', 'Dark', 'Special'];

interface SettingsModalProps {
  theme: ThemeMode;
  layoutMode: LayoutMode;
  uiScale: number;
  osScale: number;
  copy: ThemeCopy;
  onThemeChange: (theme: ThemeMode) => void;
  onLayoutChange: (mode: LayoutMode) => void;
  onUiScaleChange: (percent: number) => void;
  onClose: () => void;
}

export function SettingsModal({
  theme,
  layoutMode,
  uiScale,
  osScale,
  copy,
  onThemeChange,
  onLayoutChange,
  onUiScaleChange,
  onClose,
}: SettingsModalProps) {
  const [prevUiScale, setPrevUiScale] = useState(uiScale);
  const [draftScale, setDraftScale] = useState(uiScale);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<number | null>(null);
  const draggingRef = useRef(false);
  const latestDraftRef = useRef(uiScale);
  const committedScaleRef = useRef(uiScale);

  if (uiScale !== prevUiScale) {
    setPrevUiScale(uiScale);
    setDraftScale(uiScale);
  }

  useEffect(() => {
    committedScaleRef.current = uiScale;
    if (!draggingRef.current) {
      latestDraftRef.current = uiScale;
    }
  }, [uiScale]);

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
      if (!draggingRef.current) return;
      draggingRef.current = false;
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      const next = latestDraftRef.current;
      if (next !== committedScaleRef.current) {
        committedScaleRef.current = next;
        onUiScaleChange(next);
      }
    }
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    };
  }, [onUiScaleChange]);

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

  function handleSliderInput(next: number) {
    setDraftScale(next);
    latestDraftRef.current = next;
    // Wait until the user releases the mouse button before zooming mid-drag.
    if (draggingRef.current) return;
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      if (next !== committedScaleRef.current) {
        committedScaleRef.current = next;
        onUiScaleChange(next);
      }
    }, 350);
  }

  function handlePointerDown() {
    draggingRef.current = true;
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
  }

  function handleResetScale() {
    draggingRef.current = false;
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setDraftScale(100);
    latestDraftRef.current = 100;
    committedScaleRef.current = 100;
    onUiScaleChange(100);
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
      <div className="modal-card glass-panel" onClick={(e) => e.stopPropagation()}>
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
              onPointerDown={handlePointerDown}
              onChange={(e) => handleSliderInput(Number(e.target.value))}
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
