import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/src/app.js';
import { ROLES, User } from '../server/src/models/User.js';
import { ensureAdminAccount } from '../server/src/services/auth/authService.js';
import { createSimulator, stopAllSimulators } from '../server/src/services/simulator/simulatorService.js';
import { createRng } from '../server/src/services/simulator/deliveryGenerator.js';
import { loginLimiter, signupLimiter } from '../server/src/routes/authRoutes.js';
import { clearTestDb, connectTestDb, createDemoMatch, disconnectTestDb } from './helpers/testDb.js';
import { createUser } from './helpers/users.js';

const app = createApp();
const noCommentary = { enqueue: () => {} };

describe('API contract', () => {
  beforeAll(connectTestDb);
  afterAll(disconnectTestDb);
  beforeEach(async () => {
    await clearTestDb();
    await createDemoMatch(5);
    loginLimiter.reset();
    signupLimiter.reset();
  });
  afterEach(stopAllSimulators);

  it('GET /api/health → { status: "ok" }', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  describe('auth (M1)', () => {
    it('signup returns token + user, stores a bcrypt hash and never accepts a role', async () => {
      const res = await request(app).post('/api/auth/signup').send({ email: 'Asha@Example.com', password: 'secret123', name: 'Asha', role: 'admin' });
      expect(res.status).toBe(201);
      expect(res.body.token).toEqual(expect.any(String));
      expect(res.body.user).toMatchObject({ email: 'asha@example.com', name: 'Asha', role: 'fan' });
      expect(res.body.user).not.toHaveProperty('passwordHash');
      const stored = await User.findOne({ email: 'asha@example.com' }).select('+passwordHash').lean();
      expect(stored.passwordHash).toMatch(/^\$2[aby]\$/);
    });

    it('login returns token + user; wrong password is 401', async () => {
      await request(app).post('/api/auth/signup').send({ email: 'dev@example.com', password: 'secret123', name: 'Dev' });
      const ok = await request(app).post('/api/auth/login').send({ email: 'dev@example.com', password: 'secret123' });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ token: expect.any(String), user: { email: 'dev@example.com', role: 'fan' } });

      const bad = await request(app).post('/api/auth/login').send({ email: 'dev@example.com', password: 'nope-nope' });
      expect(bad.status).toBe(401);
      expect(bad.body.error.code).toBe('INVALID_CREDENTIALS');

      const unknown = await request(app).post('/api/auth/login').send({ email: 'ghost@example.com', password: 'secret123' });
      expect(unknown.status).toBe(401);
    });

    it('validates input and rejects duplicate emails', async () => {
      const invalid = await request(app).post('/api/auth/signup').send({ email: 'not-an-email', password: 'short', name: '' });
      expect(invalid.status).toBe(400);
      expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

      await request(app).post('/api/auth/signup').send({ email: 'dup@example.com', password: 'secret123', name: 'Dup' });
      const dup = await request(app).post('/api/auth/signup').send({ email: 'dup@example.com', password: 'secret123', name: 'Dup' });
      expect(dup.status).toBe(409);
    });

    it('GET /api/auth/me requires a valid bearer token', async () => {
      expect((await request(app).get('/api/auth/me')).status).toBe(401);
      expect((await request(app).get('/api/auth/me').set('Authorization', 'Bearer garbage')).status).toBe(401);
      const { auth, user } = await createUser();
      const res = await request(app).get('/api/auth/me').set(auth);
      expect(res.status).toBe(200);
      expect(res.body.user.id).toBe(user._id.toString());
    });

    it('rate-limits repeated login attempts for the same account', async () => {
      let last;
      for (let i = 0; i < 11; i += 1) last = await request(app).post('/api/auth/login').send({ email: 'x@example.com', password: 'wrong-pass' });
      expect(last.status).toBe(429);
    });

    it('admin accounts come from configuration and roles are enforced from the database', async () => {
      const admin = await ensureAdminAccount({ email: 'admin@test.dev', password: 'admin-pass-123', name: 'Admin' });
      expect(admin.role).toBe(ROLES.ADMIN);
      const login = await request(app).post('/api/auth/login').send({ email: 'admin@test.dev', password: 'admin-pass-123' });
      expect(login.body.user.role).toBe('admin');
    });
  });

  describe('matches and balls (M2)', () => {
    it('lists matches and serves balls after a seq', async () => {
      const simulator = createSimulator({ matchId: 'demo', intervalMs: 1000, rng: createRng(8), useLease: false, commentaryQueue: noCommentary });
      for (let i = 0; i < 12; i += 1) await simulator.enqueueBowl();

      const list = await request(app).get('/api/matches');
      expect(list.status).toBe(200);
      expect(list.body.matches[0]).toMatchObject({ id: 'demo', status: 'live', latestSeq: 12 });

      const all = await request(app).get('/api/matches/demo/balls');
      expect(all.body.balls.map((b) => b.seq)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));

      const since = await request(app).get('/api/matches/demo/balls?since=9');
      expect(since.status).toBe(200);
      expect(since.body.balls.map((b) => b.seq)).toEqual([10, 11, 12]);
      expect(since.body.balls[0]).toMatchObject({ type: 'ball', matchId: 'demo' });

      const snapshot = await request(app).get('/api/matches/demo');
      expect(snapshot.body.match).toMatchObject({ id: 'demo', latestSeq: 12 });
      expect(snapshot.body.match.latestBall.scoreAfter).toEqual(since.body.balls.at(-1).score);
    });

    it('validates since and returns 404 for unknown matches', async () => {
      expect((await request(app).get('/api/matches/demo/balls?since=-1')).status).toBe(400);
      expect((await request(app).get('/api/matches/demo/balls?since=abc')).status).toBe(400);
      const missing = await request(app).get('/api/matches/nope/balls?since=0');
      expect(missing.status).toBe(404);
      expect(missing.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('POST /api/matches/:id/simulate (admin only)', () => {
    it('401 without token, 403 for fans, 200 for admins', async () => {
      createSimulator({ matchId: 'demo', intervalMs: 1000, rng: createRng(4), useLease: false, commentaryQueue: noCommentary });
      expect((await request(app).post('/api/matches/demo/simulate').send({})).status).toBe(401);

      const fan = await createUser();
      const forbidden = await request(app).post('/api/matches/demo/simulate').set(fan.auth).send({});
      expect(forbidden.status).toBe(403);

      const admin = await createUser({ role: ROLES.ADMIN });
      const res = await request(app).post('/api/matches/demo/simulate').set(admin.auth).send({ action: 'step', count: 3 });
      expect(res.status).toBe(200);
      expect(res.body.balls.map((b) => b.seq)).toEqual([1, 2, 3]);

      const paused = await request(app).post('/api/matches/demo/simulate').set(admin.auth).send({ action: 'pause' });
      expect(paused.body.status.paused).toBe(true);
    });

    it('a demoted admin loses access immediately (role read from DB, not the token)', async () => {
      createSimulator({ matchId: 'demo', intervalMs: 1000, useLease: false, commentaryQueue: noCommentary });
      const admin = await createUser({ role: ROLES.ADMIN });
      await User.updateOne({ _id: admin.user._id }, { role: ROLES.FAN });
      expect((await request(app).post('/api/matches/demo/simulate').set(admin.auth).send({})).status).toBe(403);
    });
  });

  it('unknown API routes return JSON 404', async () => {
    const res = await request(app).get('/api/nothing-here');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
