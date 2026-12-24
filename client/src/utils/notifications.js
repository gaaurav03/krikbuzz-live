const PREF_KEY = 'krikbuzz.wicketAlerts';

export const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window;

export function wicketAlertsEnabled() {
  return notificationsSupported() && Notification.permission === 'granted' && localStorage.getItem(PREF_KEY) === 'on';
}

export async function enableWicketAlerts() {
  if (!notificationsSupported()) return false;
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  const enabled = permission === 'granted';
  localStorage.setItem(PREF_KEY, enabled ? 'on' : 'off');
  return enabled;
}

export function disableWicketAlerts() {
  localStorage.setItem(PREF_KEY, 'off');
}

/** Show a wicket alert via the service worker when available (works on mobile), else the page API. */
export async function notifyWicket({ title, body, tag }) {
  if (!wicketAlertsEnabled()) return;
  const options = { body, tag, icon: '/icon.svg', badge: '/icon.svg' };
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) await registration.showNotification(title, options);
    else new Notification(title, options);
  } catch {
    // Notifications are best-effort.
  }
}
