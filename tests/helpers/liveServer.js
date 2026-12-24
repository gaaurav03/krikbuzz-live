import http from 'node:http';
import WebSocket from 'ws';
import { createApp } from '../../server/src/app.js';
import { MatchHub } from '../../server/src/websocket/matchHub.js';
import { attachHub, resetBroadcaster } from '../../server/src/websocket/broadcaster.js';
import { attachWebSocketServer } from '../../server/src/websocket/wsServer.js';
import { fetchBallDocsAfter, lookupMatchForSocket } from '../../server/src/services/match/matchService.js';

/** Start the real HTTP + WebSocket stack on a random port. */
export async function startLiveServer({ fetchBallsAfter = fetchBallDocsAfter } = {}) {
  const server = http.createServer(createApp());
  const hub = new MatchHub({ fetchBallsAfter });
  attachHub(hub);
  const wss = attachWebSocketServer(server, { hub, lookupMatch: lookupMatchForSocket });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  return {
    hub,
    port,
    url: (path) => `ws://127.0.0.1:${port}${path}`,
    async close() {
      for (const client of wss.clients) client.terminate();
      wss.close();
      await new Promise((resolve) => server.close(resolve));
      resetBroadcaster();
    },
  };
}

/** Connect and collect every JSON message; resolves once the socket is open. */
export function connectClient(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const messages = [];
    const waiters = [];
    socket.on('message', (raw) => {
      const message = JSON.parse(raw.toString());
      message.receivedAt = Date.now();
      messages.push(message);
      for (const waiter of [...waiters]) {
        if (waiter.predicate(messages)) {
          waiters.splice(waiters.indexOf(waiter), 1);
          waiter.resolve(messages);
        }
      }
    });
    const client = {
      socket,
      messages,
      balls: () => messages.filter((m) => m.type === 'ball'),
      waitFor(predicate, timeoutMs = 5000) {
        if (predicate(messages)) return Promise.resolve(messages);
        return new Promise((res, rej) => {
          const waiter = { predicate, resolve: res };
          waiters.push(waiter);
          setTimeout(() => {
            if (waiters.includes(waiter)) {
              waiters.splice(waiters.indexOf(waiter), 1);
              rej(new Error(`Timed out waiting; got ${messages.map((m) => m.type + (m.seq ?? '')).join(',')}`));
            }
          }, timeoutMs);
        });
      },
      closed: new Promise((res) => socket.on('close', (code) => res(code))),
      close: () => socket.close(),
    };
    socket.once('open', () => resolve(client));
    socket.once('error', reject);
  });
}
