import { History } from 'lucide-react';
import { useLiveMatch } from '../../context/LiveMatchContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useMyPredictions } from '../../hooks/useMatchQueries.js';
import { Panel } from '../common/Panel.jsx';
import { EmptyState, ErrorState, LoadingBlock } from '../common/States.jsx';
import { cx } from '../../utils/format.js';

const STATUS = {
  pending: { label: 'Pending', className: 'bg-ink-700 text-fg-muted' },
  exact: { label: 'Exact', className: 'bg-pitch-400 text-ink-950' },
  close: { label: 'Close', className: 'bg-extra/20 text-extra' },
  miss: { label: 'Miss', className: 'bg-ink-700 text-fg-subtle' },
  void: { label: 'Void', className: 'bg-ink-700 text-fg-subtle line-through' },
};

export function MyPredictions() {
  const { matchId } = useLiveMatch();
  const { isAuthenticated } = useAuth();
  const query = useMyPredictions(matchId);

  if (!isAuthenticated) return null;
  const total = query.data?.reduce((sum, p) => sum + (p.points ?? 0), 0) ?? 0;

  return (
    <Panel title="Your predictions" icon={History} action={<span className="text-sm font-bold text-pitch-300 tabular">{total} pts</span>} bodyClassName="p-0">
      {query.isLoading ? (
        <div className="p-4"><LoadingBlock /></div>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={query.refetch} />
      ) : !query.data.length ? (
        <EmptyState title="No predictions yet" description="Pick a bucket before the next over starts." />
      ) : (
        <ul className="divide-y divide-ink-700">
          {query.data.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <span className="text-fg-muted">
                G{p.game} · Inn {p.innings} · <span className="text-fg">Over {p.over + 1}</span>
              </span>
              <span className="flex items-center gap-2">
                <span className="font-semibold tabular">{p.bucket}</span>
                {p.actualRuns !== null && p.status !== 'pending' && <span className="text-xs text-fg-subtle tabular">({p.actualRuns} runs)</span>}
                <span className={cx('rounded px-1.5 py-0.5 text-[11px] font-bold uppercase', STATUS[p.status].className)}>{STATUS[p.status].label}</span>
                <span className="w-10 text-right font-bold tabular">{p.points ?? '–'}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
