import { Ball } from '../../models/Ball.js';
import { BOWLER_WICKET_KINDS, formatOvers, runRate } from './scoring.js';

/**
 * Factual match statistics computed with MongoDB queries and aggregation pipelines.
 * Used by Ask the Match and innings summaries — the single source of truth for numbers the AI may say.
 */

const scopeFilter = (matchId, { game, innings }) => ({ matchId, game, ...(innings ? { innings } : {}) });

export async function getLatestBall(matchId) {
  return Ball.findOne({ matchId }).sort({ seq: -1 }).lean();
}

const BATTING_SORTS = {
  runs: { runs: -1, balls: 1 },
  sixes: { sixes: -1, runs: -1 },
  fours: { fours: -1, runs: -1 },
  strikeRate: { strikeRate: -1, runs: -1 },
};

export async function getBattingStats(matchId, scope, { limit = 5, sortBy = 'runs', minBalls = 0 } = {}) {
  const sort = BATTING_SORTS[sortBy] ?? BATTING_SORTS.runs;
  const rows = await Ball.aggregate([
    { $match: scopeFilter(matchId, scope) },
    {
      $group: {
        _id: '$striker',
        team: { $first: '$battingTeam' },
        innings: { $first: '$innings' },
        runs: { $sum: '$runs' },
        balls: { $sum: { $cond: [{ $eq: ['$extras.type', 'wide'] }, 0, 1] } },
        fours: { $sum: { $cond: [{ $and: ['$isBoundary', { $eq: ['$runs', 4] }] }, 1, 0] } },
        sixes: { $sum: { $cond: [{ $and: ['$isBoundary', { $eq: ['$runs', 6] }] }, 1, 0] } },
      },
    },
    { $match: { balls: { $gte: minBalls } } },
    {
      $addFields: {
        strikeRate: { $cond: [{ $gt: ['$balls', 0] }, { $round: [{ $multiply: [{ $divide: ['$runs', '$balls'] }, 100] }, 2] }, 0] },
      },
    },
    { $sort: sort },
    { $limit: limit },
  ]);
  return rows.map(({ _id, ...row }) => ({ name: _id, ...row }));
}

export async function getBowlingStats(matchId, scope, { limit = 5 } = {}) {
  const rows = await Ball.aggregate([
    { $match: scopeFilter(matchId, scope) },
    {
      $group: {
        _id: '$bowler',
        team: { $first: '$bowlingTeam' },
        wickets: { $sum: { $cond: [{ $and: ['$isWicket', { $in: ['$wicket.kind', BOWLER_WICKET_KINDS] }] }, 1, 0] } },
        runsConceded: { $sum: { $cond: [{ $in: ['$extras.type', ['bye', 'legbye']] }, 0, '$totalRuns'] } },
        legalBalls: { $sum: { $cond: ['$isLegal', 1, 0] } },
      },
    },
    { $sort: { wickets: -1, runsConceded: 1 } },
    { $limit: limit },
  ]);
  return rows.map(({ _id, legalBalls, ...row }) => ({
    name: _id,
    ...row,
    overs: formatOvers(legalBalls),
    economy: runRate(row.runsConceded, legalBalls),
  }));
}

export async function getBoundaryCounts(matchId, scope) {
  const [row] = await Ball.aggregate([
    { $match: { ...scopeFilter(matchId, scope), isBoundary: true } },
    {
      $group: {
        _id: null,
        fours: { $sum: { $cond: [{ $eq: ['$runs', 4] }, 1, 0] } },
        sixes: { $sum: { $cond: [{ $eq: ['$runs', 6] }, 1, 0] } },
      },
    },
  ]);
  const fours = row?.fours ?? 0;
  const sixes = row?.sixes ?? 0;
  return { fours, sixes, total: fours + sixes };
}

export async function getExtrasBreakdown(matchId, scope) {
  const rows = await Ball.aggregate([
    { $match: { ...scopeFilter(matchId, scope), 'extras.type': { $ne: null } } },
    { $group: { _id: '$extras.type', runs: { $sum: '$extras.runs' } } },
  ]);
  const breakdown = { wide: 0, noball: 0, bye: 0, legbye: 0 };
  rows.forEach((row) => {
    breakdown[row._id] = row.runs;
  });
  return { ...breakdown, total: Object.values(breakdown).reduce((sum, value) => sum + value, 0) };
}

