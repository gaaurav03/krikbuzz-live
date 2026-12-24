import { Sparkles } from 'lucide-react';
import { BallChip } from '../common/BallChip.jsx';
import { ballPosition, ballTone, describeBall } from '../../utils/cricket.js';
import { cx } from '../../utils/format.js';

const ROW_TONE = {
  wicket: 'border-l-wicket bg-wicket/[0.07]',
  six: 'border-l-six bg-six/[0.06]',
  four: 'border-l-four bg-four/[0.06]',
};

export function BallRow({ ball, commentary }) {
  const tone = ballTone(ball);
  const event = describeBall(ball);
  return (
    <li className={cx('flex gap-3 border-l-2 border-l-transparent px-4 py-3 animate-ball-in', ROW_TONE[tone])}>
      <div className="flex w-11 shrink-0 flex-col items-center gap-1.5">
        <span className="text-xs font-semibold text-fg-muted tabular">{ballPosition(ball)}</span>
        <BallChip ball={ball} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          <span className="text-fg-muted">{ball.bowler} to {ball.striker}, </span>
          <span className={cx('font-semibold', tone === 'wicket' ? 'text-wicket' : tone === 'six' ? 'text-six' : tone === 'four' ? 'text-four' : 'text-fg')}>{event}</span>
        </p>
        {commentary ? (
          <p className="mt-1 flex items-start gap-1.5 text-sm leading-relaxed text-fg-muted">
            <Sparkles className={cx('mt-0.5 size-3.5 shrink-0', commentary.source === 'gemini' ? 'text-pitch-400' : 'text-fg-subtle')} aria-hidden="true" />
            <span>
              <span className="sr-only">{commentary.source === 'gemini' ? 'AI commentary: ' : 'Commentary: '}</span>
              {commentary.text}
            </span>
          </p>
        ) : (
          <p className="mt-1.5 h-3.5 w-2/3 animate-pulse rounded bg-ink-700/70" aria-label="Commentary loading" />
        )}
      </div>
      <span className="shrink-0 self-start text-xs font-semibold text-fg-subtle tabular">
        {ball.scoreAfter.runs}/{ball.scoreAfter.wickets}
      </span>
    </li>
  );
}
