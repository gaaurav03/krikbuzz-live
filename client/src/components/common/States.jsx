import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';
import { Button } from './Button.jsx';
import { cx } from '../../utils/format.js';

export function Skeleton({ className }) {
  return <div className={cx('animate-pulse rounded-md bg-ink-700/70', className)} aria-hidden="true" />;
}

export function LoadingBlock({ label = 'Loading…', lines = 3 }) {
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <span className="sr-only">{label}</span>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cx('h-4', i % 2 ? 'w-2/3' : 'w-full')} />
      ))}
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, description, action, className }) {
  return (
    <div className={cx('flex flex-col items-center justify-center gap-2 px-4 py-8 text-center', className)}>
      <Icon className="size-8 text-fg-subtle" aria-hidden="true" />
      <p className="font-semibold text-fg">{title}</p>
      {description && <p className="max-w-xs text-sm text-fg-muted">{description}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ title = 'Something went wrong', error, onRetry, className }) {
  return (
    <div role="alert" className={cx('flex flex-col items-center gap-3 px-4 py-8 text-center', className)}>
      <AlertTriangle className="size-8 text-extra" aria-hidden="true" />
      <div>
        <p className="font-semibold">{title}</p>
        {error?.message && <p className="mt-1 text-sm text-fg-muted">{error.message}</p>}
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          <RefreshCw className="size-4" aria-hidden="true" /> Try again
        </Button>
      )}
    </div>
  );
}
