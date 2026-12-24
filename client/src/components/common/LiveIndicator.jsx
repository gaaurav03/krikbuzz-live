import { cx } from '../../utils/format.js';

export function LiveDot({ className }) {
  return <span className={cx('inline-block size-2 rounded-full bg-live animate-pulse-ring', className)} aria-hidden="true" />;
}

export function LiveBadge({ className }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-md bg-live/15 px-2 py-0.5 text-[11px] font-bold tracking-widest text-live uppercase', className)}>
      <LiveDot /> Live
    </span>
  );
}

const CONNECTION_COPY = {
  idle: { label: 'Starting', tone: 'bg-fg-subtle' },
  connecting: { label: 'Connecting', tone: 'bg-extra' },
  replaying: { label: 'Catching up', tone: 'bg-extra' },
  live: { label: 'Live', tone: 'bg-pitch-400' },
  reconnecting: { label: 'Reconnecting', tone: 'bg-extra' },
  offline: { label: 'Offline', tone: 'bg-wicket' },
  error: { label: 'Unavailable', tone: 'bg-wicket' },
};

/** Realtime connection status, announced politely to screen readers. */
export function ConnectionStatus({ status, className }) {
  const { label, tone } = CONNECTION_COPY[status] ?? CONNECTION_COPY.idle;
  return (
    <span className={cx('inline-flex items-center gap-1.5 text-xs font-medium text-fg-muted', className)} role="status" aria-live="polite">
      <span className={cx('size-1.5 rounded-full', tone, status === 'live' && 'animate-pulse')} aria-hidden="true" />
      {label}
    </span>
  );
}
