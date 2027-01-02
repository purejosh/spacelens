import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ExternalLink,
  HardDrive,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  Usb,
  X,
  Zap,
} from 'lucide-react';
import type { DriveInfo } from '../types/disk';
import { formatBytes } from '../lib/categories';
import { isCustomNetworkShareId, normalizeSharePath } from '../lib/networkShares';

interface DisksViewProps {
  drives: DriveInfo[];
  activeDrive: DriveInfo | null;
  isAdmin: boolean;
  onRefresh: () => void;
  onSelectDrive: (drive: DriveInfo) => void;
  onAddShare: (label: string, path: string) => void;
  onRemoveShare: (shareId: string) => void;
  onOpenPath: (path: string) => void;
  onBack: () => void;
}

function DiskIcon({ drive, size = 18 }: { drive: DriveInfo; size?: number }) {
  if (drive.isRemovable) return <Usb size={size} strokeWidth={1.8} />;
  if (drive.driveKind === 'Network') return <Server size={size} strokeWidth={1.75} />;
  return <HardDrive size={size} strokeWidth={1.8} />;
}

export function DisksView({
  drives,
  activeDrive,
  isAdmin,
  onRefresh,
  onSelectDrive,
  onAddShare,
  onRemoveShare,
  onOpenPath,
  onBack,
}: DisksViewProps) {
  const [showAddShare, setShowAddShare] = useState(false);
  const [shareLabel, setShareLabel] = useState('');
  const [sharePath, setSharePath] = useState('');
  const [shareError, setShareError] = useState<string | null>(null);

  const knownCapacityDrives = drives.filter((d) => d.totalBytes > 0);
  const totalBytes = knownCapacityDrives.reduce((acc, d) => acc + d.totalBytes, 0);
  const usedBytes = knownCapacityDrives.reduce((acc, d) => acc + d.usedBytes, 0);
  const freeBytes = knownCapacityDrives.reduce((acc, d) => acc + d.freeBytes, 0);
  const usedPct = totalBytes > 0 ? Math.min(100, Math.round((usedBytes / totalBytes) * 100)) : 0;

  function handleShareSubmit(e: React.FormEvent) {
    e.preventDefault();
    setShareError(null);
    const normalized = normalizeSharePath(sharePath);
    if (!normalized) {
      setShareError('Enter an SMB UNC path (e.g. \\\\server\\share) or mounted NFS path.');
      return;
    }
    const label =
      shareLabel.trim() ||
      normalized.split(/[\\/]/).filter(Boolean).pop() ||
      'Network Share';
    if (drives.some((d) => d.path.toLowerCase() === normalized.toLowerCase())) {
      setShareError('That share path is already in the list.');
      return;
    }
    onAddShare(label, normalized);
    setShareLabel('');
    setSharePath('');
    setShowAddShare(false);
  }

  return (
    <section className="archived-view glass-panel disks-view" aria-label="All mounted disks">
      <div className="disks-header">
        <div className="disks-title-group">
          <div className="disks-title-row">
            <button
              type="button"
              id="disks-back-btn"
              className="disks-back-btn"
              onClick={onBack}
              title="Back to Explorer"
              aria-label="Back to Explorer"
            >
              <ArrowLeft size={14} />
            </button>
            <h2 className="archived-title">All Disks</h2>
            <span className="status-pill neutral mono">{drives.length} listed</span>
            {isAdmin && (
              <span className="status-pill healthy" title="Elevated — NTFS $MFT direct read enabled">
                <ShieldCheck size={11} />
                Elevated
              </span>
            )}
          </div>
          <p className="disks-subtitle">
            Detailed overview of mounted drives, network shares, filesystems, and scan engines.
          </p>
        </div>

        <div className="disks-actions">
          <button
            type="button"
            id="disks-add-share-btn"
            className="modal-btn secondary"
            onClick={() => {
              setShareError(null);
              setShowAddShare((v) => !v);
            }}
            title="Add an SMB or NFS share to scan"
          >
            <Plus size={13.5} />
            Add Share
          </button>
          <button
            type="button"
            id="disks-refresh-btn"
            className="modal-btn secondary"
            onClick={onRefresh}
            title="Refresh mounted disks"
          >
            <RefreshCw size={13.5} />
            Refresh
          </button>
        </div>
      </div>

      {showAddShare && (
        <form className="add-share-panel" onSubmit={handleShareSubmit} aria-label="Add SMB or NFS share">
          <div className="add-share-header">
            <span className="add-share-title">
              <Server size={14} />
              Add SMB / NFS Network Share
            </span>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setShowAddShare(false)}
              aria-label="Close add share form"
            >
              <X size={14} />
            </button>
          </div>
          <div className="share-warning" role="note">
            <AlertTriangle size={13} />
            <span>
              Scanning network shares (SMB/NFS) is usually much slower than local drives because
              files must be walked over the network. Please be patient on large shares.
            </span>
          </div>
          <div className="share-form-row">
            <div className="share-field">
              <label htmlFor="share-label-input">Label (optional)</label>
              <input
                id="share-label-input"
                type="text"
                placeholder="e.g. NAS Media"
                value={shareLabel}
                onChange={(e) => setShareLabel(e.target.value)}
              />
            </div>
            <div className="share-field">
              <label htmlFor="share-path-input">Share Path</label>
              <input
                id="share-path-input"
                type="text"
                className="mono"
                placeholder="\\\\10.0.0.20\\media or /mnt/nas"
                value={sharePath}
                onChange={(e) => {
                  setSharePath(e.target.value);
                  if (shareError) setShareError(null);
                }}
                autoFocus
              />
            </div>
            <button type="submit" id="share-save-btn" className="modal-btn primary">
              <Plus size={13.5} />
              Add Share
            </button>
          </div>
          {shareError && <div className="share-error">{shareError}</div>}
        </form>
      )}

      {knownCapacityDrives.length > 0 && (
        <div className="disks-summary-grid">
          <div className="disks-kpi">
            <span className="disks-kpi-label">Combined Capacity</span>
            <span className="disks-kpi-value mono">{formatBytes(totalBytes)}</span>
          </div>
          <div className="disks-kpi">
            <span className="disks-kpi-label">Total Used</span>
            <span className="disks-kpi-value mono">
              {formatBytes(usedBytes)} <span className="disks-kpi-sub">({usedPct}%)</span>
            </span>
          </div>
          <div className="disks-kpi">
            <span className="disks-kpi-label">Total Free</span>
            <span className="disks-kpi-value mono">{formatBytes(freeBytes)}</span>
          </div>
          <div className="disks-kpi">
            <span className="disks-kpi-label">MFT-Ready Volumes</span>
            <span className="disks-kpi-value mono">
              {drives.filter((d) => d.supportsMft).length} / {drives.length}
            </span>
          </div>
        </div>
      )}

      <div className="disks-grid" role="list" aria-label="Mounted drives">
        {drives.length === 0 ? (
          <div className="target-empty">No mounted disks detected.</div>
        ) : (
          drives.map((drive) => {
            const hasCap = drive.totalBytes > 0;
            const pct = hasCap
              ? Math.min(100, Math.round((drive.usedBytes / drive.totalBytes) * 100))
              : 0;
            const isActive = activeDrive?.id === drive.id;
            const isCustomShare = isCustomNetworkShareId(drive.id);
            const tone = pct >= 90 ? 'critical' : pct >= 75 ? 'warn' : 'ok';

            return (
              <article
                key={drive.id}
                role="listitem"
                className={`disk-card ${isActive ? 'active' : ''}`}
              >
                <div className="disk-card-top">
                  <div className="disk-card-id">
                    <div
                      className={`disk-card-icon ${drive.isRemovable ? 'usb' : drive.driveKind === 'Network' ? 'network' : ''}`}
                    >
                      <DiskIcon drive={drive} size={18} />
                    </div>
                    <div className="disk-card-titles">
                      <div className="disk-card-name">
                        <span>{drive.label}</span>
                        {drive.id.length === 1 && (
                          <span className="disk-letter-tag mono">{drive.id}:</span>
                        )}
                        {isCustomShare && <span className="disk-custom-tag">Share</span>}
                        {isActive && <span className="disk-current-tag">Active</span>}
                      </div>
                      <span className="disk-card-path mono" title={drive.path}>
                        {drive.path}
                      </span>
                    </div>
                  </div>
                  {drive.supportsMft ? (
                    <span className="mft-pill" title="Direct NTFS Master File Table scanning">
                      <Zap size={9} fill="currentColor" strokeWidth={0} />
                      MFT
                    </span>
                  ) : (
                    <span className="status-pill neutral">
                      {drive.driveKind === 'Network' ? 'Network' : 'Standard'}
                    </span>
                  )}
                </div>

                {hasCap ? (
                  <div className="disk-card-meter-block">
                    <div className="disk-card-meter">
                      <div
                        className={`disk-card-meter-fill ${tone}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="disk-card-meter-meta mono">
                      <span>
                        {formatBytes(drive.usedBytes)} used · {formatBytes(drive.freeBytes)} free
                      </span>
                      <span>
                        {pct}% of {formatBytes(drive.totalBytes)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="disk-card-meter-block">
                    <div className="disk-card-meter-meta mono">
                      <span>
                        {drive.driveKind === 'Network'
                          ? 'Network share — scans may take longer than local drives'
                          : 'Capacity unavailable on this mount'}
                      </span>
                    </div>
                  </div>
                )}

                <dl className="disk-meta-grid">
                  <div>
                    <dt>Type</dt>
                    <dd>{drive.driveKind}</dd>
                  </div>
                  <div>
                    <dt>Filesystem</dt>
                    <dd className="mono">{drive.fsType || 'Unknown'}</dd>
                  </div>
                  <div>
                    <dt>Volume Serial</dt>
                    <dd className="mono">{drive.volumeSerial ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>Scan Engine</dt>
                    <dd>{drive.supportsMft ? 'NTFS $MFT' : 'Parallel Walker'}</dd>
                  </div>
                </dl>

                <div className="disk-card-actions">
                  <button
                    type="button"
                    className="modal-btn primary disk-scan-btn"
                    onClick={() => onSelectDrive(drive)}
                  >
                    {isActive ? 'Open Scan' : drive.driveKind === 'Network' ? 'Scan Share' : 'Scan Disk'}
                  </button>
                  <button
                    type="button"
                    className="modal-btn secondary"
                    onClick={() => onOpenPath(drive.path)}
                    title={`Open ${drive.path} in file manager`}
                  >
                    <ExternalLink size={13} />
                    Open
                  </button>
                  {isCustomShare && (
                    <button
                      type="button"
                      className="modal-btn secondary disk-remove-btn"
                      onClick={() => onRemoveShare(drive.id)}
                      title={`Remove saved share ${drive.label}`}
                      aria-label={`Remove saved share ${drive.label}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
