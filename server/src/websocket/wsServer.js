import { WebSocketServer } from 'ws';
import { logger } from '../utils/logger.js';

const HEARTBEAT_MS = 30_000;
export const CLOSE_CODES = Object.freeze({ BAD_REQUEST: 4400, MATCH_NOT_FOUND: 4404 });

function parseConnectionParams(requestUrl) {
  const url = new URL(requestUrl, 'http://localhost');
  const matchId = url.searchParams.get('matchId');
  const sinceRaw = url.searchParams.get('since');
  const since = sinceRaw === null || sinceRaw === '' ? null : Number(sinceRaw);
  return { pathname: url.pathname, matchId, since };
}

/**
 * Attach the `/ws?matchId=<id>&since=<seq>` endpoint to an HTTP server.
 * `lookupMatch(matchId)` resolves to `{ latestSeq }` or null for unknown matches.
 */
export function attachWebSocketServer(httpServer, { hub, lookupMatch }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024, perMessageDeflate: false });

  httpServer.on('upgrade', (request, socket, head) => {
    const { pathname } = parseConnectionParams(request.url);
    if (pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, request));
  });

  wss.on('connection', async (ws, request) => {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    const rejectConnection = (code, message, closeCode) => {
      ws.send(JSON.stringify({ type: 'error', code, message }));
      ws.close(closeCode, code);
    };

    const { matchId, since } = parseConnectionParams(request.url);
    if (!matchId) return rejectConnection('MATCH_ID_REQUIRED', 'matchId query parameter is required.', CLOSE_CODES.BAD_REQUEST);
    if (since !== null && (!Number.isInteger(since) || since < 0)) {
      return rejectConnection('INVALID_SINCE', 'since must be a non-negative integer.', CLOSE_CODES.BAD_REQUEST);
    }

    let client = null;
    ws.on('close', () => {
      if (client) hub.removeClient(client);
    });
    ws.on('message', (raw) => {
      try {
        const message = JSON.parse(raw.toString());
        if (message?.type === 'ping') ws.send(JSON.stringify({ type: 'pong', at: Date.now() }));
      } catch {
        // Ignore malformed client frames; the feed is server → client.
      }
    });
    ws.on('error', (error) => logger.warn('WebSocket error', { error: error.message }));

    try {
      const match = await lookupMatch(matchId);
      if (!match) return rejectConnection('MATCH_NOT_FOUND', `Match "${matchId}" does not exist.`, CLOSE_CODES.MATCH_NOT_FOUND);
      if (ws.readyState !== ws.OPEN) return undefined;
      // No `since` → start from the live edge; a reconnecting client always sends its last seq.
      const startSeq = since === null ? match.latestSeq : since;
      client = await hub.addClient(ws, { matchId, since: startSeq, latestSeq: match.latestSeq });
      // The socket may have closed while missed balls were being replayed.
      if (ws.readyState !== ws.OPEN) hub.removeClient(client);
    } catch (error) {
      logger.error('WebSocket connection setup failed', { error: error.message });
      if (ws.readyState === ws.OPEN) ws.close(1011, 'internal error');
    }
    return undefined;
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, HEARTBEAT_MS);
  heartbeat.unref?.();

  wss.on('close', () => clearInterval(heartbeat));
  return wss;
}
