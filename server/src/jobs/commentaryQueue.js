import { Ball } from '../models/Ball.js';
import { generateCommentary } from '../services/ai/commentaryService.js';
import { serializeBall } from '../services/match/ballSerializer.js';
import { publish } from '../websocket/broadcaster.js';
import { logger } from '../utils/logger.js';

const STALE_AFTER_MS = 8_000; // a line arriving later than this is no longer "live"
const MAX_AI_BACKLOG = 2; // when behind, older jobs use the instant template to catch up

/**
 * Background queue that produces exactly one commentary line per ball, in seq order.
 * The live feed never waits for it: balls are already persisted and broadcast when enqueued.
 */
export function createCommentaryQueue({ generate = generateCommentary } = {}) {
  const jobs = [];
  let running = false;

  async function processJob(job, backlog) {
    const age = Date.now() - job.enqueuedAt;
    const allowAi = age < STALE_AFTER_MS && backlog <= MAX_AI_BACKLOG;
    const commentary = await generate(job.ball, { allowAi });
    await Ball.updateOne({ matchId: job.ball.matchId, seq: job.ball.seq }, { $set: { commentary } });
    publish(job.ball.matchId, { type: 'commentary', matchId: job.ball.matchId, seq: job.ball.seq, ...commentary });
  }

  async function drain() {
    if (running) return;
    running = true;
    try {
      while (jobs.length) {
        const job = jobs.shift();
        try {
          await processJob(job, jobs.length);
        } catch (error) {
          logger.error('Commentary job failed', { seq: job.ball.seq, error: error.message });
        }
      }
    } finally {
      running = false;
    }
  }

  return {
    enqueue(ballDoc) {
      jobs.push({ ball: serializeBall(ballDoc), enqueuedAt: Date.now() });
      drain();
    },
    size: () => jobs.length,
    idle: () => !running && jobs.length === 0,
  };
}
