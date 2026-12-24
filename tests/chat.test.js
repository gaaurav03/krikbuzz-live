import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/src/app.js';
import { ChatMessage } from '../server/src/models/ChatMessage.js';
import { resetChatRateLimits } from '../server/src/services/chat/chatService.js';
import { clearTestDb, connectTestDb, createDemoMatch, disconnectTestDb } from './helpers/testDb.js';
import { createUser } from './helpers/users.js';

const app = createApp();
const send = (auth, text) => request(app).post('/api/matches/demo/chat').set(auth).send({ text });

describe('fan chat (M5)', () => {
  beforeAll(connectTestDb);
  afterAll(disconnectTestDb);
  beforeEach(async () => {
    await clearTestDb();
    await createDemoMatch(5);
    resetChatRateLimits();
  });

  it('requires authentication', async () => {
    expect((await request(app).post('/api/matches/demo/chat').send({ text: 'hi' })).status).toBe(401);
  });

  it('persists messages and returns them in order', async () => {
    const { auth } = await createUser({ name: 'Asha' });
    const res = await send(auth, 'What a shot!');
    expect(res.status).toBe(201);
    expect(res.body.message).toMatchObject({ userName: 'Asha', text: 'What a shot!' });
    await send(auth, 'Second message');

    const history = await request(app).get('/api/matches/demo/chat');
    expect(history.body.messages.map((m) => m.text)).toEqual(['What a shot!', 'Second message']);
    const stored = await ChatMessage.findOne().lean();
    expect(stored.moderation).toMatchObject({ provider: 'rules', verdict: 'allowed', aiStatus: 'disabled' });
  });

  it('blocks abusive messages with HTTP 422 and does not store them', async () => {
    const { auth } = await createUser();
    const res = await send(auth, 'the umpire is a total idiot');
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('MESSAGE_BLOCKED');
    expect(await ChatMessage.countDocuments()).toBe(0);
  });

  it('allows 5 messages per 10 seconds per fan, then 429', async () => {
    const fan = await createUser();
    const other = await createUser();
    for (let i = 0; i < 5; i += 1) expect((await send(fan.auth, `msg ${i}`)).status).toBe(201);
    const limited = await send(fan.auth, 'one too many');
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    expect(limited.headers['retry-after']).toBeDefined();
    expect((await send(other.auth, 'I can still talk')).status).toBe(201);
  });

  it('rejects empty or oversized messages', async () => {
    const { auth } = await createUser();
    expect((await send(auth, '   ')).status).toBe(400);
    expect((await send(auth, 'x'.repeat(281))).status).toBe(400);
  });
});
