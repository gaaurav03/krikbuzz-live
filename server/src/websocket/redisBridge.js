import { deliverLocally } from './broadcaster.js';
import { logger } from '../utils/logger.js';

const CHANNEL = 'krikbuzz:match-events';

/**
 * Optional Redis pub/sub bridge (G1). Every instance subscribes to one channel and fans
 * messages out to its own sockets, so a ball produced on instance A reaches fans on B.
 */
export async function createRedisBridge(redisUrl) {
  let createClient;
  try {
    ({ createClient } = await import('redis'));
  } catch {
    logger.warn('REDIS_URL is set but the "redis" package is not installed; using local fan-out only');
    return null;
  }

  const publisher = createClient({ url: redisUrl });
  const subscriber = publisher.duplicate();
  for (const client of [publisher, subscriber]) {
    client.on('error', (error) => logger.error('Redis error', { error: error.message }));
  }
  await Promise.all([publisher.connect(), subscriber.connect()]);

  await subscriber.subscribe(CHANNEL, (raw) => {
    try {
      const separator = raw.indexOf('|');
      const matchId = raw.slice(0, separator);
      const payload = raw.slice(separator + 1);
      deliverLocally(matchId, JSON.parse(payload), payload);
    } catch (error) {
      logger.error('Bad Redis message', { error: error.message });
    }
  });

  logger.info('Redis pub/sub bridge connected');
  return {
    isReady: () => publisher.isReady && subscriber.isReady,
    publish: (matchId, payload) => publisher.publish(CHANNEL, `${matchId}|${payload}`),
    close: async () => {
      await Promise.allSettled([subscriber.quit(), publisher.quit()]);
    },
  };
}
