import { BALLS_PER_OVER } from '../match/scoring.js';

/** Small seeded PRNG (mulberry32) so simulations are reproducible in tests. */
export function createRng(seed = Date.now()) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function weightedPick(rng, entries) {
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = rng() * total;
  for (const [value, weight] of entries) {
    roll -= weight;
    if (roll <= 0) return value;
  }
  return entries.at(-1)[0];
}

/** True when the next delivery starts a new over and therefore needs a (new) bowler. */
export function needsNewBowler(state) {
  return state.currentBowler === null || state.overIndex !== Math.floor(state.legalBalls / BALLS_PER_OVER);
}

/**
 * Pick the bowler for the next over from the bowling side's last six players:
 * never the previous over's bowler, nobody beyond their over quota, fewest overs first-ish.
 */
export function chooseBowler(state, bowlingPlayers, rng) {
  if (!needsNewBowler(state)) return state.currentBowler;
  const pool = bowlingPlayers.slice(-6);
  const quota = Math.ceil(state.maxOvers / 5);
  const oversBowled = (name) => Math.floor((state.bowlers[name]?.legalBalls ?? 0) / BALLS_PER_OVER);
  let candidates = pool.filter((name) => name !== state.currentBowler && oversBowled(name) < quota);
  if (!candidates.length) candidates = pool.filter((name) => name !== state.currentBowler);
  const fewest = Math.min(...candidates.map(oversBowled));
  const preferred = candidates.filter((name) => oversBowled(name) <= fewest + 1);
  return preferred[Math.floor(rng() * preferred.length)];
}

/** Generate a realistic random delivery for the current innings state. */
export function generateDelivery(state, { bowler, bowlingTeam }, rng) {
  const overNumber = Math.floor(state.legalBalls / BALLS_PER_OVER);
  const deathOvers = overNumber >= state.maxOvers - 3;
  const keeper = bowlingTeam.players.find((p) => p.role === 'wk')?.name ?? bowlingTeam.players[0].name;
  const fielders = bowlingTeam.players.map((p) => p.name).filter((name) => name !== bowler);
  const randomFielder = () => fielders[Math.floor(rng() * fielders.length)];

  const kind = weightedPick(rng, [
    ['wide', 3.5],
    ['noball', 1.2],
    ['legbye', 2],
    ['bye', 0.6],
    ['wicket', deathOvers ? 6.5 : 4.8],
    ['bat', deathOvers ? 86 : 88],
  ]);

  switch (kind) {
    case 'wide':
      return { bowler, runs: 0, extraType: 'wide', extraRuns: rng() < 0.07 ? 5 : 1, wicket: null };
    case 'noball':
      return { bowler, runs: weightedPick(rng, [[0, 4], [1, 3], [4, 2], [6, 1]]), extraType: 'noball', extraRuns: 1, wicket: null };
    case 'legbye':
    case 'bye':
      return { bowler, runs: 0, extraType: kind, extraRuns: rng() < 0.1 ? 4 : 1, wicket: null };
    case 'wicket': {
      const wicketKind = weightedPick(rng, [['caught', 52], ['bowled', 22], ['lbw', 14], ['run out', 7], ['stumped', 5]]);
      const playerOut = wicketKind === 'run out' && rng() < 0.35 ? state.nonStriker : state.striker;
      const fielder = wicketKind === 'caught' ? (rng() < 0.15 ? keeper : randomFielder()) : wicketKind === 'stumped' ? keeper : wicketKind === 'run out' ? randomFielder() : null;
      return { bowler, runs: 0, extraType: null, extraRuns: 0, wicket: { kind: wicketKind, playerOut, fielder } };
    }
    default: {
      const runs = weightedPick(rng, deathOvers
        ? [[0, 26], [1, 33], [2, 10], [3, 1], [4, 17], [6, 13]]
        : [[0, 36], [1, 34], [2, 9], [3, 1], [4, 13], [6, 7]]);
      return { bowler, runs, extraType: null, extraRuns: 0, wicket: null };
    }
  }
}
