import { useEffect, useRef } from 'react';
import { cx } from '../../utils/format.js';

/**
 * Accessible tab list (WAI-ARIA tabs pattern): arrow keys move between tabs, Home/End jump.
 * `tabs` = [{ id, label, icon }]
 */
export function MatchTabs({ tabs, active, onChange, idPrefix = 'match' }) {
  const refs = useRef({});

  // Keep the active tab visible in the horizontally scrolling strip (mobile).
  useEffect(() => {
    refs.current[active]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);
  const onKeyDown = (event) => {
    const index = tabs.findIndex((tab) => tab.id === active);
    let next = null;
    if (event.key === 'ArrowRight') next = tabs[(index + 1) % tabs.length];
    if (event.key === 'ArrowLeft') next = tabs[(index - 1 + tabs.length) % tabs.length];
    if (event.key === 'Home') next = tabs[0];
    if (event.key === 'End') next = tabs.at(-1);
    if (next) {
      event.preventDefault();
      onChange(next.id);
      refs.current[next.id]?.focus();
    }
  };

  return (
    <div className="sticky top-14 z-20 -mx-3 border-b border-ink-700 bg-ink-900/95 px-3 backdrop-blur sm:mx-0 sm:rounded-t-xl sm:px-0">
      <div role="tablist" aria-label="Match sections" className="scrollbar-none flex gap-1 overflow-x-auto" onKeyDown={onKeyDown}>
        {tabs.map(({ id, label, icon: Icon, badge }) => {
          const selected = id === active;
          return (
            <button
              key={id}
              ref={(node) => { refs.current[id] = node; }}
              role="tab"
              id={`${idPrefix}-tab-${id}`}
              aria-selected={selected}
              aria-controls={`${idPrefix}-panel-${id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(id)}
              className={cx(
                'relative flex shrink-0 items-center gap-1.5 px-3 py-3 text-sm font-semibold whitespace-nowrap transition-colors',
                selected ? 'text-fg' : 'text-fg-muted hover:text-fg',
              )}
            >
              {Icon && <Icon className="size-4" aria-hidden="true" />}
              {label}
              {badge ? <span className="rounded-full bg-pitch-400 px-1.5 text-[10px] font-bold text-ink-950">{badge}</span> : null}
              <span className={cx('absolute inset-x-2 bottom-0 h-0.5 rounded-full transition-colors', selected ? 'bg-pitch-400' : 'bg-transparent')} aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
