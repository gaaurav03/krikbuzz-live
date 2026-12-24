export function OverSeparator({ over, runs, wickets, score, battingTeam, complete }) {
  return (
    <li className="flex items-center justify-between gap-3 border-y border-ink-700 bg-ink-800 px-4 py-2 text-xs" aria-label={`Over ${over + 1} summary`}>
      <span className="font-bold tracking-wider text-fg uppercase">
        {complete ? `End of over ${over + 1}` : `Over ${over + 1}`}
      </span>
      <span className="flex items-center gap-3 text-fg-muted tabular">
        <span><strong className="text-fg">{runs}</strong> run{runs === 1 ? '' : 's'}</span>
        {wickets > 0 && <span className="text-wicket">{wickets} wkt{wickets === 1 ? '' : 's'}</span>}
        {score && <span>{battingTeam} {score.runs}/{score.wickets}</span>}
      </span>
    </li>
  );
}
