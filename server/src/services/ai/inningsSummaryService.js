import { InningsSummary } from '../../models/InningsSummary.js';
import * as stats from '../match/matchStatsService.js';
import { generateJson, isAiConfigured, PRIORITY } from './geminiClient.js';
import { isGrounded } from './numberGuard.js';

async function collectFacts(matchId, { game, innings }) {
  const scope = { game, innings };
  const [batters, bowlers, boundaries, extras, biggestOver, scores] = await Promise.all([
    stats.getBattingStats(matchId, scope, { limit: 2 }),
    stats.getBowlingStats(matchId, scope, { limit: 2 }),
    stats.getBoundaryCounts(matchId, scope),
    stats.getExtrasBreakdown(matchId, scope),
    stats.getBiggestOver(matchId, scope),
    stats.getInningsScores(matchId, game),
  ]);
  const final = scores.find((row) => row.innings === innings);
  return { innings, finalScore: final?.score, topBatters: batters, topBowlers: bowlers, boundaries, extrasTotal: extras.total, biggestOver };
}

function templateSummary(facts, teamName) {
  const { finalScore, topBatters, topBowlers, boundaries, biggestOver } = facts;
  const [bat] = topBatters;
  const [bowl] = topBowlers;
  return {
    headline: `${teamName} finish on ${finalScore.runs}/${finalScore.wickets} in ${finalScore.overs} overs`,
    highlights: [
      bat ? `${bat.name} top-scored with ${bat.runs} off ${bat.balls} balls.` : `${teamName} batted through without a standout score.`,
      bowl && bowl.wickets > 0 ? `${bowl.name} led the attack with ${bowl.wickets}/${bowl.runsConceded} in ${bowl.overs} overs.` : 'The bowlers struggled to break through.',
      biggestOver
        ? `Over ${biggestOver.overNumber} from ${biggestOver.bowler} cost ${biggestOver.runs} runs; ${boundaries.fours} fours and ${boundaries.sixes} sixes in total.`
        : `${boundaries.fours} fours and ${boundaries.sixes} sixes in the innings.`,
    ],
  };
}

async function aiSummary(facts, teamName) {
  const result = await generateJson({
    system: `Write an innings summary for a cricket app using ONLY the FACTS JSON.
Return JSON: {"headline": string (max 12 words), "highlights": [3 strings, each max 22 words]}.
Do not use any number that is not in FACTS. No emojis.`,
    prompt: `TEAM: ${teamName}\nFACTS: ${JSON.stringify(facts)}`,
    temperature: 0.6,
    maxOutputTokens: 220,
    priority: PRIORITY.BACKGROUND,
    timeoutMs: 6000,
  });
  const highlights = Array.isArray(result?.highlights) ? result.highlights.slice(0, 3).map(String) : [];
  const headline = String(result?.headline || '');
  const text = [headline, ...highlights].join(' ');
  if (highlights.length !== 3 || !headline || !isGrounded(text, [facts, teamName], [facts.innings, 3])) return null;
  return { headline, highlights };
}

/** Build, store and return the summary for a finished innings. Safe to call twice (unique index). */
export async function createInningsSummary({ matchId, game, innings, battingTeam, teamName }) {
  const existing = await InningsSummary.findOne({ matchId, game, innings }).lean();
  if (existing) return existing;

  const facts = await collectFacts(matchId, { game, innings });
  if (!facts.finalScore) return null;

  let content = null;
  let source = 'template';
  if (isAiConfigured()) {
    content = await aiSummary(facts, teamName).catch(() => null);
    if (content) source = 'gemini';
  }
  content ||= templateSummary(facts, teamName);

  try {
    const summary = await InningsSummary.create({ matchId, game, innings, battingTeam, ...content, facts, source });
    return summary.toObject();
  } catch (error) {
    if (error.code === 11000) return InningsSummary.findOne({ matchId, game, innings }).lean();
    throw error;
  }
}
