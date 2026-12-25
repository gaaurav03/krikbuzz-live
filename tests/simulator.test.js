import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Ball } from '../server/src/models/Ball.js';
import { MatchSimulator } from '../server/src/services/simulator/matchSimulator.js';
import { createRng } from '../server/src/services/simulator/deliveryGenerator.js';
import { deliveryFromBall, formatOvers, replayInnings } from '../server/src/services/match/scoring.js';
import { demoTeams } from '../server/src/config/demoMatch.js';
import { clearTestDb, connectTestDb, createDemoMatch, disconnectTestDb } from './helpers/testDb.js';

const newSimulator = (seed = 42, hooks = {}) =>
  new MatchSimulator({ matchId: 'demo', intervalMs: 1000, rng: createRng(seed), useLease: false, hooks });

async function bowl(simulator, count) {
  const balls = [];
  for (let i = 0; i < count; i += 1) balls.push(await simulator.enqueueBowl());
  return balls;
}

describe('ball simulator', () => {
  beforeAll(connectTestDb);
  afterAll(disconnectTestDb);
  beforeEach(async () => {
    await clearTestDb();
    await createDemoMatch(2); // 2-over innings so games finish quickly
  });

  it('persists every delivery with a contiguous increasing seq', async () => {
    await bowl(newSimulator(), 60);
    const balls = await Ball.find({ matchId: 'demo' }).sort({ seq: 1 }).lean();
    expect(balls).toHaveLength(60);
    balls.forEach((ball, index) => expect(ball.seq).toBe(index + 1));
  });

  it('stores a score snapshot on every ball that matches a fresh replay of the innings', async () => {
    await bowl(newSimulator(7), 80);
    const balls = await Ball.find({ matchId: 'demo' }).sort({ seq: 1 }).lean();

    const groups = new Map();
    for (const ball of balls) {
      const key = `${ball.game}-${ball.innings}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(ball);
    }

    for (const inningsBalls of groups.values()) {
      const { game, innings, battingTeam } = inningsBalls[0];
      const team = demoTeams.find((t) => t.code === battingTeam);
      const target = innings === 2 ? balls.filter((b) => b.game === game && b.innings === 1).at(-1).scoreAfter.runs + 1 : null;
      inningsBalls.forEach((ball, index) => {
        const state = replayInnings(
          { battingTeam, bowlingTeam: ball.bowlingTeam, battingOrder: team.players.map((p) => p.name), maxOvers: 2, target },
          inningsBalls.slice(0, index + 1).map(deliveryFromBall),
        );
        expect(ball.scoreAfter.runs).toBe(state.runs);
        expect(ball.scoreAfter.wickets).toBe(state.wickets);
        expect(ball.scoreAfter.overs).toBe(formatOvers(state.legalBalls));
        expect(ball.legalBallNumber).toBe(state.legalBalls);
      });
      const legal = inningsBalls.filter((b) => b.isLegal).length;
      expect(legal).toBeLessThanOrEqual(12);
    }
  });

  it('loops forever: innings 2 chases a target, then a new game starts', async () => {
    await bowl(newSimulator(3), 70);
    const balls = await Ball.find({ matchId: 'demo' }).sort({ seq: 1 }).lean();
    const firstInningsEnd = balls.find((b) => b.game === 1 && b.innings === 1 && b.endOfInnings);
    const secondInnings = balls.find((b) => b.game === 1 && b.innings === 2);
    expect(firstInningsEnd).toBeTruthy();
    expect(secondInnings.scoreAfter.target).toBe(firstInningsEnd.scoreAfter.runs + 1);
    expect(secondInnings.battingTeam).not.toBe(firstInningsEnd.battingTeam);
    expect(balls.some((b) => b.game === 2)).toBe(true);
  });

  it('fires over-complete and innings-end hooks', async () => {
    const overs = [];
    const inningsEnds = [];
    await bowl(newSimulator(5, { onOverComplete: (o) => overs.push(o), onInningsEnd: (i) => inningsEnds.push(i) }), 30);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(overs.length).toBeGreaterThanOrEqual(2);
    expect(overs[0]).toMatchObject({ game: 1, innings: 1, over: 0 });
    const firstOver = await Ball.find({ matchId: 'demo', game: 1, innings: 1, over: 0 }).lean();
    expect(overs[0].runs).toBe(firstOver.reduce((sum, b) => sum + b.totalRuns, 0));
    expect(inningsEnds.length).toBeGreaterThanOrEqual(1);
  });

  it('resumes from the database after a restart without duplicating or skipping seq', async () => {
    const first = newSimulator(11);
    await bowl(first, 17);
    const before = first.status();

    const restarted = newSimulator(99);
    await restarted.load();
    expect(restarted.status()).toMatchObject({ seq: 17, game: before.game, innings: before.innings });
    expect(restarted.inningsState).toEqual(first.inningsState);

    await bowl(restarted, 5);
    const seqs = (await Ball.find({ matchId: 'demo' }).sort({ seq: 1 }).lean()).map((b) => b.seq);
    expect(seqs).toEqual(Array.from({ length: 22 }, (_, i) => i + 1));
  });

  it('never writes a duplicate seq when two writers collide; the loser resyncs', async () => {
    const a = newSimulator(1);
    const b = newSimulator(2);
    await a.load();
    await b.load();
    await bowl(a, 3); // b's in-memory seq is now stale
    const result = await b.enqueueBowl();
    expect(result).toBeNull(); // duplicate key → reload, no write
    expect(b.status().seq).toBe(3);
    await b.enqueueBowl();
    const seqs = (await Ball.find({ matchId: 'demo' }).sort({ seq: 1 }).lean()).map((ball) => ball.seq);
    expect(seqs).toEqual([1, 2, 3, 4]);
  });
});

describe('simulator pause', () => {
  it('resumes on its own after the maximum pause, so the demo match stays live', async () => {
    const simulator = new MatchSimulator({ matchId: 'demo', intervalMs: 1000, useLease: false, maxPauseMs: 50 });
    simulator.pause();
    expect(simulator.status().paused).toBe(true);
    expect(simulator.status().pausedUntil).toBeInstanceOf(Date);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(simulator.status().paused).toBe(false);
    expect(simulator.status().pausedUntil).toBeNull();
  });

  it('an explicit resume cancels the pending auto-resume', () => {
    const simulator = new MatchSimulator({ matchId: 'demo', intervalMs: 1000, useLease: false, maxPauseMs: 50 });
    simulator.pause();
    simulator.resume();
    expect(simulator.status().paused).toBe(false);
  });
});
