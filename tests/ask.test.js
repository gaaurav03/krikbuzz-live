import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/src/app.js';
import { Ball } from '../server/src/models/Ball.js';
import { MatchSimulator } from '../server/src/services/simulator/matchSimulator.js';
import { createRng } from '../server/src/services/simulator/deliveryGenerator.js';
import { askLimiter } from '../server/src/routes/matchRoutes.js';
import { CANNOT_ANSWER } from '../server/src/services/ai/askService.js';
import { connectTestDb, createDemoMatch, disconnectTestDb } from './helpers/testDb.js';

const app = createApp();
const ask = (question) => request(app).post('/api/matches/demo/ask').send({ question });

describe('Ask the Match (M6b) — grounded answers without AI', () => {
  let balls;

  beforeAll(async () => {
    await connectTestDb();
    await createDemoMatch(5);
    const simulator = new MatchSimulator({ matchId: 'demo', intervalMs: 1000, rng: createRng(1234), useLease: false });
    for (let i = 0; i < 45; i += 1) await simulator.enqueueBowl();
    balls = await Ball.find({ matchId: 'demo', game: 1 }).sort({ seq: 1 }).lean();
  });
  afterAll(disconnectTestDb);

  it('answers "who is the top scorer?" with the exact numbers from stored balls', async () => {
    const runsBy = new Map();
    for (const ball of balls) runsBy.set(ball.striker, (runsBy.get(ball.striker) ?? 0) + ball.runs);
    const runs = Math.max(...runsBy.values());
    const leaders = [...runsBy.entries()].filter(([, total]) => total === runs).map(([name]) => name);

    const res = await ask('Who is the top scorer?');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ intent: 'top_scorer', grounded: true, source: 'rules' });
    expect(leaders).toContain(res.body.facts.topScorer.name);
    expect(res.body.answer).toContain(res.body.facts.topScorer.name);
    expect(res.body.answer).toContain(`${runs} runs`);
  });

  it('answers run rate from the latest ball snapshot', async () => {
    const res = await ask('What is the current run rate?');
    expect(res.body.intent).toBe('run_rate');
    expect(res.body.answer).toContain(String(balls.at(-1).scoreAfter.runRate));
  });

  it('counts boundaries with an aggregation', async () => {
    const fours = balls.filter((b) => b.isBoundary && b.runs === 4).length;
    const sixes = balls.filter((b) => b.isBoundary && b.runs === 6).length;
    const res = await ask('How many boundaries have been scored?');
    expect(res.body.intent).toBe('boundaries');
    expect(res.body.facts).toMatchObject({ fours, sixes, total: fours + sixes });
  });

  it('describes the previous over', async () => {
    const res = await ask('What happened in the previous over?');
    expect(res.body.intent).toBe('last_over');
    expect(res.body.answer).toMatch(/^Over \d+/);
  });

  it('answers the most wickets question', async () => {
    const res = await ask('Who has taken the most wickets?');
    expect(res.body.intent).toBe('top_wicket_taker');
    expect(res.body.grounded).toBe(true);
  });

  it('answers questions about a player in this match', async () => {
    const res = await ask(`How many runs has ${balls[0].striker} scored?`);
    expect(res.body.intent).toBe('player_stats');
    expect(res.body.answer).toContain(balls[0].striker);
  });

  it('answers strike-rate questions for the leader and for a named player', async () => {
    const res = await ask('Which batter has the best strike rate?');
    expect(res.body.intent).toBe('best_strike_rate');
    expect(res.body.facts.leader.balls).toBeGreaterThanOrEqual(6);
    expect(res.body.answer).toContain(String(res.body.facts.leader.strikeRate));

    const player = await ask(`What is ${balls[0].striker}'s strike rate?`);
    expect(player.body.intent).toBe('player_stats');
    expect(player.body.answer).toContain('strike rate');
  });

  it('refuses what the data cannot answer instead of guessing', async () => {
    askLimiter.reset();
    for (const question of ['Who will win the match?', 'What is Virat Kohli\'s career average?', "What is Virat Kohli's strike rate?", 'What is the weather like?', 'Tell me a joke about bananas']) {
      const res = await ask(question);
      expect(res.body.answer, question).toBe(CANNOT_ANSWER);
      expect(res.body.grounded, question).toBe(false);
    }
  });

  it('validates the question', async () => {
    expect((await ask('')).status).toBe(400);
  });
});
