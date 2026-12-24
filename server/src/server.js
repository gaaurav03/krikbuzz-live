import http from 'node:http';
import { env } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { DEMO_MATCH_ID } from './config/demoMatch.js';
import { createApp } from './app.js';
import { ensureAdminAccount } from './services/auth/authService.js';
import { ensureDemoMatch, fetchBallDocsAfter, lookupMatchForSocket } from './services/match/matchService.js';
import { createSimulator, stopAllSimulators } from './services/simulator/simulatorService.js';
import { checkAiHealth, isAiConfigured } from './services/ai/geminiClient.js';
import { MatchHub } from './websocket/matchHub.js';
import { attachHub, attachRedisBridge } from './websocket/broadcaster.js';
import { attachWebSocketServer } from './websocket/wsServer.js';
import { createRedisBridge } from './websocket/redisBridge.js';
import { logger } from './utils/logger.js';

async function main() {
  await connectDatabase(env.mongoUri);
  await ensureAdminAccount(env.admin);
  await ensureDemoMatch(env.simulator.oversPerInnings);

  const app = createApp();
  const server = http.createServer(app);

  const hub = new MatchHub({ fetchBallsAfter: fetchBallDocsAfter });
  attachHub(hub);
  const wss = attachWebSocketServer(server, { hub, lookupMatch: lookupMatchForSocket });

  let redisBridge = null;
  if (env.redisUrl) {
    redisBridge = await createRedisBridge(env.redisUrl).catch((error) => {
      logger.error('Redis bridge failed to start; using local fan-out', { error: error.message });
      return null;
    });
    if (redisBridge) attachRedisBridge(redisBridge);
  }

  if (env.simulator.enabled) {
    const simulator = createSimulator({ matchId: DEMO_MATCH_ID, intervalMs: env.simulator.ballIntervalMs });
    await simulator.start();
  }

  await new Promise((resolve) => server.listen(env.port, resolve));
  logger.info('Krikbuzz Live server listening', {
    port: env.port,
    ai: isAiConfigured() ? `gemini:${env.gemini.model}` : 'disabled (deterministic fallbacks)',
    simulator: env.simulator.enabled,
    redis: Boolean(redisBridge),
  });

  if (isAiConfigured()) {
    checkAiHealth().then((health) => {
      if (health.ok) logger.info('Gemini reachable', { model: env.gemini.model, latencyMs: health.latencyMs });
      else logger.warn('Gemini check failed — AI features will use deterministic fallbacks', { model: env.gemini.model, ...health });
    });
  }

  const statsTimer = setInterval(() => logger.debug('WebSocket stats', hub.stats()), 60_000);
  statsTimer.unref();

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('Shutting down', { signal });
    await stopAllSimulators();
    for (const client of wss.clients) client.close(1001, 'server shutting down');
    wss.close();
    await redisBridge?.close();
    server.close();
    await disconnectDatabase();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => {
  logger.error('Fatal startup error', { error: error.message, stack: error.stack });
  process.exit(1);
});
