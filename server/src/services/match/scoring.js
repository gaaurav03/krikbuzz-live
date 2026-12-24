/**
 * Pure cricket scoring rules. No I/O — every function returns new data.
 *
 * Delivery input:
 *   { bowler, runs, extraType: null|'wide'|'noball'|'bye'|'legbye', extraRuns, wicket: null|{kind, playerOut, fielder} }
 *
 * Conventions:
 *   - `runs` are runs off the bat.
 *   - `extraRuns` is the total credited to extras, including the 1-run penalty for wides/no-balls.
 *   - Wides and no-balls are not legal deliveries: they never advance the legal-ball count.
 */

export const BALLS_PER_OVER = 6;
export const MAX_WICKETS = 10;
export const BOWLER_WICKET_KINDS = Object.freeze(['bowled', 'caught', 'lbw', 'stumped']);
export const WICKET_KINDS = Object.freeze([...BOWLER_WICKET_KINDS, 'run out']);

const round2 = (value) => Math.round(value * 100) / 100;

export function formatOvers(legalBalls) {
  return `${Math.floor(legalBalls / BALLS_PER_OVER)}.${legalBalls % BALLS_PER_OVER}`;
}

export function runRate(runs, legalBalls) {
  if (!legalBalls) return 0;
  return round2((runs * BALLS_PER_OVER) / legalBalls);
}

export function requiredRunRate(target, runs, legalBalls, maxOvers) {
  if (!target) return null;
  const ballsLeft = maxOvers * BALLS_PER_OVER - legalBalls;
  if (ballsLeft <= 0) return null;
  return round2((Math.max(target - runs, 0) * BALLS_PER_OVER) / ballsLeft);
}

export function isLegalDelivery(extraType) {
  return extraType !== 'wide' && extraType !== 'noball';
}

function runsPhysicallyRun(extraType, runs, extraRuns) {
  if (extraType === 'wide') return extraRuns - 1;
  if (extraType === 'noball') return runs;
  if (extraType === 'bye' || extraType === 'legbye') return extraRuns;
  return runs;
}

function newBatter(name) {
  return { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false, dismissal: null };
}

function newBowler(name) {
  return { name, legalBalls: 0, runs: 0, wickets: 0, wides: 0, noballs: 0 };
}

export function createInningsState({ battingTeam, bowlingTeam, battingOrder, maxOvers, target = null }) {
  if (!Array.isArray(battingOrder) || battingOrder.length < 2) {
    throw new Error('battingOrder needs at least two players');
  }
  const [striker, nonStriker] = battingOrder;
  return {
    battingTeam,
    bowlingTeam,
    battingOrder: [...battingOrder],
    maxOvers,
    target,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: { wide: 0, noball: 0, bye: 0, legbye: 0 },
    fours: 0,
    sixes: 0,
    batters: { [striker]: newBatter(striker), [nonStriker]: newBatter(nonStriker) },
    bowlers: {},
    striker,
    nonStriker,
    nextBatterIndex: 2,
    currentBowler: null,
    overIndex: 0,
    overRuns: 0,
    complete: false,
  };
}

export function validateDelivery(state, delivery) {
  const { extraType = null, runs = 0, extraRuns = 0, wicket = null, bowler } = delivery;
  if (state.complete) throw new Error('Innings is already complete');
  if (!bowler) throw new Error('Delivery needs a bowler');
  if (![null, 'wide', 'noball', 'bye', 'legbye'].includes(extraType)) throw new Error(`Unknown extra type ${extraType}`);
  if (!Number.isInteger(runs) || runs < 0 || runs > 7) throw new Error('Invalid bat runs');
  if (!Number.isInteger(extraRuns) || extraRuns < 0 || extraRuns > 7) throw new Error('Invalid extra runs');
  if (extraType === 'wide' && runs !== 0) throw new Error('No bat runs on a wide');
  if ((extraType === 'wide' || extraType === 'noball') && extraRuns < 1) throw new Error('Wides/no-balls carry a 1-run penalty');
  if ((extraType === 'bye' || extraType === 'legbye') && (runs !== 0 || extraRuns < 1)) throw new Error('Byes need extra runs and no bat runs');
  if (extraType === null && extraRuns !== 0) throw new Error('Extra runs need an extra type');
  if (wicket) {
    if (!WICKET_KINDS.includes(wicket.kind)) throw new Error(`Unknown wicket kind ${wicket.kind}`);
    if (extraType === 'noball' && wicket.kind !== 'run out') throw new Error('Only run outs on a no-ball');
    if (extraType === 'wide' && !['stumped', 'run out'].includes(wicket.kind)) throw new Error('Only stumpings/run outs on a wide');
    if (![state.striker, state.nonStriker].includes(wicket.playerOut)) throw new Error('Dismissed player is not at the crease');
  }
}

/**
 * Apply one delivery. Returns { state, outcome } where `outcome` describes the delivery
 * in a storable form (over index, legal flag, totals, end-of-over flags...).
 */
