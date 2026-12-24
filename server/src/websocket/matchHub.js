import WebSocket from 'ws';
import { toBallMessage } from '../services/match/ballSerializer.js';
import { logger } from '../utils/logger.js';

const REPLAY_PAGE_SIZE = 500;
const MAX_BUFFERED_BYTES = 2 * 1024 * 1024; // drop clients that stop reading instead of growing memory

/**
 * Rooms of sockets per match with a replay-and-buffer join:
 *   1. the client joins the room in "replaying" mode — live messages go to its private buffer;
 *   2. missed balls (seq > since) are streamed from the database in seq order;
 *   3. the buffer is flushed (balls already replayed are skipped) and the client goes live,
 *      all in one synchronous block so nothing can slip between the two phases.
 */
export class MatchHub {
  constructor({ fetchBallsAfter, pageSize = REPLAY_PAGE_SIZE }) {
    this.fetchBallsAfter = fetchBallsAfter;
    this.pageSize = pageSize;
    this.rooms = new Map();
  }

  async addClient(socket, { matchId, since, latestSeq }) {
    const client = { socket, matchId, lastSeq: since, replaying: true, buffer: [] };
    if (!this.rooms.has(matchId)) this.rooms.set(matchId, new Set());
    this.rooms.get(matchId).add(client);

    this.send(client, JSON.stringify({ type: 'welcome', matchId, since, latestSeq }));
    await this.replay(client);
    return client;
  }

  async replay(client) {
    try {
      let cursor = client.lastSeq;
      for (;;) {
        const page = await this.fetchBallsAfter(client.matchId, cursor, this.pageSize);
        if (!this.isOpen(client)) return;
        for (const doc of page) {
          const message = toBallMessage(doc);
          this.deliver(client, message, JSON.stringify(message));
          cursor = doc.seq;
        }
        if (page.length < this.pageSize) break;
      }
      this.goLive(client);
    } catch (error) {
      logger.error('Replay failed', { matchId: client.matchId, error: error.message });
      this.send(client, JSON.stringify({ type: 'error', code: 'REPLAY_FAILED', message: 'Could not replay missed balls.' }));
      client.socket.close(1011, 'replay failed');
    }
  }

  goLive(client) {
    const buffered = client.buffer;
    client.buffer = [];
    for (const { message, payload } of buffered) this.deliver(client, message, payload);
    client.replaying = false;
    this.send(client, JSON.stringify({ type: 'replay_complete', lastSeq: client.lastSeq }));
  }

  removeClient(client) {
    const room = this.rooms.get(client.matchId);
    if (!room) return;
    room.delete(client);
    if (!room.size) this.rooms.delete(client.matchId);
  }

  /** Fan a message out to every socket in the match room. `payload` is the pre-serialised JSON. */
  broadcast(matchId, message, payload = JSON.stringify(message)) {
    const room = this.rooms.get(matchId);
    if (!room) return 0;
    let delivered = 0;
    for (const client of room) {
      if (client.replaying) client.buffer.push({ message, payload });
      else if (this.deliver(client, message, payload)) delivered += 1;
    }
    return delivered;
  }

  deliver(client, message, payload) {
    if (message.type === 'ball') {
      if (message.seq <= client.lastSeq) return false; // already sent (replay overlap or duplicate pub/sub)
      client.lastSeq = message.seq;
    }
    return this.send(client, payload);
  }

  send(client, payload) {
    if (!this.isOpen(client)) return false;
    if (client.socket.bufferedAmount > MAX_BUFFERED_BYTES) {
      logger.warn('Terminating slow WebSocket consumer', { matchId: client.matchId });
      client.socket.terminate();
      return false;
    }
    client.socket.send(payload);
    return true;
  }

  isOpen(client) {
    return client.socket.readyState === WebSocket.OPEN;
  }

  stats() {
    const rooms = {};
    for (const [matchId, room] of this.rooms) rooms[matchId] = room.size;
    return { rooms, connections: Object.values(rooms).reduce((sum, count) => sum + count, 0) };
  }
}
