import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, FolderOutput } from 'lucide-react';
import type { RestoreConflictMode } from '../types/disk';

interface RestoreConflictDialogProps {
  existingPath: string;
  isDir: boolean;
  onCancel: () => void;
  onResolve: (mode: RestoreConflictMode, customDestDir?: string) => void;
}

export function RestoreConflictDialog({
  existingPath,
  isDir,
  onCancel,
  onResolve,
}: RestoreConflictDialogProps) {
  const [showElsewhere, setShowElsewhere] = useState(false);
  const [customDir, setCustomDir] = useState('');
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onCancel();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="restore-conflict-title">
      <div className="modal-card modal-wide glass-panel">
        <div className="modal-header">
          <div className="modal-icon danger">
            <AlertTriangle size={18} />
          </div>
          <div className="modal-title-group">
            <h2 id="restore-conflict-title" className="modal-title">
              Destination already exists
            </h2>
            <p className="modal-desc">
              <span className="mono">{existingPath}</span> already exists. Choose how to restore:
            </p>
          </div>
        </div>

        {showElsewhere && (
          <div className="target-form" style={{ marginTop: 2 }}>
            <input
              id="restore-elsewhere-input"
              className="form-input mono"
              type="text"
              placeholder="Restore into folder (e.g. D:\Restored or /tmp/restored)"
              value={customDir}
              onChange={(e) => setCustomDir(e.target.value)}
              autoFocus
            />
            <div className="modal-actions">
              <button className="modal-btn secondary" onClick={() => setShowElsewhere(false)}>
                Back
              </button>
              <button
                className="modal-btn primary"
                disabled={!customDir.trim()}
                onClick={() => onResolve('restore_elsewhere', customDir.trim())}
              >
                <FolderOutput size={13} />
                Restore Here
              </button>
            </div>
          </div>
        )}

        {!showElsewhere && (
          <div className="modal-actions" style={{ flexWrap: 'wrap' }}>
            <button ref={cancelRef} className="modal-btn secondary" onClick={onCancel}>
              Cancel
            </button>
            <button className="modal-btn secondary" onClick={() => setShowElsewhere(true)}>
              Restore Elsewhere…
            </button>
            {isDir && (
              <button className="modal-btn secondary" onClick={() => onResolve('merge')}>
                Merge
              </button>
            )}
            <button className="modal-btn danger" onClick={() => onResolve('overwrite')}>
              Overwrite
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
