import { useEffect, useRef, useState } from 'react';
import { Columns2, LayoutGrid, ListTree, Moon, Settings, Sun, X, Zap } from 'lucide-react';
import type { LayoutMode, ThemeMode } from '../types/disk';
import type { ThemeCopy } from '../lib/themeCopy';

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
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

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
          <div className="settings-segmented" role="group" aria-label="Color theme">
            <button
              id="settings-theme-light-btn"
              className={`settings-seg-btn ${theme === 'light' ? 'active' : ''}`}
              onClick={() => onThemeChange('light')}
            >
              <Sun size={14} />
              Light
            </button>
            <button
              id="settings-theme-dark-btn"
              className={`settings-seg-btn ${theme === 'dark' ? 'active' : ''}`}
              onClick={() => onThemeChange('dark')}
            >
              <Moon size={14} />
              Dark
            </button>
            <button
              id="settings-theme-cyberpunk-btn"
              className={`settings-seg-btn ${theme === 'cyberpunk' ? 'active' : ''}`}
              onClick={() => onThemeChange('cyberpunk')}
            >
              <Zap size={14} />
              {copy.themeLabel}
            </button>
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
