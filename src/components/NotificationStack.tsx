import { useEffect, useState } from 'react';
import { AlertTriangle, Check, HardDrive, Usb, X, ZoomIn } from 'lucide-react';

export interface AppNotification {
  id: string;
  kind: 'info' | 'drive' | 'error';
  title: string;
  message?: string;
  icon?: 'check' | 'usb' | 'hdd' | 'zoom' | 'alert';
  durationMs: number;
  /** Bumped on in-place updates to extend timeout without remounting or replaying enter animation. */
  revision: number;
  action?: {
    label: string;
    id?: string;
    onClick: () => void;
  };
}

interface NotificationItemProps {
  item: AppNotification;
  onDismiss: (id: string) => void;
}

function NotificationItem({ item, onDismiss }: NotificationItemProps) {
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => onDismiss(item.id), item.durationMs);
    return () => window.clearTimeout(timer);
  }, [item.id, item.durationMs, item.revision, paused, onDismiss]);

  const iconEl =
    item.icon === 'usb' ? (
      <Usb size={15} />
    ) : item.icon === 'hdd' ? (
      <HardDrive size={15} />
    ) : item.icon === 'zoom' ? (
      <ZoomIn size={14} />
    ) : item.icon === 'alert' || item.kind === 'error' ? (
      <AlertTriangle size={14} />
    ) : (
      <Check size={14} />
    );

  return (
    <div
      className={`notif-card glass-panel ${item.kind === 'error' ? 'error' : ''} ${item.kind === 'drive' ? 'drive' : ''}`}
      role="status"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="notif-icon" aria-hidden="true">
        {iconEl}
      </div>
      <div className="notif-body">
        <div className="notif-title">{item.title}</div>
        {item.message && <div className="notif-meta">{item.message}</div>}
      </div>
      {item.action && (
        <button
          type="button"
          id={item.action.id}
          className="notif-action-btn"
          onClick={() => {
            item.action?.onClick();
            onDismiss(item.id);
          }}
        >
          {item.action.label}
        </button>
      )}
      <button
        type="button"
        className="notif-close"
        onClick={() => onDismiss(item.id)}
        aria-label="Dismiss notification"
      >
        <X size={13} />
      </button>
    </div>
  );
}

interface NotificationStackProps {
  items: AppNotification[];
  onDismiss: (id: string) => void;
}

export function NotificationStack({ items, onDismiss }: NotificationStackProps) {
  if (items.length === 0) return null;
  // Cap visible stack at 3 so bursts never clutter the workspace.
  const visible = items.slice(-3);

  return (
    <div className="notif-stack" aria-label="Notifications">
      {visible.map((item) => (
        <NotificationItem key={item.id} item={item} onDismiss={onDismiss} />
      ))}
    </div>
  );
}
