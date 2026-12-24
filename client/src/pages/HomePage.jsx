import { Link } from 'react-router-dom';
import { ArrowRight, Bot, MessagesSquare, Radio, Sparkles, Target } from 'lucide-react';
import { useMatches } from '../hooks/useMatchQueries.js';
import { LiveBadge } from '../components/common/LiveIndicator.jsx';
import { TeamBadge } from '../components/common/TeamBadge.jsx';
import { EmptyState, ErrorState, Skeleton } from '../components/common/States.jsx';

const FEATURES = [
  { icon: Radio, title: 'Every ball, under a second', text: 'Live WebSocket feed that catches you up after a network drop.' },
  { icon: Sparkles, title: 'AI commentary', text: 'One line for every delivery, written only from the ball data.' },
  { icon: Target, title: 'Predict the over', text: 'Pick the runs bucket before each over and climb the leaderboard.' },
  { icon: MessagesSquare, title: 'Fan zone', text: 'Realtime chat, AI-moderated, with fair rate limits.' },
  { icon: Bot, title: 'Ask the match', text: 'Questions answered from stored stats — never invented.' },
];

function MatchCard({ match }) {
  const batting = match.teams.find((team) => team.code === match.battingTeam) ?? match.teams[0];
  const other = match.teams.find((team) => team.code !== batting.code);
  return (
    <Link to={`/match/${match.id}`} className="panel group block p-4 transition-colors hover:border-ink-500">
      <div className="flex items-center justify-between text-xs text-fg-muted">
        <span className="flex items-center gap-2"><LiveBadge /> {match.format} · Game {match.game}</span>
        <span className="hidden sm:inline">{match.venue}</span>
      </div>
      <div className="mt-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-3 font-semibold"><TeamBadge team={batting} size="sm" /> {batting.name}</span>
          <span className="font-display text-3xl font-bold tabular">
            {match.score ? `${match.score.runs}/${match.score.wickets}` : '0/0'}
            <span className="ml-2 font-sans text-sm font-medium text-fg-muted">({match.score?.overs ?? '0.0'})</span>
          </span>
        </div>
        <div className="flex items-center justify-between text-fg-muted">
          <span className="flex items-center gap-3"><TeamBadge team={other} size="sm" /> {other.name}</span>
          <span className="text-sm">{match.innings === 1 ? 'Yet to bat' : 'Bowling'}</span>
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between border-t border-ink-700 pt-3 text-sm">
        <span className="text-fg-muted">{match.score?.target ? `Target ${match.score.target}` : `CRR ${match.score?.runRate?.toFixed(2) ?? '0.00'}`}</span>
        <span className="flex items-center gap-1 font-semibold text-pitch-400 group-hover:text-pitch-300">
          Open match centre <ArrowRight className="size-4" aria-hidden="true" />
        </span>
      </div>
    </Link>
  );
}

export function HomePage() {
  const matches = useMatches();
  return (
    <div className="space-y-8">
      <section className="pt-2 sm:pt-6">
        <p className="text-xs font-bold tracking-[0.2em] text-pitch-400 uppercase">Live now</p>
        <h1 className="mt-2 max-w-2xl font-display text-4xl leading-[1.05] font-bold sm:text-5xl">
          The match centre you keep open for every ball.
        </h1>
        <p className="mt-3 max-w-xl text-fg-muted">Ball-by-ball scores, AI commentary, next-over predictions and a fan zone — all live.</p>
      </section>

      <section aria-labelledby="matches-heading" className="space-y-3">
        <h2 id="matches-heading" className="panel-title">Matches</h2>
        {matches.isLoading ? (
          <div className="panel space-y-4 p-4" role="status" aria-label="Loading matches">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : matches.isError ? (
          <div className="panel"><ErrorState title="Couldn't load matches" error={matches.error} onRetry={matches.refetch} /></div>
        ) : !matches.data.matches.length ? (
          <div className="panel"><EmptyState title="No matches right now" description="Check back soon." /></div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {matches.data.matches.map((match) => <MatchCard key={match.id} match={match} />)}
          </div>
        )}
      </section>

      <section aria-labelledby="features-heading">
        <h2 id="features-heading" className="sr-only">Features</h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <li key={title} className="rounded-xl border border-ink-700 p-4">
              <Icon className="size-5 text-pitch-400" aria-hidden="true" />
              <p className="mt-3 text-sm font-semibold">{title}</p>
              <p className="mt-1 text-sm text-fg-muted">{text}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
