import { describe, expect, it } from 'vitest';
import { bucketForRuns, predictionLockState, predictionWindow, scorePrediction } from '../server/src/services/predictions/predictionRules.js';
import { checkRules } from '../server/src/services/ai/moderationService.js';
import { findUngroundedNumbers, isFaithfulRephrase, isGrounded } from '../server/src/services/ai/numberGuard.js';
import { createSlidingWindowLimiter } from '../server/src/utils/rateLimiter.js';
import { createRequestBudget, parseRetryDelayMs, PRIORITY } from '../server/src/services/ai/geminiClient.js';
import { isValidCommentary, shouldUseAiFor, templateCommentary } from '../server/src/services/ai/commentaryService.js';

describe('prediction scoring rules', () => {
  it('maps over runs to buckets', () => {
    expect([0, 5, 6, 10, 11, 24].map(bucketForRuns)).toEqual(['0-5', '0-5', '6-10', '6-10', '11+', '11+']);
  });

  it('awards 10 for the exact bucket, 3 for the adjacent bucket, 0 otherwise', () => {
    expect(scorePrediction('6-10', 8)).toMatchObject({ status: 'exact', points: 10 });
    expect(scorePrediction('0-5', 8)).toMatchObject({ status: 'close', points: 3 });
    expect(scorePrediction('11+', 8)).toMatchObject({ status: 'close', points: 3 });
    expect(scorePrediction('0-5', 14)).toMatchObject({ status: 'miss', points: 0 });
    expect(scorePrediction('11+', 2)).toMatchObject({ status: 'miss', points: 0, actualBucket: '0-5' });
  });
});

describe('prediction locking', () => {
  const ball = (over, extra = {}) => ({ game: 1, innings: 1, over, endOfInnings: false, ...extra });

  it('is open for future overs and locked once an over has started', () => {
    expect(predictionLockState(ball(3), { innings: 1, over: 4 }, 10).locked).toBe(false);
    expect(predictionLockState(ball(3), { innings: 1, over: 3 }, 10).locked).toBe(true);
    expect(predictionLockState(ball(3), { innings: 1, over: 1 }, 10).locked).toBe(true);
  });

  it('locks finished innings and out-of-range overs', () => {
    expect(predictionLockState(ball(9, { endOfInnings: true }), { innings: 1, over: 9 }, 10).locked).toBe(true);
    expect(predictionLockState(ball(9, { endOfInnings: true }), { innings: 2, over: 0 }, 10).locked).toBe(false);
    expect(predictionLockState(ball(3), { innings: 1, over: 10 }, 10).locked).toBe(true);
  });

  it('assigns predictions after a finished game to the next game', () => {
    const state = predictionLockState({ game: 4, innings: 2, over: 9, endOfInnings: true }, { innings: 1, over: 0 }, 10);
    expect(state).toMatchObject({ game: 5, locked: false });
  });

  it('exposes the next open over', () => {
    expect(predictionWindow(null, 10)).toMatchObject({ game: 1, innings: 1, nextOver: 0, open: true });
    expect(predictionWindow(ball(3), 10)).toMatchObject({ nextOver: 4, open: true });
    expect(predictionWindow(ball(9), 10)).toMatchObject({ innings: 2, nextOver: 0, open: true });
    expect(predictionWindow(ball(9, { innings: 2 }), 10)).toMatchObject({ open: false });
  });
});

describe('moderation rules layer', () => {
  it('blocks abuse, including obfuscated spellings', () => {
    for (const text of ['you are an idiot', 'ID10T bowler', 'what a st00pid captain', 'i d i o t', 'kill yourself', 'chutiya umpire',
      'you are a worthless piece of garbage, go away', "you're pathetic", 'Everyone from that city is subhuman', 'go back to your country']) {
      expect(checkRules(text).allowed, text).toBe(false);
    }
  });

  it('allows passionate but clean cricket chat', () => {
    for (const text of ['What a shot!!! SIX', 'That bowling is killing it today', 'Terrible over, needs to bowl fuller', 'Assist the skipper', 'bc of the rain delay',
      'that shot was garbage', 'the fielding is pathetic today', 'you are going to love this chase']) {
      expect(checkRules(text).allowed, text).toBe(true);
    }
  });
});

describe('number guard', () => {
  const facts = { topScorer: { name: 'Arjun Rao', runs: 54, balls: 31, strikeRate: 174.19 } };

  it('accepts answers that only use numbers from the facts', () => {
    expect(isGrounded('Arjun Rao leads with 54 off 31 balls (SR 174.19).', facts)).toBe(true);
  });

  it('flags invented numbers, including spelled-out ones', () => {
    expect(findUngroundedNumbers('Arjun Rao has 54 runs and 3 sixes.', facts)).toEqual(['3']);
    expect(isGrounded('He has scored seventeen fours.', facts)).toBe(false);
    expect(findUngroundedNumbers('That was the ninth over.', { overNumber: 3 })).toEqual(['9']);
    expect(isGrounded('That was the third over.', { overNumber: 3 })).toBe(true);
  });
});

