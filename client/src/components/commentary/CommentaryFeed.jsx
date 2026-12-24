import { useMemo, useState } from 'react';
import { MessageSquareText } from 'lucide-react';
import { useLiveMatch } from '../../context/LiveMatchContext.jsx';
import { Panel } from '../common/Panel.jsx';
import { EmptyState, LoadingBlock } from '../common/States.jsx';
import { BallRow } from './BallRow.jsx';
import { OverSeparator } from './OverSeparator.jsx';
import { cx } from '../../utils/format.js';

const FILTERS = [
  { id: 'all', label: 'All balls', test: () => true },
  { id: 'boundaries', label: 'Boundaries', test: (b) => b.isBoundary },
  { id: 'wickets', label: 'Wickets', test: (b) => b.isWicket },
];
const PAGE = 60;

/** Group balls newest-first into overs, with innings breaks between groups. */
function groupByOver(balls) {
  const groups = [];
  for (let i = balls.length - 1; i >= 0; i -= 1) {
    const ball = balls[i];
    const key = `${ball.game}-${ball.innings}-${ball.over}`;
    let group = groups.at(-1);
    if (!group || group.key !== key) {
      group = { key, game: ball.game, innings: ball.innings, over: ball.over, battingTeam: ball.battingTeam, balls: [] };
      groups.push(group);
    }
    group.balls.push(ball);
  }
  return groups.map((group) => ({
    ...group,
    runs: group.balls.reduce((sum, b) => sum + b.totalRuns, 0),
    wickets: group.balls.filter((b) => b.isWicket).length,
    complete: group.balls.some((b) => b.endOfOver),
    score: group.balls[0].scoreAfter,
  }));
}

export function CommentaryFeed({ compact = false }) {
  const { balls, commentary, snapshot } = useLiveMatch();
  const [filter, setFilter] = useState('all');
  const [limit, setLimit] = useState(compact ? 12 : PAGE);

  const visible = useMemo(() => {
    const { test } = FILTERS.find((f) => f.id === filter);
    return balls.filter(test).slice(-limit);
  }, [balls, filter, limit]);
  const groups = useMemo(() => groupByOver(visible), [visible]);
  const shortName = (code) => snapshot?.teams.find((t) => t.code === code)?.shortName ?? code;

  const filterBar = !compact && (
    <div className="flex gap-1" role="group" aria-label="Filter commentary">
      {FILTERS.map((f) => (
        <button
          key={f.id}
          type="button"
          onClick={() => setFilter(f.id)}
          aria-pressed={filter === f.id}
          className={cx('rounded-md px-2 py-1 text-xs font-semibold', filter === f.id ? 'bg-ink-600 text-fg' : 'text-fg-muted hover:text-fg')}
        >
          {f.label}
        </button>
      ))}
    </div>
  );

  return (
    <Panel title={compact ? 'Latest balls' : 'Ball-by-ball'} icon={MessageSquareText} action={filterBar} bodyClassName="p-0">
      {!snapshot ? (
        <div className="p-4"><LoadingBlock label="Loading commentary" lines={5} /></div>
      ) : !groups.length ? (
        <EmptyState title={filter === 'all' ? 'Waiting for the first ball' : `No ${filter} yet`} description="Every delivery appears here within a second, with AI commentary." />
      ) : (
        <>
          <ol aria-label="Ball by ball commentary, newest first">
            {groups.map((group, index) => {
              const inningsBreak = index > 0 && groups[index - 1].innings !== group.innings;
              return (
                <li key={group.key}>
                  {inningsBreak && (
                    <p className="bg-pitch-900/60 px-4 py-2 text-center text-xs font-bold tracking-widest text-pitch-300 uppercase">
                      Innings {groups[index - 1].innings} · Game {groups[index - 1].game}
                    </p>
                  )}
                  <ol>
                    {filter === 'all' && <OverSeparator {...group} battingTeam={shortName(group.battingTeam)} />}
                    {group.balls.map((ball) => (
                      <BallRow key={ball.seq} ball={ball} commentary={commentary[ball.seq]} />
                    ))}
                  </ol>
                </li>
              );
            })}
          </ol>
          {!compact && balls.filter(FILTERS.find((f) => f.id === filter).test).length > limit && (
            <div className="border-t border-ink-700 p-3 text-center">
              <button type="button" className="text-sm font-semibold text-pitch-400 hover:text-pitch-300" onClick={() => setLimit((l) => l + PAGE)}>
                Show earlier balls
              </button>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}
