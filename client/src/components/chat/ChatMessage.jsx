import { ShieldCheck } from 'lucide-react';
import { cx, initials, timeAgo } from '../../utils/format.js';

export function ChatMessage({ message, isOwn }) {
  return (
    <li className={cx('flex gap-2.5', isOwn && 'flex-row-reverse')}>
      <span className={cx('flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold', isOwn ? 'bg-pitch-900 text-pitch-300' : 'bg-ink-700 text-fg-muted')} aria-hidden="true">
        {initials(message.userName)}
      </span>
      <div className={cx('max-w-[80%] min-w-0', isOwn && 'text-right')}>
        <p className="flex items-center gap-1.5 text-xs text-fg-subtle" style={{ justifyContent: isOwn ? 'flex-end' : 'flex-start' }}>
          <span className="font-semibold text-fg-muted">{isOwn ? 'You' : message.userName}</span>
          {message.userRole === 'admin' && <ShieldCheck className="size-3 text-pitch-400" aria-label="Admin" />}
          <time dateTime={message.createdAt}>{timeAgo(message.createdAt)}</time>
        </p>
        <p className={cx('mt-1 inline-block rounded-xl px-3 py-2 text-left text-sm break-words', isOwn ? 'rounded-tr-sm bg-pitch-900 text-fg' : 'rounded-tl-sm bg-ink-700 text-fg')}>
          {message.text}
        </p>
      </div>
    </li>
  );
}
