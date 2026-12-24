import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

export class AiUnavailableError extends Error {
  constructor(reason, message = `AI unavailable: ${reason}`) {
    super(message);
    this.name = 'AiUnavailableError';
    this.reason = reason; // 'disabled' | 'budget' | 'cooldown' | 'quota' | 'timeout' | 'http' | 'empty' | 'network'
  }
}

export const PRIORITY = Object.freeze({ USER_FACING: 'user', BACKGROUND: 'background' });

/**
 * Token bucket shared by every AI feature. Background work (commentary) may only spend
 * while a reserve is left for user-facing calls (moderation, Ask the Match).
 */
export function createRequestBudget({ perMinute, reserveRatio = 0.5, now = () => Date.now() }) {
  const capacity = Math.max(1, perMinute);
  const reserve = Math.floor(capacity * reserveRatio);
  let tokens = capacity;
  let updatedAt = now();

  function refill() {
    const current = now();
    tokens = Math.min(capacity, tokens + ((current - updatedAt) / 60_000) * capacity);
    updatedAt = current;
  }

  return {
    capacity,
    tryAcquire(priority) {
      refill();
      const floor = priority === PRIORITY.BACKGROUND ? reserve + 1 : 1;
      if (tokens < floor) return false;
      tokens -= 1;
      return true;
    },
    available() {
      refill();
      return tokens;
    },
  };
}

const budget = createRequestBudget({ perMinute: env.gemini.requestsPerMinute });

/**
 * After a 429, stop calling Gemini until the delay it asks for has passed (per-minute or per-day
 * quota). Hammering a quota that is already exhausted only delays recovery.
 */
let blockedUntil = 0;

/** Read `retryDelay` ("8s") from a Gemini 429 body; returns ms or null. */
export function parseRetryDelayMs(body) {
  const details = body?.error?.details ?? [];
  const retry = details.find((detail) => typeof detail?.retryDelay === 'string')?.retryDelay;
  const seconds = retry ? Number.parseFloat(retry) : NaN;
  return Number.isFinite(seconds) ? Math.round(seconds * 1000) : null;
}

function quotaIdFrom(body) {
  const details = body?.error?.details ?? [];
  return details.flatMap((detail) => detail?.violations ?? []).map((violation) => violation.quotaId).find(Boolean) ?? 'unknown';
}

export function aiCooldownRemainingMs() {
  return Math.max(0, blockedUntil - Date.now());
}

export function resetAiCooldown() {
  blockedUntil = 0;
}

export function isAiConfigured() {
  return Boolean(env.gemini.apiKey);
}

/**
 * Gemini models "think" by default, which adds latency and can eat small output budgets.
 * 2.5 models take `thinkingBudget: 0`; Gemini 3+ reject it and use `thinkingLevel` instead.
 */
export function thinkingConfigFor(model) {
  if (/gemini-2\.5/.test(model)) return { thinkingConfig: { thinkingBudget: 0 } };
  if (/gemini-(\d+)/.test(model) && Number(model.match(/gemini-(\d+)/)[1]) >= 3) return { thinkingConfig: { thinkingLevel: 'minimal' } };
  return {};
}

/**
 * Call Gemini `generateContent`. Returns the text of the first candidate or throws AiUnavailableError.
 */
export async function generateText({
  system,
  prompt,
  json = false,
  temperature = 0.4,
  maxOutputTokens = 200,
  priority = PRIORITY.USER_FACING,
  timeoutMs = env.gemini.timeoutMs,
}) {
  if (!isAiConfigured()) throw new AiUnavailableError('disabled');
  if (Date.now() < blockedUntil) throw new AiUnavailableError('cooldown');
  if (!budget.tryAcquire(priority)) throw new AiUnavailableError('budget');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.gemini.model)}:generateContent`;

  try {
    const response = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.gemini.apiKey },
      body: JSON.stringify({
        systemInstruction: system ? { parts: [{ text: system }] } : undefined,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature,
          maxOutputTokens,
          ...(json ? { responseMimeType: 'application/json' } : {}),
          ...thinkingConfigFor(env.gemini.model),
        },
      }),
    });

    if (response.status === 429) {
      const body = await response.json().catch(() => null);
      const delayMs = Math.min(Math.max(parseRetryDelayMs(body) ?? 20_000, 5_000), 24 * 60 * 60 * 1000);
      blockedUntil = Date.now() + delayMs;
      logger.warn('Gemini quota exceeded, pausing AI calls', { quota: quotaIdFrom(body), pauseMs: delayMs });
      throw new AiUnavailableError('quota', 'Gemini quota exceeded');
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      logger.warn('Gemini HTTP error', { status: response.status, detail: detail.slice(0, 200) });
      throw new AiUnavailableError('http', `Gemini responded ${response.status}`);
    }

    const data = await response.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('').trim();
    if (!text) throw new AiUnavailableError('empty');
    return text;
  } catch (error) {
    if (error instanceof AiUnavailableError) throw error;
    if (error.name === 'AbortError') throw new AiUnavailableError('timeout');
    throw new AiUnavailableError('network', error.message);
  } finally {
    clearTimeout(timer);
  }
}

/** Like generateText but parses a JSON response; throws AiUnavailableError on malformed output. */
export async function generateJson(options) {
  const text = await generateText({ ...options, json: true });
  try {
    return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    throw new AiUnavailableError('empty', 'Gemini returned malformed JSON');
  }
}

/** One tiny call at boot so a bad key or retired model is visible in the logs, not hidden by fallbacks. */
export async function checkAiHealth() {
  if (!isAiConfigured()) return { ok: false, reason: 'disabled' };
  try {
    const startedAt = Date.now();
    await generateText({ prompt: 'Reply with the single word: ok', maxOutputTokens: 5, temperature: 0 });
    return { ok: true, latencyMs: Date.now() - startedAt };
  } catch (error) {
    return { ok: false, reason: error.reason || 'error', message: error.message };
  }
}