export function applyDelivery(previous, delivery) {
  validateDelivery(previous, delivery);
  const state = structuredClone(previous);
  const { bowler, runs = 0, extraType = null, extraRuns = 0, wicket = null } = delivery;
  const legal = isLegalDelivery(extraType);
  const legalBallsBefore = state.legalBalls;
  const over = Math.floor(legalBallsBefore / BALLS_PER_OVER);
  const totalRuns = runs + extraRuns;
  const strikerAtDelivery = state.striker;

  if (state.overIndex !== over) {
    state.overIndex = over;
    state.overRuns = 0;
  }
  state.currentBowler = bowler;
  state.bowlers[bowler] ||= newBowler(bowler);
  const bowlerStats = state.bowlers[bowler];
  const batter = state.batters[state.striker];

  // Team totals
  state.runs += totalRuns;
  state.overRuns += totalRuns;
  if (extraType) state.extras[extraType] += extraRuns;

  // Batter: faces every delivery except a wide; scores only bat runs.
  if (extraType !== 'wide') batter.balls += 1;
  batter.runs += runs;
  const isBoundary = runs === 4 || runs === 6;
  if (runs === 4) {
    batter.fours += 1;
    state.fours += 1;
  }
  if (runs === 6) {
    batter.sixes += 1;
    state.sixes += 1;
  }

  // Bowler: conceded runs exclude byes and leg-byes.
  if (extraType !== 'bye' && extraType !== 'legbye') bowlerStats.runs += totalRuns;
  if (extraType === 'wide') bowlerStats.wides += 1;
  if (extraType === 'noball') bowlerStats.noballs += 1;
  if (legal) {
    bowlerStats.legalBalls += 1;
    state.legalBalls += 1;
  }

  // Strike rotates on odd runs physically run (the 1-run wide/no-ball penalty is not run).
  if (!isBoundary && runsPhysicallyRun(extraType, runs, extraRuns) % 2 === 1) {
    [state.striker, state.nonStriker] = [state.nonStriker, state.striker];
  }

  // Wicket
  if (wicket) {
    state.wickets += 1;
    const out = state.batters[wicket.playerOut];
    out.out = true;
    out.dismissal = { kind: wicket.kind, bowler: BOWLER_WICKET_KINDS.includes(wicket.kind) ? bowler : null, fielder: wicket.fielder || null };
    if (BOWLER_WICKET_KINDS.includes(wicket.kind)) bowlerStats.wickets += 1;

    const incoming = state.wickets < MAX_WICKETS ? state.battingOrder[state.nextBatterIndex] : null;
    if (incoming) {
      state.nextBatterIndex += 1;
      state.batters[incoming] = newBatter(incoming);
    }
    // The incoming batter takes the dismissed batter's end.
    if (state.striker === wicket.playerOut) state.striker = incoming;
    else state.nonStriker = incoming;
  }

  const endOfOver = legal && state.legalBalls % BALLS_PER_OVER === 0;
  if (endOfOver) {
    [state.striker, state.nonStriker] = [state.nonStriker, state.striker];
  }

  const allOut = state.wickets >= MAX_WICKETS;
  const oversDone = state.legalBalls >= state.maxOvers * BALLS_PER_OVER;
  const targetReached = state.target !== null && state.runs >= state.target;
  state.complete = allOut || oversDone || targetReached;

  const outcome = {
    over,
    ballInOver: legal ? (legalBallsBefore % BALLS_PER_OVER) + 1 : legalBallsBefore % BALLS_PER_OVER,
    legalBallNumber: state.legalBalls,
    striker: strikerAtDelivery,
    bowler,
    runs,
    extras: { type: extraType, runs: extraRuns },
    totalRuns,
    isLegal: legal,
    isBoundary,
    isWicket: Boolean(wicket),
    wicket: wicket ? { kind: wicket.kind, playerOut: wicket.playerOut, fielder: wicket.fielder || null } : null,
    endOfOver: endOfOver || state.complete,
    overComplete: endOfOver,
    overRuns: state.overRuns,
    endOfInnings: state.complete,
  };

  return { state, outcome };
}

export function scoreSnapshot(state) {
  return {
    runs: state.runs,
    wickets: state.wickets,
    legalBalls: state.legalBalls,
    overs: formatOvers(state.legalBalls),
    runRate: runRate(state.runs, state.legalBalls),
    target: state.target,
    requiredRunRate: requiredRunRate(state.target, state.runs, state.legalBalls, state.maxOvers),
  };
}

export function battersSnapshot(state) {
  return [state.striker, state.nonStriker]
    .filter(Boolean)
    .map((name) => {
      const { runs, balls, fours, sixes } = state.batters[name];
      return { name, runs, balls, fours, sixes, onStrike: name === state.striker };
    });
}

export function bowlerSnapshot(state) {
  const stats = state.currentBowler && state.bowlers[state.currentBowler];
  if (!stats) return null;
  return { name: stats.name, overs: formatOvers(stats.legalBalls), runs: stats.runs, wickets: stats.wickets };
}

/** Rebuild an innings by folding stored deliveries through `applyDelivery`. */
export function replayInnings(initial, deliveries) {
  return deliveries.reduce((state, delivery) => applyDelivery(state, delivery).state, createInningsState(initial));
}

/** Convert a stored ball document back into a delivery input. */
export function deliveryFromBall(ball) {
  return {
    bowler: ball.bowler,
    runs: ball.runs,
    extraType: ball.extras?.type ?? null,
    extraRuns: ball.extras?.runs ?? 0,
    wicket: ball.isWicket ? { kind: ball.wicket.kind, playerOut: ball.wicket.playerOut, fielder: ball.wicket.fielder } : null,
  };
}
