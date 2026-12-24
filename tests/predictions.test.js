import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/src/app.js';
import { Ball } from '../server/src/models/Ball.js';
import { Prediction } from '../server/src/models/Prediction.js';
import { scoreOver, voidPendingForInnings } from '../server/src/services/predictions/predictionService.js';
import { clearTestDb, connectTestDb, createDemoMatch, disconnectTestDb } from './helpers/testDb.js';
import { createUser } from './helpers/users.js';

const app = createApp();
let seq = 0;

/** Insert a minimal stored ball so the live position is known. */
async function storeBall({ game = 1, innings = 1, over, totalRuns = 1, endOfOver = false, endOfInnings = false, createdAt }) {
  seq += 1;
  return Ball.create({
    matchId: 'demo', seq, game, innings, over, ballInOver: 1, legalBallNumber: over * 6 + 1,
    battingTeam: 'BLR', bowlingTeam: 'DEL', striker: 'A', nonStriker: 'B', bowler: 'P',
    runs: totalRuns, totalRuns, isLegal: true, endOfOver, endOfInnings,
    scoreAfter: { runs: 0, wickets: 0, legalBalls: 0, overs: '0.0', runRate: 0 },
    ...(createdAt ? { createdAt } : {}),
  });
}

const predict = (auth, body) => request(app).post('/api/matches/demo/predictions').set(auth).send(body);

describe('predictions & leaderboard (M4)', () => {
  beforeAll(connectTestDb);
  afterAll(disconnectTestDb);
  beforeEach(async () => {
    await clearTestDb();
    seq = 0;
    await createDemoMatch(10);
  });

  it('requires auth and validates the bucket', async () => {
    expect((await request(app).post('/api/matches/demo/predictions').send({ innings: 1, over: 1, bucket: '6-10' })).status).toBe(401);
    const { auth } = await createUser();
    const res = await predict(auth, { innings: 1, over: 1, bucket: '7-9' });
    expect(res.status).toBe(400);
  });

  it('accepts a prediction for the next over and exposes the window', async () => {
    await storeBall({ over: 2 });
    const window = await request(app).get('/api/matches/demo/predictions/window');
    expect(window.body).toMatchObject({ game: 1, innings: 1, currentOver: 2, nextOver: 3, open: true });

    const { auth } = await createUser();
    const res = await predict(auth, { innings: 1, over: 3, bucket: '6-10' });
    expect(res.status).toBe(201);
    expect(res.body.prediction).toMatchObject({ game: 1, innings: 1, over: 3, bucket: '6-10', status: 'pending' });
  });

  it('locks an over as soon as it starts', async () => {
    await storeBall({ over: 4 });
    const { auth } = await createUser();
    const res = await predict(auth, { innings: 1, over: 4, bucket: '0-5' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PREDICTION_LOCKED');
    expect((await predict(auth, { innings: 1, over: 2, bucket: '0-5' })).status).toBe(409);
  });

  it('allows one prediction per fan per over (enforced by a unique index)', async () => {
    const { auth, user } = await createUser();
    expect((await predict(auth, { innings: 1, over: 0, bucket: '0-5' })).status).toBe(201);
    const second = await predict(auth, { innings: 1, over: 0, bucket: '11+' });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('PREDICTION_EXISTS');

    // Concurrent duplicates: exactly one wins.
    const results = await Promise.all(Array.from({ length: 5 }, () => predict(auth, { innings: 1, over: 1, bucket: '6-10' })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await Prediction.countDocuments({ userId: user._id, over: 1 })).toBe(1);
  });

  it('scores 10 / 3 / 0 after the over and never twice', async () => {
    const exact = await createUser({ name: 'Exact' });
    const close = await createUser({ name: 'Close' });
    const miss = await createUser({ name: 'Miss' });
    await predict(exact.auth, { innings: 1, over: 0, bucket: '11+' });
    await predict(close.auth, { innings: 1, over: 0, bucket: '6-10' });
    await predict(miss.auth, { innings: 1, over: 0, bucket: '0-5' });
    await predict(miss.auth, { innings: 1, over: 1, bucket: '0-5' }); // future over stays pending

    await storeBall({ over: 0, totalRuns: 14, endOfOver: true });
    const first = await scoreOver({ matchId: 'demo', game: 1, innings: 1, over: 0, runs: 14 });
    expect(first).toMatchObject({ scored: 3, actualBucket: '11+' });
    const again = await scoreOver({ matchId: 'demo', game: 1, innings: 1, over: 0, runs: 14 });
    expect(again.scored).toBe(0);

    const board = (await request(app).get('/api/matches/demo/leaderboard')).body.leaderboard;
    expect(board.map((r) => [r.name, r.points, r.correct])).toEqual([['Exact', 10, 1], ['Close', 3, 0], ['Miss', 0, 0]]);
    expect(board[0]).toMatchObject({ rank: 1, predictions: 1 });

    const mine = (await request(app).get('/api/matches/demo/predictions/me').set(miss.auth)).body.predictions;
    expect(mine.map((p) => p.status).sort()).toEqual(['miss', 'pending']);
  });

  it('voids predictions that slipped in after the over started', async () => {
    const { auth } = await createUser();
    await predict(auth, { innings: 1, over: 0, bucket: '0-5' });
    // The first ball of over 0 is stamped *before* the prediction was created (lock race).
    await storeBall({ over: 0, createdAt: new Date(Date.now() - 60_000) });
    const result = await scoreOver({ matchId: 'demo', game: 1, innings: 1, over: 0, runs: 3 });
    expect(result).toMatchObject({ voided: 1, scored: 0 });
    const [prediction] = await Prediction.find().lean();
    expect(prediction).toMatchObject({ status: 'void', points: 0 });
  });

  it('voids pending predictions when an innings ends early', async () => {
    const { auth } = await createUser();
    await predict(auth, { innings: 1, over: 8, bucket: '11+' });
    expect(await voidPendingForInnings({ matchId: 'demo', game: 1, innings: 1 })).toBe(1);
    expect((await request(app).get('/api/matches/demo/leaderboard')).body.leaderboard).toEqual([]);
  });
});
