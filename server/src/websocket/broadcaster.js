import { logger } from '../utils/logger.js';

/**
 * The only way services push realtime messages. Without Redis it fans out to the local hub;
 * with Redis every instance (including this one) receives the message from the channel and
 * fans out to its own sockets.
 */
let localHub = null;
let redisBridge = null;

export function attachHub(hub) {
  localHub = hub;
}

export function attachRedisBridge(bridge) {
  redisBridge = bridge;
}

export function deliverLocally(matchId, message, payload) {
  return localHub ? localHub.broadcast(matchId, message, payload) : 0;
}

export function publish(matchId, message) {
  const payload = JSON.stringify(message);
  if (redisBridge?.isReady()) {
    redisBridge.publish(matchId, payload).catch((error) => {
      logger.error('Redis publish failed, delivering locally', { error: error.message });
      deliverLocally(matchId, message, payload);
    });
    return;
  }
  deliverLocally(matchId, message, payload);
}

export function resetBroadcaster() {
  localHub = null;
  redisBridge = null;
}
