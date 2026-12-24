import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createSimulator, stopAllSimulators } from '../server/src/services/simulator/simulatorService.js';
import { createRng } from '../server/src/services/simulator/deliveryGenerator.js';
import { fetchBallDocsAfter } from '../server/src/services/match/matchService.js';
import { publish } from '../server/src/websocket/broadcaster.js';
import { clearTestDb, connectTestDb, createDemoMatch, disconnectTestDb } from './helpers/testDb.js';
import { connectClient, startLiveServer } from './helpers/liveServer.js';

const noCommentary = { enqueue: () => {} };

async function bowl(simulator, count) {
  for (let i = 0; i < count; i += 1) await simulator.enqueueBowl();
}

const seqs = (client) => client.balls().map((m) => m.seq);
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe('WebSocket /ws', () => {
  let live;
  let simulator;

  beforeAll(connectTestDb);
  afterAll(disconnectTestDb);

  beforeEach(async () => {
    await clearTestDb();
    await createDemoMatch(5);
    simulator = createSimulator({ matchId: 'demo', intervalMs: 1000, rng: createRng(21), useLease: false, commentaryQueue: noCommentary });
    live = await startLiveServer();
  });

  afterEach(async () => {
    await stopAllSimulators();
    await live.close();
  });

  it('replays every missed ball in order, then streams live balls', async () => {
    await bowl(simulator, 10);
    const client = await connectClient(live.url('/ws?matchId=demo&since=0'));
    await client.waitFor((msgs) => msgs.some((m) => m.type === 'replay_complete'));
    expect(client.messages[0]).toMatchObject({ type: 'welcome', matchId: 'demo', since: 0, latestSeq: 10 });
    expect(seqs(client)).toEqual(range(1, 10));

    await bowl(simulator, 3);
    await client.waitFor(() => client.balls().length === 13);
    expect(seqs(client)).toEqual(range(1, 13));

    const ball = client.balls().at(-1);
    expect(ball).toMatchObject({ type: 'ball', matchId: 'demo', seq: 13 });
    expect(Number.isInteger(ball.seq)).toBe(true);
    expect(ball.ball).toHaveProperty('scoreAfter.overs');
    expect(ball.score).toEqual(ball.ball.scoreAfter);
    client.close();
  });

  it('a reconnecting client sends its last seq and receives only what it missed', async () => {
    await bowl(simulator, 5);
    const first = await connectClient(live.url('/ws?matchId=demo&since=0'));
    await first.waitFor(() => first.balls().length === 5);
    const lastSeq = first.balls().at(-1).seq;
    first.close();
    await first.closed;

    await bowl(simulator, 7); // balls bowled while the fan was offline

    const again = await connectClient(live.url(`/ws?matchId=demo&since=${lastSeq}`));
    await again.waitFor((msgs) => msgs.some((m) => m.type === 'replay_complete'));
    expect(seqs(again)).toEqual(range(6, 12));
    again.close();
  });

  it('buffers live balls produced during replay: no gaps, no duplicates', async () => {
    await bowl(simulator, 30);

    // Slow down the replay query so live balls are guaranteed to arrive mid-replay.
    await live.close();
    live = await startLiveServer({
      fetchBallsAfter: async (...args) => {
        const page = await fetchBallDocsAfter(...args);
        await new Promise((resolve) => setTimeout(resolve, 150));
        return page;
      },
    });
    live.hub.pageSize = 8; // several pages

    const clientPromise = connectClient(live.url('/ws?matchId=demo&since=0'));
    const bowling = (async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      await bowl(simulator, 6);
    })();
    const client = await clientPromise;
    await bowling;
    await client.waitFor(() => client.balls().length >= 36);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(seqs(client)).toEqual(range(1, 36));
    client.close();
  });

  it('fans every ball out to 50 clients within 1 second', async () => {
    await bowl(simulator, 2);
    const clients = await Promise.all(Array.from({ length: 50 }, () => connectClient(live.url('/ws?matchId=demo&since=2'))));
    await Promise.all(clients.map((c) => c.waitFor((msgs) => msgs.some((m) => m.type === 'replay_complete'))));

    const sentAt = [];
    for (let i = 0; i < 5; i += 1) {
      sentAt.push(Date.now());
      await simulator.enqueueBowl();
    }
    await Promise.all(clients.map((c) => c.waitFor(() => c.balls().length === 5)));

    for (const client of clients) {
      expect(seqs(client)).toEqual(range(3, 7));
      client.balls().forEach((ball, index) => expect(ball.receivedAt - sentAt[index]).toBeLessThan(1000));
    }
    clients.forEach((c) => c.close());
  });

  it('starts at the live edge when no since is given', async () => {
    await bowl(simulator, 4);
    const client = await connectClient(live.url('/ws?matchId=demo'));
    await client.waitFor((msgs) => msgs.some((m) => m.type === 'replay_complete'));
    expect(client.balls()).toHaveLength(0);
    await simulator.enqueueBowl();
    await client.waitFor(() => client.balls().length === 1);
    expect(client.balls()[0].seq).toBe(5);
    client.close();
  });

  it('rejects unknown matches and invalid since values', async () => {
    const unknown = await connectClient(live.url('/ws?matchId=nope&since=0'));
    expect(await unknown.closed).toBe(4404);
    expect(unknown.messages[0]).toMatchObject({ type: 'error', code: 'MATCH_NOT_FOUND' });

    const bad = await connectClient(live.url('/ws?matchId=demo&since=-3'));
    expect(await bad.closed).toBe(4400);
    expect(bad.messages[0]).toMatchObject({ type: 'error', code: 'INVALID_SINCE' });
  });

  it('delivers non-ball events (chat, commentary) to the match room', async () => {
    const client = await connectClient(live.url('/ws?matchId=demo&since=0'));
    await client.waitFor((msgs) => msgs.some((m) => m.type === 'replay_complete'));
    publish('demo', { type: 'chat', matchId: 'demo', message: { text: 'hello' } });
    publish('other', { type: 'chat', matchId: 'other', message: { text: 'not for you' } });
    await client.waitFor((msgs) => msgs.some((m) => m.type === 'chat'));
    expect(client.messages.filter((m) => m.type === 'chat')).toHaveLength(1);
    client.close();
  });

  it('removes closed sockets from the room', async () => {
    const client = await connectClient(live.url('/ws?matchId=demo&since=0'));
    await client.waitFor((msgs) => msgs.some((m) => m.type === 'replay_complete'));
    expect(live.hub.stats().connections).toBe(1);
    client.close();
    await client.closed;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(live.hub.stats().connections).toBe(0);
  });
});
