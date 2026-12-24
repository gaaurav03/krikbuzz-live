import { useMemo } from 'react';
import { useLiveMatch } from '../../context/LiveMatchContext.jsx';
import { BallChip } from '../common/BallChip.jsx';

/** The current over plus the two before it, built from the live ball stream. */
export function RecentOvers({ count = 3 }) {
  const { balls, latestBall } = useLiveMatch();

  const overs = useMemo(() => {
    if (!latestBall) return [];
    const current = balls.filter((b) => b.game === latestBall.game && b.innings === latestBall.innings);
    const grouped = new Map();
    for (const ball of current) {
      if (!grouped.has(ball.over)) grouped.set(ball.over, []);
      grouped.get(ball.over).push(ball);
    }
    return [...grouped.entries()].slice(-count).map(([over, list]) => ({ over, balls: list, runs: list.reduce((sum, b) => sum + b.totalRuns, 0) }));
  }, [balls, latestBall, count]);

  if (!overs.length) return <p className="text-sm text-fg-subtle">First ball coming up…</p>;

  return (
    <div className="border-t border-ink-700 pt-3">
      <h3 className="mb-2 text-[11px] font-semibold tracking-wider text-fg-subtle uppercase">Recent overs</h3>
      <ol className="scrollbar-none flex gap-4 overflow-x-auto pb-1">
        {overs.map(({ over, balls: overBalls, runs }) => (
          <li key={over} className="flex shrink-0 items-center gap-1.5" aria-label={`Over ${over + 1}: ${runs} runs`}>
            <span className="mr-1 text-xs font-semibold text-fg-muted">Ov {over + 1}</span>
            {overBalls.map((ball) => (
              <BallChip key={ball.seq} ball={ball} size="sm" className="animate-ball-in" />
            ))}
            <span className="ml-1 text-xs font-bold text-fg tabular">= {runs}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
