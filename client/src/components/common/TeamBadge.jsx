import { cx } from '../../utils/format.js';

/** Team crest: initials on the team colour. */
export function TeamBadge({ team, size = 'md', className }) {
  if (!team) return null;
  const sizes = { sm: 'size-7 text-[10px]', md: 'size-10 text-xs', lg: 'size-12 text-sm' };
  return (
    <span
      className={cx('inline-flex shrink-0 items-center justify-center rounded-lg font-display font-bold tracking-wide text-white', sizes[size], className)}
      style={{ backgroundColor: team.color }}
      aria-hidden="true"
    >
      {team.shortName}
    </span>
  );
}
