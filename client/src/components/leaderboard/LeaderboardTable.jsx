import { Trophy } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLiveMatch } from '../../context/LiveMatchContext.jsx';
import { useLeaderboard } from '../../hooks/useMatchQueries.js';
import { Panel } from '../common/Panel.jsx';
import { EmptyState, ErrorState, LoadingBlock } from '../common/States.jsx';
import { cx } from '../../utils/format.js';

const MEDAL = ['text-[#f5c451]', 'text-[#c8d1dc]', 'text-[#d99a6c]'];

export function LeaderboardTable({ limit, title = 'Leaderboard' }) {
  const { matchId } = useLiveMatch();
  const { user } = useAuth();
  const query = useLeaderboard(matchId);
  const rows = limit ? query.data?.slice(0, limit) : query.data;

  return (
    <Panel title={title} icon={Trophy} action={<span className="text-xs text-fg-subtle">Updates after every over</span>} bodyClassName="p-0">
      {query.isLoading ? (
        <div className="p-4"><LoadingBlock label="Loading leaderboard" /></div>
      ) : query.isError ? (
        <ErrorState title="Couldn't load the leaderboard" error={query.error} onRetry={query.refetch} />
      ) : !rows.length ? (
        <EmptyState icon={Trophy} title="No scores yet" description="Predict the next over — points land here as soon as it ends." />
      ) : (
        <table className="w-full text-sm">
          <caption className="sr-only">Prediction leaderboard</caption>
          <thead className="border-b border-ink-700 text-[11px] tracking-wider text-fg-subtle uppercase">
            <tr>
              <th scope="col" className="w-12 py-2 pl-4 text-left font-semibold">#</th>
              <th scope="col" className="py-2 text-left font-semibold">Fan</th>
              <th scope="col" className="py-2 text-right font-semibold">Exact</th>
              {!limit && <th scope="col" className="hidden py-2 text-right font-semibold sm:table-cell">Picks</th>}
              <th scope="col" className="py-2 pr-4 text-right font-semibold">Pts</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const isMe = row.userId === user?.id;
              return (
                <tr key={row.userId} className={cx('border-b border-ink-700/60 last:border-0', isMe && 'bg-pitch-900/50')}>
                  <td className={cx('py-2.5 pl-4 font-display text-lg font-bold tabular', MEDAL[row.rank - 1] ?? 'text-fg-subtle')}>{row.rank}</td>
                  <th scope="row" className="py-2.5 text-left font-medium">
                    {row.name}
                    {isMe && <span className="ml-2 text-xs font-semibold text-pitch-300">You</span>}
                  </th>
                  <td className="py-2.5 text-right text-fg-muted tabular">{row.correct}</td>
                  {!limit && <td className="hidden py-2.5 text-right text-fg-muted tabular sm:table-cell">{row.predictions}</td>}
                  <td className="py-2.5 pr-4 text-right font-bold tabular">{row.points}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