export function ballLabel(ball) {
  if (ball.isWicket) return 'W';
  const type = ball.extras?.type;
  if (type === 'wide') return `${ball.extras.runs}wd`;
  if (type === 'noball') return ball.runs ? `${ball.runs}+nb` : 'nb';
  if (type === 'bye') return `${ball.extras.runs}b`;
  if (type === 'legbye') return `${ball.extras.runs}lb`;
  return ball.runs === 0 ? '•' : String(ball.runs);
}

export async function getOverSummary(matchId, { game, innings, over }) {
  const balls = await Ball.find({ matchId, game, innings, over }).sort({ seq: 1 }).lean();
  if (!balls.length) return null;
  return {
    game,
    innings,
    over,
    overNumber: over + 1,
    bowler: balls[0].bowler,
    battingTeam: balls[0].battingTeam,
    runs: balls.reduce((sum, ball) => sum + ball.totalRuns, 0),
    wickets: balls.filter((ball) => ball.isWicket).length,
    deliveries: balls.map(ballLabel),
    complete: balls.some((ball) => ball.endOfOver),
    scoreAtEnd: balls.at(-1).scoreAfter,
  };
}

/** The most recent over in which 6 legal balls were bowled (or the innings ended). */
export async function getLastCompletedOver(matchId) {
  const lastOverBall = await Ball.findOne({ matchId, endOfOver: true }).sort({ seq: -1 }).lean();
  if (!lastOverBall) return null;
  return getOverSummary(matchId, lastOverBall);
}

export async function getRecentOvers(matchId, { game, innings, currentOver }, count = 3) {
  const balls = await Ball.find({ matchId, game, innings, over: { $gte: Math.max(0, currentOver - count + 1) } })
    .sort({ seq: 1 })
    .lean();
  const overs = new Map();
  for (const ball of balls) {
    if (!overs.has(ball.over)) overs.set(ball.over, { over: ball.over, overNumber: ball.over + 1, bowler: ball.bowler, runs: 0, deliveries: [] });
    const entry = overs.get(ball.over);
    entry.runs += ball.totalRuns;
    entry.deliveries.push({ seq: ball.seq, label: ballLabel(ball), isWicket: ball.isWicket, isBoundary: ball.isBoundary, extra: ball.extras?.type ?? null });
  }
  return [...overs.values()];
}

export async function getInningsScores(matchId, game) {
  const rows = await Ball.aggregate([
    { $match: { matchId, game } },
    { $sort: { seq: 1 } },
    { $group: { _id: '$innings', battingTeam: { $last: '$battingTeam' }, score: { $last: '$scoreAfter' }, complete: { $last: '$endOfInnings' } } },
    { $sort: { _id: 1 } },
  ]);
  return rows.map(({ _id, ...row }) => ({ innings: _id, ...row }));
}

export async function getPlayerStats(matchId, game, name) {
  const [batting] = await Ball.aggregate([
    { $match: { matchId, game, striker: name } },
    {
      $group: {
        _id: null,
        runs: { $sum: '$runs' },
        balls: { $sum: { $cond: [{ $eq: ['$extras.type', 'wide'] }, 0, 1] } },
        fours: { $sum: { $cond: [{ $and: ['$isBoundary', { $eq: ['$runs', 4] }] }, 1, 0] } },
        sixes: { $sum: { $cond: [{ $and: ['$isBoundary', { $eq: ['$runs', 6] }] }, 1, 0] } },
      },
    },
  ]);
  const [bowling] = await getBowlingStats(matchId, { game }, { limit: 100 }).then((rows) => rows.filter((row) => row.name === name));
  const dismissal = await Ball.findOne({ matchId, game, 'wicket.playerOut': name }).lean();
  return {
    name,
    batting: batting ? { runs: batting.runs, balls: batting.balls, fours: batting.fours, sixes: batting.sixes, out: Boolean(dismissal) } : null,
    dismissal: dismissal ? { kind: dismissal.wicket.kind, bowler: dismissal.bowler, fielder: dismissal.wicket.fielder } : null,
    bowling: bowling || null,
  };
}

export async function getBiggestOver(matchId, scope) {
  const [row] = await Ball.aggregate([
    { $match: scopeFilter(matchId, scope) },
    { $group: { _id: '$over', runs: { $sum: '$totalRuns' }, bowler: { $first: '$bowler' } } },
    { $sort: { runs: -1, _id: 1 } },
    { $limit: 1 },
  ]);
  return row ? { overNumber: row._id + 1, runs: row.runs, bowler: row.bowler } : null;
}
