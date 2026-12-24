import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { MessagesSquare, Send, ShieldAlert, Timer } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLiveMatch } from '../../context/LiveMatchContext.jsx';
import { useChatHistory } from '../../hooks/useMatchQueries.js';
import { matchApi } from '../../services/matchApi.js';
import { Panel } from '../common/Panel.jsx';
import { Button } from '../common/Button.jsx';
import { EmptyState, ErrorState, LoadingBlock } from '../common/States.jsx';
import { ChatMessage } from './ChatMessage.jsx';
import { cx } from '../../utils/format.js';

const MAX_LENGTH = 280;

export function ChatPanel() {
  const { matchId, chat: liveMessages } = useLiveMatch();
  const { user, isAuthenticated } = useAuth();
  const history = useChatHistory(matchId);
  const [text, setText] = useState('');
  const [notice, setNotice] = useState(null);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [, forceTick] = useState(0);
  const listRef = useRef(null);
  const stickToBottom = useRef(true);

  const messages = useMemo(() => {
    const byId = new Map();
    for (const message of [...(history.data ?? []), ...liveMessages]) byId.set(message.id, message);
    return [...byId.values()].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  }, [history.data, liveMessages]);

  // Keep the newest message in view unless the fan scrolled up to read.
  useEffect(() => {
    const list = listRef.current;
    if (list && stickToBottom.current) list.scrollTop = list.scrollHeight;
  }, [messages.length]);

  // Re-render once a second while rate-limited so the countdown updates.
  const cooldown = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
  useEffect(() => {
    if (!cooldown) return undefined;
    const timer = setTimeout(() => forceTick((n) => n + 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown, cooldownUntil]);

  const send = useMutation({
    mutationFn: (body) => matchApi.sendChat(matchId, body),
    onSuccess: () => {
      setText('');
      setNotice(null);
      stickToBottom.current = true;
    },
    onError: (error) => {
      if (error.code === 'MESSAGE_BLOCKED') setNotice({ tone: 'moderation', text: error.message.replace(/^Message blocked by moderation: /, '') });
      else if (error.code === 'RATE_LIMITED') {
        setCooldownUntil(Date.now() + (error.details?.retryAfterMs ?? 5000));
        setNotice({ tone: 'rate', text: 'You can send 5 messages every 10 seconds.' });
      } else setNotice({ tone: 'error', text: error.message });
    },
  });

  const submit = (event) => {
    event.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || send.isPending || cooldown) return;
    send.mutate(trimmed);
  };

  return (
    <Panel title="Fan zone" icon={MessagesSquare} action={<span className="text-xs text-fg-subtle">AI-moderated</span>} bodyClassName="flex h-[60dvh] min-h-[420px] flex-col p-0 lg:h-[620px]">
      <div
        ref={listRef}
        className="flex-1 overflow-y-auto px-4 py-4"
        onScroll={(event) => {
          const el = event.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
      >
        {history.isLoading ? (
          <LoadingBlock label="Loading chat" lines={6} />
        ) : history.isError ? (
          <ErrorState title="Chat unavailable" error={history.error} onRetry={history.refetch} />
        ) : !messages.length ? (
          <EmptyState icon={MessagesSquare} title="Quiet in the stands" description="Be the first to say something about this match." />
        ) : (
          <ol className="space-y-4" aria-label="Chat messages" aria-live="polite" aria-relevant="additions">
            {messages.map((message) => (
              <ChatMessage key={message.id} message={message} isOwn={message.userId === user?.id} />
            ))}
          </ol>
        )}
      </div>

      <div className="border-t border-ink-700 p-3">
        {!isAuthenticated ? (
          <p className="py-2 text-center text-sm text-fg-muted">
            <Link to="/login" className="font-semibold text-pitch-400 hover:text-pitch-300">Log in</Link> to join the conversation.
          </p>
        ) : (
          <form onSubmit={submit} className="space-y-2">
            {notice && (
              <p
                role="alert"
                className={cx(
                  'flex items-start gap-2 rounded-lg px-3 py-2 text-sm',
                  notice.tone === 'moderation' ? 'bg-wicket/10 text-wicket' : notice.tone === 'rate' ? 'bg-extra/10 text-extra' : 'bg-ink-700 text-fg-muted',
                )}
              >
                {notice.tone === 'moderation' ? <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> : <Timer className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}
                <span>
                  {notice.tone === 'moderation' && <strong className="font-semibold">Message not sent. </strong>}
                  {notice.text}
                  {notice.tone === 'rate' && cooldown > 0 && ` Try again in ${cooldown}s.`}
                </span>
              </p>
            )}
            <div className="flex items-end gap-2">
              <label htmlFor="chat-input" className="sr-only">Message</label>
              <textarea
                id="chat-input"
                rows={1}
                value={text}
                maxLength={MAX_LENGTH}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) submit(event);
                }}
                placeholder="Say something about the match…"
                className="max-h-28 min-h-10 flex-1 resize-none rounded-lg border border-ink-600 bg-ink-800 px-3 py-2 text-sm placeholder:text-fg-subtle focus:border-pitch-400 focus:outline-none"
                aria-describedby="chat-hint"
              />
              <Button type="submit" aria-label="Send message" loading={send.isPending} disabled={!text.trim() || cooldown > 0}>
                {!send.isPending && <Send className="size-4" aria-hidden="true" />}
              </Button>
            </div>
            <p id="chat-hint" className="flex justify-between text-[11px] text-fg-subtle">
              <span>Enter to send · be kind, abuse is blocked</span>
              <span className="tabular">{text.length}/{MAX_LENGTH}</span>
            </p>
          </form>
        )}
      </div>
    </Panel>
  );
}
