import { ChatMessage } from '../../models/ChatMessage.js';
import { HttpError } from '../../utils/httpError.js';
import { createSlidingWindowLimiter } from '../../utils/rateLimiter.js';
import { moderateMessage } from '../ai/moderationService.js';
import { getMatchOrThrow } from '../match/matchService.js';
import { publish } from '../../websocket/broadcaster.js';

export const CHAT_RATE_LIMIT = Object.freeze({ limit: 5, windowMs: 10_000 });

const chatLimiter = createSlidingWindowLimiter(CHAT_RATE_LIMIT);

export function resetChatRateLimits() {
  chatLimiter.reset();
}

/**
 * Pipeline: rate limit → moderation → persist → broadcast.
 * Rate limiting runs first so spam never burns moderation calls.
 */
export async function postMessage({ matchId, user, text }) {
  await getMatchOrThrow(matchId);

  const limit = chatLimiter.hit(`${matchId}:${user.id}`);
  if (!limit.allowed) {
    throw new HttpError(429, 'RATE_LIMITED', 'Slow down! You can send 5 messages every 10 seconds.', { retryAfterMs: limit.retryAfterMs });
  }

  const verdict = await moderateMessage(text);
  if (verdict.unavailable) {
    throw new HttpError(503, 'MODERATION_UNAVAILABLE', 'Chat moderation is temporarily unavailable. Please try again shortly.');
  }
  if (!verdict.allowed) {
    throw new HttpError(422, 'MESSAGE_BLOCKED', `Message blocked by moderation: ${verdict.reason}`, { category: verdict.category, provider: verdict.provider });
  }

  const message = await ChatMessage.create({
    matchId,
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    text,
    moderation: { provider: verdict.provider, verdict: 'allowed', aiStatus: verdict.aiStatus },
  });
  const payload = message.toPublicJSON();
  publish(matchId, { type: 'chat', matchId, message: payload });
  return payload;
}

export async function listMessages(matchId, limit = 50) {
  await getMatchOrThrow(matchId);
  const messages = await ChatMessage.find({ matchId }).sort({ createdAt: -1 }).limit(limit);
  return messages.reverse().map((message) => message.toPublicJSON());
}
