import { describe, expect, it } from 'vitest';
import {
  applyDelivery,
  battersSnapshot,
  bowlerSnapshot,
  createInningsState,
  formatOvers,
  replayInnings,
  requiredRunRate,
  runRate,
  scoreSnapshot,
} from '../server/src/services/match/scoring.js';

const ORDER = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'];
const fresh = (overrides = {}) => createInningsState({ battingTeam: 'X', bowlingTeam: 'Y', battingOrder: ORDER, maxOvers: 2, ...overrides });
const dot = { bowler: 'P', runs: 0 };
const bat = (runs, bowler = 'P') => ({ bowler, runs });

function play(state, deliveries) {
  return deliveries.reduce(
    (acc, delivery) => {
      const { state: next, outcome } = applyDelivery(acc.state, delivery);
      return { state: next, outcomes: [...acc.outcomes, outcome] };
    },
    { state, outcomes: [] },
  );
}

describe('overs notation and rates', () => {
  it('formats legal balls as overs.balls, not decimals', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(33)).toBe('5.3');
  });

  it('computes run rate per 6 legal balls', () => {
    expect(runRate(0, 0)).toBe(0);
    expect(runRate(45, 33)).toBe(8.18); // 45 runs in 5.3 overs
    expect(runRate(12, 6)).toBe(12);
  });

  it('computes required run rate from balls remaining', () => {
    expect(requiredRunRate(null, 10, 6, 20)).toBeNull();
    expect(requiredRunRate(100, 40, 60, 20)).toBe(6); // 60 needed from 60 balls
    expect(requiredRunRate(50, 60, 60, 20)).toBe(0);
  });
});

