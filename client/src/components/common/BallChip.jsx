import { ballLabel, ballTone, describeBall, TONE_CLASSES } from '../../utils/cricket.js';
import { cx } from '../../utils/format.js';

export function BallChip({ ball, size = 'md', className }) {
  const sizes = { sm: 'h-6 min-w-6 text-[11px]', md: 'h-8 min-w-8 text-xs', lg: 'h-10 min-w-10 text-sm' };
  return (
    <span
      role="img"
      aria-label={describeBall(ball)}
      title={describeBall(ball)}
      className={cx('inline-flex items-center justify-center rounded-full border px-1.5 font-bold tabular', sizes[size], TONE_CLASSES[ballTone(ball)], className)}
    >
      {ballLabel(ball)}
    </span>
  );
}
