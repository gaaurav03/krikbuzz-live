import { Sparkles } from 'lucide-react';
import { useLiveMatch } from '../../context/LiveMatchContext.jsx';
import { Panel } from '../common/Panel.jsx';

export function InningsSummaryCard() {
  const { summary } = useLiveMatch();
  if (!summary) return null;
  return (
    <Panel
      title={`Innings ${summary.innings} summary`}
      icon={Sparkles}
      action={<span className="text-xs text-fg-subtle">Game {summary.game} · {summary.source === 'gemini' ? 'AI, from match data' : 'from match data'}</span>}
    >
      <p className="font-display text-xl font-semibold">{summary.headline}</p>
      <ol className="mt-3 space-y-2">
        {summary.highlights.map((highlight, index) => (
          <li key={index} className="flex gap-3 text-sm text-fg-muted">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-pitch-900 text-[11px] font-bold text-pitch-300">{index + 1}</span>
            {highlight}
          </li>
        ))}
      </ol>
    </Panel>
  );
}
