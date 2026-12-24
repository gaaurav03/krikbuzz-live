import { forwardRef } from 'react';
import { Loader2 } from 'lucide-react';
import { cx } from '../../utils/format.js';

const VARIANTS = {
  primary: 'bg-pitch-400 text-ink-950 hover:bg-pitch-300 disabled:bg-pitch-400/40',
  secondary: 'bg-ink-700 text-fg hover:bg-ink-600 border border-ink-600 disabled:opacity-50',
  ghost: 'text-fg-muted hover:text-fg hover:bg-ink-700 disabled:opacity-50',
  danger: 'bg-wicket/15 text-wicket hover:bg-wicket/25 border border-wicket/40',
};
const SIZES = { sm: 'h-8 px-3 text-sm', md: 'h-10 px-4 text-sm', lg: 'h-12 px-5 text-base' };

export const Button = forwardRef(function Button({ variant = 'primary', size = 'md', loading = false, className, children, disabled, ...props }, ref) {
  return (
    <button
      ref={ref}
      className={cx('inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors disabled:cursor-not-allowed', VARIANTS[variant], SIZES[size], className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
});