describe('applyDelivery', () => {
  it('counts legal balls only and ends the over on the 6th legal delivery', () => {
    const { state, outcomes } = play(fresh(), [dot, { bowler: 'P', runs: 0, extraType: 'wide', extraRuns: 1 }, dot, dot, dot, dot, dot]);
    expect(state.legalBalls).toBe(6);
    expect(scoreSnapshot(state).overs).toBe('1.0');
    expect(state.runs).toBe(1);
    expect(outcomes[1].isLegal).toBe(false);
    expect(outcomes[1].ballInOver).toBe(1); // a wide doesn't advance the ball count
    expect(outcomes.at(-1).overComplete).toBe(true);
    expect(outcomes.at(-1).overRuns).toBe(1);
  });

  it('wides: extra runs to the team and bowler, no ball faced by the batter', () => {
    const { state } = play(fresh(), [{ bowler: 'P', runs: 0, extraType: 'wide', extraRuns: 5 }]);
    expect(state.runs).toBe(5);
    expect(state.extras.wide).toBe(5);
    expect(state.batters.A.balls).toBe(0);
    expect(state.bowlers.P.runs).toBe(5);
    expect(state.legalBalls).toBe(0);
    // 4 runs were run off the wide (even) → strike unchanged
    expect(state.striker).toBe('A');
  });

  it('no-balls: 1-run penalty plus bat runs credited to the batter, ball faced, not legal', () => {
    const { state } = play(fresh(), [{ bowler: 'P', runs: 4, extraType: 'noball', extraRuns: 1 }]);
    expect(state.runs).toBe(5);
    expect(state.batters.A).toMatchObject({ runs: 4, balls: 1, fours: 1 });
    expect(state.bowlers.P).toMatchObject({ runs: 5, legalBalls: 0, noballs: 1 });
    expect(state.legalBalls).toBe(0);
  });

  it('byes and leg-byes: legal, team runs, not charged to bowler or batter', () => {
    const { state } = play(fresh(), [{ bowler: 'P', runs: 0, extraType: 'legbye', extraRuns: 1 }]);
    expect(state.runs).toBe(1);
    expect(state.legalBalls).toBe(1);
    expect(state.batters.A).toMatchObject({ runs: 0, balls: 1 });
    expect(state.bowlers.P.runs).toBe(0);
    expect(state.striker).toBe('B'); // ran one
  });

  it('rotates strike on odd runs and at the end of the over', () => {
    let { state } = play(fresh(), [bat(1)]);
    expect(state.striker).toBe('B');
    ({ state } = play(state, [bat(2), bat(4), dot, dot, bat(3)]));
    // after 3 runs on the 6th ball: swap for the run, then swap for the over
    expect(state.legalBalls).toBe(6);
    expect(state.striker).toBe('B');
    expect(state.nonStriker).toBe('A');
  });

  it('boundaries do not rotate strike and are counted', () => {
    const { state, outcomes } = play(fresh(), [bat(4), bat(6)]);
    expect(state.striker).toBe('A');
    expect(state.batters.A).toMatchObject({ runs: 10, fours: 1, sixes: 1 });
    expect(outcomes.every((o) => o.isBoundary)).toBe(true);
  });

  it('handles wickets: bowler credit, new batter, all out ends the innings', () => {
    let { state } = play(fresh(), [{ bowler: 'P', runs: 0, wicket: { kind: 'bowled', playerOut: 'A' } }]);
    expect(state.wickets).toBe(1);
    expect(state.striker).toBe('C');
    expect(state.bowlers.P.wickets).toBe(1);
    expect(state.batters.A.out).toBe(true);

    ({ state } = play(state, [{ bowler: 'P', runs: 0, wicket: { kind: 'run out', playerOut: 'B', fielder: 'Q' } }]));
    expect(state.wickets).toBe(2);
    expect(state.bowlers.P.wickets).toBe(1); // run outs aren't credited to the bowler
    expect(state.nonStriker).toBe('D');

    const big = fresh({ maxOvers: 5 });
    const wickets = [];
    let current = big;
    for (let i = 0; i < 10; i += 1) {
      const { state: next } = applyDelivery(current, { bowler: i % 2 ? 'P' : 'Q', runs: 0, wicket: { kind: 'caught', playerOut: current.striker, fielder: 'Z' } });
      wickets.push(next.wickets);
      current = next;
    }
    expect(current.wickets).toBe(10);
    expect(current.complete).toBe(true);
    expect(() => applyDelivery(current, dot)).toThrow(/complete/);
  });

  it('rejects impossible deliveries', () => {
    expect(() => applyDelivery(fresh(), { bowler: 'P', runs: 2, extraType: 'wide', extraRuns: 1 })).toThrow();
    expect(() => applyDelivery(fresh(), { bowler: 'P', runs: 0, extraType: 'noball', extraRuns: 1, wicket: { kind: 'bowled', playerOut: 'A' } })).toThrow();
    expect(() => applyDelivery(fresh(), { bowler: 'P', runs: 0, wicket: { kind: 'caught', playerOut: 'Z' } })).toThrow();
  });

  it('ends the innings when the overs run out or the target is reached', () => {
    const overs = play(fresh({ maxOvers: 1 }), Array(6).fill(dot));
    expect(overs.state.complete).toBe(true);
    expect(overs.outcomes.at(-1).endOfInnings).toBe(true);

    const chase = play(fresh({ target: 5 }), [bat(4), bat(1)]);
    expect(chase.state.complete).toBe(true);
    expect(scoreSnapshot(chase.state).target).toBe(5);
  });

  it('does not mutate the previous state (pure)', () => {
    const before = fresh();
    const snapshot = JSON.stringify(before);
    applyDelivery(before, bat(4));
    expect(JSON.stringify(before)).toBe(snapshot);
  });

  it('snapshots batters and bowler figures', () => {
    const { state } = play(fresh(), [bat(1), bat(4)]);
    expect(battersSnapshot(state)).toEqual([
      { name: 'B', runs: 4, balls: 1, fours: 1, sixes: 0, onStrike: true },
      { name: 'A', runs: 1, balls: 1, fours: 0, sixes: 0, onStrike: false },
    ]);
    expect(bowlerSnapshot(state)).toEqual({ name: 'P', overs: '0.2', runs: 5, wickets: 0 });
  });

  it('replayInnings reproduces the same state as live application', () => {
    const deliveries = [bat(1), { bowler: 'P', runs: 0, extraType: 'wide', extraRuns: 1 }, bat(4), dot, bat(2), bat(6), bat(1, 'Q')];
    const live = play(fresh(), deliveries).state;
    const replayed = replayInnings({ battingTeam: 'X', bowlingTeam: 'Y', battingOrder: ORDER, maxOvers: 2 }, deliveries);
    expect(replayed).toEqual(live);
  });
});
