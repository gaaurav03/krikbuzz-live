/** Short label for a delivery chip: •, 1, 4, 6, W, 1wd, nb, 2lb... */
export function ballLabel(ball) {
  if (ball.isWicket) return 'W';
  const type = ball.extras?.type;
  if (type === 'wide') return ball.extras.runs > 1 ? `${ball.extras.runs}wd` : 'wd';
  if (type === 'noball') return ball.runs ? `${ball.runs}nb` : 'nb';
  if (type === 'bye') return `${ball.extras.runs}b`;
  if (type === 'legbye') return `${ball.extras.runs}lb`;
  return ball.runs === 0 ? '•' : String(ball.runs);
}

/** Visual tone for a delivery: wicket, six, four, extra, dot or run. */
export function ballTone(ball) {
  if (ball.isWicket) return 'wicket';
  if (ball.isBoundary && ball.runs === 6) return 'six';
  if (ball.isBoundary && ball.runs === 4) return 'four';
  if (ball.extras?.type) return 'extra';
  return ball.runs === 0 ? 'dot' : 'run';
}

export const TONE_CLASSES = {
  wicket: 'bg-wicket text-white border-wicket',
  six: 'bg-six text-ink-950 border-six',
  four: 'bg-four text-ink-950 border-four',
  extra: 'bg-transparent text-extra border-extra/60',
  dot: 'bg-ink-700 text-fg-muted border-ink-600',
  run: 'bg-ink-600 text-fg border-ink-500',
};

/** "4.3" for over index 4, third legal ball. */
export const ballPosition = (ball) => `${ball.over}.${ball.ballInOver}`;

export function describeBall(ball) {
  if (ball.isWicket) {
    const { kind, playerOut, fielder } = ball.wicket;
    if (kind === 'caught') return `${playerOut} c ${fielder ?? 'fielder'} b ${ball.bowler}`;
    if (kind === 'run out') return `${playerOut} run out${fielder ? ` (${fielder})` : ''}`;
    if (kind === 'stumped') return `${playerOut} st ${fielder ?? 'keeper'} b ${ball.bowler}`;
    return `${playerOut} ${kind === 'lbw' ? 'lbw' : 'b'} ${ball.bowler}`;
  }
  const type = ball.extras?.type;
  if (type === 'wide') return `${ball.extras.runs} wide${ball.extras.runs > 1 ? 's' : ''}`;
  if (type === 'noball') return `No-ball${ball.runs ? `, ${ball.runs} off the bat` : ''}`;
  if (type === 'bye' || type === 'legbye') return `${ball.extras.runs} ${type === 'bye' ? 'bye' : 'leg bye'}${ball.extras.runs > 1 ? 's' : ''}`;
  if (ball.runs === 0) return 'No run';
  if (ball.runs === 4) return 'FOUR';
  if (ball.runs === 6) return 'SIX';
  return `${ball.runs} run${ball.runs > 1 ? 's' : ''}`;
}

export function teamByCode(teams, code) {
  return teams?.find((team) => team.code === code) ?? null;
}

export function strikeRate(runs, balls) {
  return balls ? ((runs / balls) * 100).toFixed(1) : '0.0';
}

export const BUCKETS = [
  { id: '0-5', label: '0 – 5', hint: 'Tight over' },
  { id: '6-10', label: '6 – 10', hint: 'Par over' },
  { id: '11+', label: '11+', hint: 'Big over' },
];
