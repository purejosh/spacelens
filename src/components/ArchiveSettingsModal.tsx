import { useEffect, useState } from 'react';
import { Archive, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { ArchiveTarget } from '../types/disk';
import type { ThemeCopy } from '../lib/themeCopy';

function isUncPath(path: string): boolean {
  const p = path.trim();
  return p.startsWith('\\\\') || p.startsWith('//');
}

interface ArchiveSettingsModalProps {
  targets: ArchiveTarget[];
  copy?: ThemeCopy;
  onClose: () => void;
  onAdd: (label: string, rootPath: string) => Promise<void>;
  onUpdate: (id: string, label: string, rootPath: string) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
}

export function ArchiveSettingsModal({
  targets,
  copy,
  onClose,
  onAdd,
  onUpdate,
  onRemove,
}: ArchiveSettingsModalProps) {
  const [label, setLabel] = useState('');
  const [rootPath, setRootPath] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmedLabel = label.trim();
    const trimmedPath = rootPath.trim();
    if (!trimmedLabel || !trimmedPath) {
      setError('Both a friendly label and root path are required.');
      return;
    }
    setBusy(true);
    try {
      if (editingId) {
        await onUpdate(editingId, trimmedLabel, trimmedPath);
      } else {
        await onAdd(trimmedLabel, trimmedPath);
      }
      setLabel('');
      setRootPath('');
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(id: string) {
    setError(null);
    setBusy(true);
    try {
      await onRemove(id);
      if (editingId === id) {
        setEditingId(null);
        setLabel('');
        setRootPath('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="archive-settings-title"
      onClick={onClose}
    >
      <div className="modal-card modal-wide glass-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header" style={{ alignItems: 'center' }}>
          <div className="modal-icon">
            <Archive size={17} />
          </div>
          <div className="modal-title-group" style={{ flex: 1 }}>
            <h2 id="archive-settings-title" className="modal-title">
              {copy?.targetsTitle ?? 'Archive Targets'}
            </h2>
            <p className="modal-desc">
              Add local drives or network shares (SMB/NFS) as archive destinations. Each target
              stores files inside a <span className="mono">spacelens</span> folder — SpaceLens only
              tracks items it archives there.
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close settings">
            <X size={15} />
          </button>
        </div>

        <div className="target-list">
          {targets.length === 0 ? (
            <div className="target-empty">No archive targets configured yet. Add one below.</div>
          ) : (
            targets.map((t) => {
              const showSmbHint = !t.online && isUncPath(t.rootPath);
              return (
              <div key={t.id} className="target-row">
                <span
                  className={`status-dot ${t.online ? 'online' : 'offline'}`}
                  title={
                    t.online
                      ? 'Target root reachable'
                      : showSmbHint
                        ? 'Share unreachable — save credentials in Windows Credential Manager if required'
                        : 'Target root offline'
                  }
                />
                <div className="target-meta">
                  <div className="target-label">{t.label}</div>
                  <div className="target-path mono" title={t.rootPath}>
                    {t.rootPath}
                  </div>
                  {showSmbHint && (
                    <div className="target-offline-hint">
                      Share unreachable — if it requires a password, save its credentials in Windows
                      Credential Manager.
                    </div>
                  )}
                </div>
                <button
                  className="icon-btn"
                  title="Edit target"
                  aria-label={`Edit ${t.label}`}
                  onClick={() => {
                    setEditingId(t.id);
                    setLabel(t.label);
                    setRootPath(t.rootPath);
                    setError(null);
                  }}
                >
                  <Pencil size={13} />
                </button>
                <button
                  className="icon-btn danger-hover"
                  title="Remove target"
                  aria-label={`Remove ${t.label}`}
                  disabled={busy}
                  onClick={() => void handleRemove(t.id)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
              );
            })
          )}
        </div>

        <form className="target-form" onSubmit={(e) => void handleSubmit(e)}>
          <div className="target-form-grid">
            <input
              id="archive-target-label"
              className="form-input"
              type="text"
              placeholder="Label (e.g. NAS Share)"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <input
              id="archive-target-path"
              className="form-input mono"
              type="text"
              placeholder="Root path (e.g. Z:\Archive or /mnt/nas)"
              value={rootPath}
              onChange={(e) => setRootPath(e.target.value)}
            />
          </div>
          {rootPath.trim() && (
            <div className="modal-desc" style={{ marginTop: 6, fontSize: 11.5 }}>
              Archives will be stored in{' '}
              <span className="mono">
                {rootPath.trim().replace(/[\\/]+$/, '')}
                {rootPath.includes('\\') || /^[a-zA-Z]:/.test(rootPath.trim()) ? '\\' : '/'}
                spacelens
              </span>{' '}
              alongside <span className="mono">README.txt</span> and{' '}
              <span className="mono">.spacelens-target</span>.
            </div>
          )}
          {error && <div className="form-error">{error}</div>}
          <div className="modal-actions">
            {editingId && (
              <button
                type="button"
                className="modal-btn secondary"
                onClick={() => {
                  setEditingId(null);
                  setLabel('');
                  setRootPath('');
                  setError(null);
                }}
              >
                Cancel Edit
              </button>
            )}
            <button
              id="archive-target-submit"
              type="submit"
              className="modal-btn primary"
              disabled={busy}
            >
              <Plus size={13} />
              {editingId ? 'Save Target' : 'Add Target'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
