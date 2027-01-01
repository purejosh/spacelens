import { useEffect } from 'react';
import { Columns2, LayoutGrid, ListTree, Moon, Settings, Sun, X, Zap } from 'lucide-react';
import type { LayoutMode, ThemeMode } from '../types/disk';

interface SettingsModalProps {
  theme: ThemeMode;
  layoutMode: LayoutMode;
  onThemeChange: (theme: ThemeMode) => void;
  onLayoutChange: (mode: LayoutMode) => void;
  onClose: () => void;
}

export function SettingsModal({
  theme,
  layoutMode,
  onThemeChange,
  onLayoutChange,
  onClose,
}: SettingsModalProps) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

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
              Settings
            </h2>
            <p className="modal-desc">Appearance and workspace layout preferences.</p>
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
              Cyberpunk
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

        <div className="modal-actions">
          <button className="modal-btn secondary" onClick={onClose} autoFocus>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