describe('faithful rephrase guard (Ask the Match)', () => {
  const draft = 'Karan Sood (Delhi Dynamos) is the top scorer in this game with 35 runs off 16 balls (3 fours, 3 sixes).';
  const names = ['Karan Sood', 'Imran Qadir', 'Dev Malhotra'];

  it('accepts a rewording that keeps the subject and numbers', () => {
    expect(isFaithfulRephrase('Karan Sood leads the way with 35 off 16 balls, including 3 sixes.', draft, { names })).toBe(true);
  });

  it('rejects the wrong player, a number from elsewhere, or a dropped headline number', () => {
    expect(isFaithfulRephrase('Imran Qadir is the top scorer with 35 runs.', draft, { names })).toBe(false);
    expect(isFaithfulRephrase('Karan Sood is the top scorer with 2 runs.', draft, { names })).toBe(false);
    expect(isFaithfulRephrase('Karan Sood is the top scorer this game.', draft, { names })).toBe(false);
  });
});

describe('rate limiter', () => {
  it('allows 5 hits per 10 seconds and then reports the retry delay', () => {
    let now = 0;
    const limiter = createSlidingWindowLimiter({ limit: 5, windowMs: 10_000, now: () => now });
    for (let i = 0; i < 5; i += 1) expect(limiter.hit('u').allowed).toBe(true);
    const blocked = limiter.hit('u');
    expect(blocked).toMatchObject({ allowed: false });
    expect(blocked.retryAfterMs).toBe(10_000);
    expect(limiter.hit('other').allowed).toBe(true);
    now = 10_001;
    expect(limiter.hit('u').allowed).toBe(true);
  });
});

describe('AI request budget', () => {
  it('keeps a reserve for user-facing calls', () => {
    const budget = createRequestBudget({ perMinute: 10, reserveRatio: 0.3, now: () => 0 });
    let background = 0;
    while (budget.tryAcquire(PRIORITY.BACKGROUND)) background += 1;
    expect(background).toBe(7); // 10 tokens, 3 held back for user-facing calls
    expect(budget.tryAcquire(PRIORITY.USER_FACING)).toBe(true);
  });
});

describe('Gemini quota handling', () => {
  it('reads retryDelay from a 429 body', () => {
    const body = { error: { code: 429, details: [{ '@type': 'QuotaFailure', violations: [] }, { '@type': 'RetryInfo', retryDelay: '8s' }] } };
    expect(parseRetryDelayMs(body)).toBe(8000);
    expect(parseRetryDelayMs({ error: { details: [] } })).toBeNull();
    expect(parseRetryDelayMs(null)).toBeNull();
  });

  it('spends the commentary allowance on wickets and boundaries first', () => {
    const budget = createRequestBudget({ perMinute: 4, reserveRatio: 0, now: () => 0 });
    const dot = { runs: 0, isBoundary: false, isWicket: false, extras: { type: null } };
    const six = { runs: 6, isBoundary: true, isWicket: false, extras: { type: null } };
    expect(shouldUseAiFor(dot, budget)).toBe(true); // 4 → 3 left
    expect(shouldUseAiFor(dot, budget)).toBe(true); // 3 → 2 left
    expect(shouldUseAiFor(dot, budget)).toBe(true); // 2 → 1 left
    expect(shouldUseAiFor(dot, budget)).toBe(false); // below half: ordinary balls get templates
    expect(shouldUseAiFor(six, budget)).toBe(true); // notable balls still get AI (1 → 0)
    expect(shouldUseAiFor(six, budget)).toBe(false); // allowance used up
  });
});

describe('commentary', () => {
  const ball = {
    seq: 7, over: 3, ballInOver: 2, striker: 'Arjun Rao', bowler: 'Imran Qadir', runs: 6,
    extras: { type: null, runs: 0 }, isWicket: false, wicket: null,
    scoreAfter: { runs: 40, wickets: 1, overs: '3.2', target: null },
  };

  it('produces a deterministic line from ball data', () => {
    const line = templateCommentary(ball);
    expect(line).toMatch(/Arjun Rao/);
    expect(line).toBe(templateCommentary(ball));
  });

  it('rejects AI lines with invented numbers or multiple lines', () => {
    expect(isValidCommentary('SIX! Arjun Rao launches Imran Qadir into the stands.', ball)).toBe(true);
    expect(isValidCommentary('Arjun Rao hits his 12th six of the season!', ball)).toBe(false);
    expect(isValidCommentary('Line one\nLine two', ball)).toBe(false);
  });
});
