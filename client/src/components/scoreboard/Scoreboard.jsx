import { useLiveMatch } from '../../context/LiveMatchContext.jsx';
import { ConnectionStatus, LiveBadge } from '../common/LiveIndicator.jsx';
import { TeamBadge } from '../common/TeamBadge.jsx';
import { Skeleton } from '../common/States.jsx';
import { RecentOvers } from './RecentOvers.jsx';
import { teamByCode } from '../../utils/cricket.js';
import { cx } from '../../utils/format.js';

const FLASH_COPY = { wicket: 'WICKET', six: 'SIX', four: 'FOUR' };
const FLASH_TONE = { wicket: 'bg-wicket text-white', six: 'bg-six text-ink-950', four: 'bg-four text-ink-950' };

function TeamRow({ team, score, batting, note }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <TeamBadge team={team} />
        <div className="min-w-0">
          <p className={cx('truncate font-semibold', batting ? 'text-fg' : 'text-fg-muted')}>{team.name}</p>
          {batting && <p className="text-xs font-medium text-pitch-400">Batting</p>}
        </div>
      </div>
      {score ? (
        <p className={cx('shrink-0 text-right font-display tabular leading-none', batting ? 'text-4xl font-bold sm:text-5xl' : 'text-2xl font-semibold text-fg-muted')}>
          {score.runs}/{score.wickets}
          <span className="ml-2 align-middle font-sans text-sm font-medium text-fg-muted">({score.overs})</span>
        </p>
      ) : (
        <p className="text-sm text-fg-subtle">{note}</p>
      )}
    </div>
  );
}

function Stat({ label, value, highlight }) {
  return (
    <div className="flex flex-col">
      <dt className="text-[11px] font-semibold tracking-wider text-fg-subtle uppercase">{label}</dt>
      <dd className={cx('font-display text-xl font-semibold tabular', highlight ? 'text-pitch-300' : 'text-fg')}>{value}</dd>
    </div>
  );
}

export function Scoreboard() {
  const { snapshot, latestBall, inningsResults, highlight, connection } = useLiveMatch();

  if (!snapshot) {
    return (
      <div className="panel space-y-4 p-4" role="status" aria-label="Loading scoreboard">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }

  const { teams, format, venue, oversPerInnings } = snapshot;
  const ball = latestBall;
  const battingTeam = teamByCode(teams, ball?.battingTeam) ?? teams[0];
  const otherTeam = teams.find((team) => team.code !== battingTeam.code);
  const score = ball?.scoreAfter;
  const innings = ball?.innings ?? 1;
  const game = ball?.game ?? snapshot.game;
  const firstInnings = inningsResults[`${game}-1`];
  const otherScore = innings === 2 && firstInnings?.battingTeam === otherTeam.code ? firstInnings.score : null;
  const ballsLeft = score ? oversPerInnings * 6 - score.legalBalls : 0;
  const runsNeeded = score?.target ? Math.max(score.target - score.runs, 0) : null;

  return (
    <section aria-label="Live scoreboard" className="panel relative overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-700 px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs text-fg-muted">
          <LiveBadge />
          <span className="font-semibold text-fg">{format}</span>
          <span aria-hidden="true">·</span>
          <span>Game {game}, innings {innings}</span>
          <span className="hidden sm:inline" aria-hidden="true">·</span>
          <span className="hidden sm:inline">{venue}</span>
        </div>
        <ConnectionStatus status={connection} />
      </div>

      <div className="space-y-4 p-4">
        <div key={highlight?.seq ?? 'none'} className={cx('-m-2 space-y-4 rounded-lg p-2', highlight && 'animate-flash')}>
          <TeamRow team={battingTeam} score={score ?? { runs: 0, wickets: 0, overs: '0.0' }} batting />
          <TeamRow team={otherTeam} score={otherScore} note={innings === 1 ? 'Yet to bat' : ''} />
        </div>

        {score && (
          <div aria-live="polite" className="sr-only">
            {battingTeam.name} {score.runs} for {score.wickets} after {score.overs} overs.
          </div>
        )}

        <dl className="grid grid-cols-3 gap-3 border-t border-ink-700 pt-3 sm:grid-cols-4">
          <Stat label="CRR" value={score ? score.runRate.toFixed(2) : '–'} />
          {score?.target ? (
            <>
              <Stat label="RRR" value={score.requiredRunRate?.toFixed(2) ?? '–'} highlight />
              <Stat label="Target" value={score.target} />
            </>
          ) : (
            <>
              <Stat label="Overs" value={`${score?.overs ?? '0.0'}/${oversPerInnings}`} />
              <Stat label="Projected" value={score?.legalBalls ? Math.round(score.runRate * oversPerInnings) : '–'} />
            </>
          )}
          <div className="col-span-3 flex items-end sm:col-span-1 sm:justify-end">
            {runsNeeded !== null ? (
              <p className="text-sm font-semibold text-pitch-300">
                Need {runsNeeded} from {ballsLeft} ball{ballsLeft === 1 ? '' : 's'}
              </p>
            ) : (
              snapshot.lastResult && <p className="text-xs text-fg-subtle">Last game: {snapshot.lastResult}</p>
            )}
          </div>
        </dl>

        <RecentOvers />
      </div>

      {highlight && (
        <span
          key={`flash-${highlight.seq}`}
          className={cx('pointer-events-none absolute top-12 right-4 animate-ball-in rounded-md px-2.5 py-1 font-display text-lg font-bold tracking-wider', FLASH_TONE[highlight.kind])}
          aria-hidden="true"
        >
          {FLASH_COPY[highlight.kind]}
        </span>
      )}
    </section>
  );
}
