import { env } from '../../config/env.js';
import { generateJson, isAiConfigured, PRIORITY } from './geminiClient.js';
import { logger } from '../../utils/logger.js';

/**
 * Two-layer moderation:
 *   1. deterministic rules (always) — normalised text vs. an abuse lexicon;
 *   2. Gemini classifier (when configured).
 * Outcome: { allowed, provider, aiStatus, reason, category }
 *   - aiStatus 'ok' | 'disabled' | 'unavailable'
 *   - if the AI layer fails and MODERATION_ON_AI_FAILURE=reject, `unavailable: true` is returned
 *     and the caller must refuse the message (HTTP 503). It is never silently approved.
 */

// Kept intentionally short and generic; the LLM handles nuance.
const ABUSE_TERMS = [
  'idiot', 'idiyot', 'stupid', 'stoopid', 'stupod', 'moron', 'dumb', 'loser', 'retard', 'bastard', 'bitch', 'asshole', 'dick', 'fuck', 'fucker',
  'motherfucker', 'shit', 'slut', 'whore', 'cunt', 'kill yourself', 'kys', 'go die', 'die in a fire',
  'chutiya', 'madarchod', 'behenchod', 'bhenchod', 'gandu', 'harami', 'kamina', 'randi',
];
const THREAT_PATTERNS = [/\bi('| a)?ll kill\b/, /\bkill (you|u|him|her|them)\b/, /\b(rape|lynch)\b/];
// Insults aimed at a person ("you are worthless") — criticism of play ("that shot was garbage") stays allowed.
const TARGETED_INSULT = /\b(you|u|ur|youre|you re)\b(?:\s+\w+){0,4}?\s+(worthless|garbage|trash|scum|filth|pathetic|disgusting|piece of (?:shit|garbage|trash|crap))\b/;
// Dehumanising or exclusionary language about groups.
const HATE_PATTERNS = [/\b(subhuman|sub human|vermin|cockroaches|untermensch)\b/, /\bgo back to (your|ur) (country|village)\b/];
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' };

export function normalizeForModeration(text) {
  return String(text)
    .toLowerCase()
    .replace(/[013457@$!]/g, (char) => LEET[char] || char)
    .replace(/(.)\1{2,}/g, '$1$1') // "stuuuupid" → "stuupid"
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function checkRules(text) {
  const normalized = normalizeForModeration(text);
  const squashed = normalized.replace(/\s+/g, ''); // catches "i d i o t"
  const collapsed = normalized.replace(/(.)\1+/g, '$1');
  for (const term of ABUSE_TERMS) {
    const pattern = new RegExp(`\\b${term.replace(/\s+/g, '\\s+')}\\b`);
    if (pattern.test(normalized) || pattern.test(collapsed)) return { allowed: false, category: 'abuse', reason: 'Message contains abusive language.' };
    if (term.length >= 5 && !term.includes(' ') && squashed.includes(term) && squashed.length <= term.length * 3) {
      return { allowed: false, category: 'abuse', reason: 'Message contains abusive language.' };
    }
  }
  if (THREAT_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return { allowed: false, category: 'threat', reason: 'Threats are not allowed.' };
  }
  if (TARGETED_INSULT.test(normalized)) {
    return { allowed: false, category: 'harassment', reason: 'Personal insults are not allowed.' };
  }
  if (HATE_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return { allowed: false, category: 'hate', reason: 'Hateful language is not allowed.' };
  }
  return { allowed: true };
}

const SYSTEM_PROMPT = `You moderate a live cricket fan chat. Fans may be passionate, use cricket slang, criticise
players' performance or celebrate loudly — that is ALLOWED. Block only: insults or harassment aimed at people,
hate speech, slurs (any language, including Hindi/Hinglish), sexual content, threats, self-harm encouragement,
doxxing or spam links. Respond with JSON only: {"allowed": boolean, "category": "ok"|"harassment"|"hate"|"sexual"|"threat"|"spam"|"other", "reason": "short reason"}`;

async function classifyWithAi(text) {
  const verdict = await generateJson({
    system: SYSTEM_PROMPT,
    prompt: `Message: ${JSON.stringify(text)}`,
    temperature: 0,
    maxOutputTokens: 80,
    priority: PRIORITY.USER_FACING,
    timeoutMs: 4000,
  });
  if (typeof verdict?.allowed !== 'boolean') throw new Error('Malformed moderation verdict');
  return verdict;
}

export async function moderateMessage(text) {
  const rules = checkRules(text);
  if (!rules.allowed) return { allowed: false, provider: 'rules', aiStatus: 'skipped', reason: rules.reason, category: rules.category };

  if (!isAiConfigured()) return { allowed: true, provider: 'rules', aiStatus: 'disabled' };

  try {
    const verdict = await classifyWithAi(text);
    if (!verdict.allowed) {
      return { allowed: false, provider: 'gemini', aiStatus: 'ok', reason: verdict.reason || 'Message violates chat rules.', category: verdict.category || 'other' };
    }
    return { allowed: true, provider: 'gemini', aiStatus: 'ok' };
  } catch (error) {
    logger.warn('AI moderation unavailable', { reason: error.reason || error.message, policy: env.moderationOnAiFailure });
    if (env.moderationOnAiFailure === 'reject') {
      return { allowed: false, unavailable: true, provider: 'none', aiStatus: 'unavailable', reason: 'Moderation is temporarily unavailable.' };
    }
    // Explicit, recorded fallback: accepted on the deterministic rules verdict only.
    return { allowed: true, provider: 'rules', aiStatus: 'unavailable' };
  }
}
