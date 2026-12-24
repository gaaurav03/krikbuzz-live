import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Pretend Gemini is configured and control exactly what it "says".
const fake = vi.hoisted(() => ({ text: '', json: null }));
vi.mock('../server/src/services/ai/geminiClient.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    isAiConfigured: () => true,
    generateText: vi.fn(async () => fake.text),
    generateJson: vi.fn(async () => fake.json),
  };
});

const { askMatch } = await import('../server/src/services/ai/askService.js');
const { generateCommentary } = await import('../server/src/services/ai/commentaryService.js');
const { moderateMessage } = await import('../server/src/services/ai/moderationService.js');
const { MatchSimulator } = await import('../server/src/services/simulator/matchSimulator.js');
const { createRng } = await import('../server/src/services/simulator/deliveryGenerator.js');
const { connectTestDb, createDemoMatch, disconnectTestDb } = await import('./helpers/testDb.js');

describe('AI guardrails with a (mocked) LLM', () => {
  beforeAll(async () => {
    await connectTestDb();
    await createDemoMatch(5);
    const simulator = new MatchSimulator({ matchId: 'demo', intervalMs: 1000, rng: createRng(77), useLease: false });
    for (let i = 0; i < 30; i += 1) await simulator.enqueueBowl();
  });
  afterAll(disconnectTestDb);
  beforeEach(() => {
    fake.text = '';
    fake.json = null;
  });

  it('discards an AI answer that invents a number and returns the grounded one', async () => {
    fake.text = 'The top scorer has smashed 999 runs with 42 sixes!';
    const result = await askMatch({ matchId: 'demo', question: 'Who is the top scorer?' });
    expect(result.source).toBe('rules');
    expect(result.answer).not.toContain('999');
    expect(result.grounded).toBe(true);
  });

  it('uses the AI phrasing when every number is in the facts', async () => {
    const grounded = await askMatch({ matchId: 'demo', question: 'What is the current run rate?' });
    fake.text = `They're scoring at ${grounded.facts.runRate} an over.`;
    const result = await askMatch({ matchId: 'demo', question: 'What is the current run rate?' });
    expect(result).toMatchObject({ source: 'gemini', grounded: true });
  });

  it('only lets the AI classifier pick intents from the fixed list', async () => {
    fake.json = { intent: 'invent_stats', player: null };
    const result = await askMatch({ matchId: 'demo', question: 'Give me something spicy' });
    expect(result.intent).toBe('unsupported');
  });

  it('rejects AI commentary with invented numbers and falls back to the template', async () => {
    const ball = {
      seq: 1, over: 0, ballInOver: 1, striker: 'Arjun Rao', bowler: 'Imran Qadir', runs: 4,
      extras: { type: null, runs: 0 }, isWicket: false, wicket: null,
      scoreAfter: { runs: 4, wickets: 0, overs: '0.1', target: null },
    };
    fake.text = 'Arjun Rao brings up his 30th career fifty with a four!';
    expect(await generateCommentary(ball)).toMatchObject({ source: 'template' });
    fake.text = 'Arjun Rao drives Imran Qadir through cover for four.';
    expect(await generateCommentary(ball)).toEqual({ text: 'Arjun Rao drives Imran Qadir through cover for four.', source: 'gemini' });
  });

  it('moderation: AI can block what rules miss, and AI failures are explicit', async () => {
    fake.json = { allowed: false, category: 'harassment', reason: 'Targets another fan' };
    expect(await moderateMessage('you should be ashamed to exist')).toMatchObject({ allowed: false, provider: 'gemini' });

    fake.json = { nonsense: true }; // malformed verdict → treated as AI failure
    expect(await moderateMessage('great over')).toMatchObject({ allowed: true, provider: 'rules', aiStatus: 'unavailable' });
  });
});
