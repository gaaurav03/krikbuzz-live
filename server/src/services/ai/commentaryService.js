import { env } from '../../config/env.js';
import { createRequestBudget, generateText, PRIORITY } from './geminiClient.js';
import { findUngroundedNumbers } from './numberGuard.js';

const SYSTEM_PROMPT = `You are a live cricket commentator for a mobile match centre.
Write exactly ONE vivid line (max 22 words) describing the delivery in the JSON you receive.
Rules:
- Use only facts present in the JSON. Never invent career stats, records, speeds, ages or history.
- Only mention numbers that appear in the JSON.
- Use the players' names exactly as given.
- No hashtags, no emojis, no quotes around the line.`;

const pick = (options, seed) => options[seed % options.length];

const commentaryBudget = createRequestBudget({ perMinute: env.gemini.commentaryPerMinute, reserveRatio: 0 });

/**
 * Spend the commentary allowance on the moments fans care about: wickets, boundaries and extras
 * always qualify; ordinary balls only use it while more than half of it is unused.
 */
export function shouldUseAiFor(ball, budget = commentaryBudget) {
  const notable = ball.isWicket || ball.isBoundary || Boolean(ball.extras?.type);
  if (!notable && budget.available() < budget.capacity / 2) return false;
  return budget.tryAcquire(PRIORITY.USER_FACING);
}

/** Deterministic one-line commentary built only from ball data. */
export function templateCommentary(ball) {
  const { striker, bowler, runs, extras, isWicket, wicket, seq } = ball;
  const at = `${ball.over}.${ball.ballInOver}`;

  if (isWicket) {
    const victim = wicket.playerOut;
    const lines = {
      bowled: [`Timber! ${bowler} knocks back ${victim}'s stumps.`, `${bowler} beats ${victim} all ends up and hits the stumps.`],
      caught: [`${victim} goes for it and is caught by ${wicket.fielder || 'the fielder'} off ${bowler}.`, `Taken! ${wicket.fielder || 'The fielder'} holds on and ${victim} has to go.`],
      lbw: [`Plumb! ${victim} is trapped in front by ${bowler}.`, `${bowler} raps ${victim} on the pads and the finger goes up.`],
      stumped: [`Quick hands behind the stumps — ${victim} is stumped off ${bowler}.`],
      'run out': [`Mix-up in the middle and ${victim} is run out!`, `Direct hit! ${victim} is short of the crease.`],
    };
    return pick(lines[wicket.kind] || [`${victim} is out!`], seq);
  }
  if (extras?.type === 'wide') {
    return extras.runs > 1
      ? `${bowler} sprays it wide and it races away — ${extras.runs} wides added.`
      : pick([`Wide from ${bowler}, drifting down the leg side.`, `${bowler} strays too wide; the umpire stretches the arms.`], seq);
  }
  if (extras?.type === 'noball') {
    return runs > 0
      ? `No-ball from ${bowler}, and ${striker} cashes in for ${runs} off the free swing.`
      : `${bowler} oversteps — no-ball called.`;
  }
  if (extras?.type === 'bye' || extras?.type === 'legbye') {
    const label = extras.type === 'bye' ? 'bye' : 'leg bye';
    return `${extras.runs} ${label}${extras.runs > 1 ? 's' : ''} as the ball sneaks past ${striker}.`;
  }
  if (runs === 6) {
    return pick([`SIX! ${striker} launches ${bowler} high into the stands.`, `${striker} clears the ropes with ease — maximum!`, `Into orbit! ${striker} deposits ${bowler} over long-on for six.`], seq);
  }
  if (runs === 4) {
    return pick([`FOUR! ${striker} threads the gap and it races to the rope.`, `Cracking shot from ${striker}, four through the covers.`, `${striker} times it sweetly off ${bowler} — boundary.`], seq);
  }
  if (runs === 0) {
    return pick([`Dot ball. ${bowler} keeps ${striker} quiet at ${at}.`, `${striker} defends solidly back to ${bowler}.`, `Beaten! ${bowler} squares ${striker} up.`], seq);
  }
  const ran = runs === 1 ? 'a single' : `${runs} runs`;
  return pick([`${striker} works ${bowler} away for ${ran}.`, `Good running — ${striker} picks up ${ran}.`, `${striker} nudges it into the gap for ${ran}.`], seq);
}

function promptFacts(ball) {
  return {
    over: `${ball.over}.${ball.ballInOver}`,
    batter: ball.striker,
    bowler: ball.bowler,
    runsOffBat: ball.runs,
    extras: ball.extras?.type ? ball.extras : null,
    wicket: ball.isWicket ? ball.wicket : null,
    teamScore: `${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}`,
    overs: ball.scoreAfter.overs,
    target: ball.scoreAfter.target,
  };
}

/** Accept the AI line only if it is one short line whose numbers all come from the ball data. */
export function isValidCommentary(text, ball) {
  if (!text || text.includes('\n') || text.length > 180) return false;
  return findUngroundedNumbers(text, [promptFacts(ball), ball.striker, ball.bowler], ['1']).length === 0;
}

/** Returns { text, source }. Never throws. */
export async function generateCommentary(ball, { allowAi = true } = {}) {
  if (allowAi && shouldUseAiFor(ball)) {
    try {
      const text = (
        await generateText({
          system: SYSTEM_PROMPT,
          prompt: JSON.stringify(promptFacts(ball)),
          temperature: 0.8,
          maxOutputTokens: 60,
          priority: PRIORITY.BACKGROUND,
          timeoutMs: 4000,
        })
      ).replace(/^["']|["']$/g, '');
      if (isValidCommentary(text, ball)) return { text, source: 'gemini' };
    } catch {
      // Fall through to the deterministic line; failures are expected under quota limits.
    }
  }
  return { text: templateCommentary(ball), source: 'template' };
}
