import { useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { disableWicketAlerts, enableWicketAlerts, notificationsSupported, wicketAlertsEnabled } from '../../utils/notifications.js';
import { cx } from '../../utils/format.js';

/** Opt-in browser notifications for wickets while the tab is in the background. */
export function WicketAlertToggle() {
  const [enabled, setEnabled] = useState(wicketAlertsEnabled);
  const [denied, setDenied] = useState(notificationsSupported() && Notification.permission === 'denied');
  if (!notificationsSupported()) return null;

  const toggle = async () => {
    if (enabled) {
      disableWicketAlerts();
      setEnabled(false);
      return;
    }
    const ok = await enableWicketAlerts();
    setEnabled(ok);
    setDenied(!ok);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={enabled}
      disabled={denied}
      title={denied ? 'Notifications are blocked in your browser settings' : undefined}
      className={cx(
        'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50',
        enabled ? 'border-pitch-500/50 bg-pitch-900 text-pitch-300' : 'border-ink-600 text-fg-muted hover:text-fg',
      )}
    >
      {enabled ? <Bell className="size-3.5" aria-hidden="true" /> : <BellOff className="size-3.5" aria-hidden="true" />}
      {enabled ? 'Wicket alerts on' : 'Wicket alerts'}
    </button>
  );
}
