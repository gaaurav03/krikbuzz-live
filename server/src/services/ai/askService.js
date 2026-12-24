import { generateJson, generateText, isAiConfigured, PRIORITY } from './geminiClient.js';
import { isFaithfulRephrase } from './numberGuard.js';
import { getMatchOrThrow } from '../match/matchService.js';
import * as stats from '../match/matchStatsService.js';

/**
 * Ask the Match = retrieval first, language second.
 *   1. route the question to a known intent (regex, then an AI classifier restricted to INTENTS)
 *   2. compute facts with MongoDB queries/aggregations
 *   3. let Gemini phrase the facts, then reject any answer containing numbers not in the facts
 * Anything outside the supported intents is refused rather than guessed.
 */

export const INTENTS = Object.freeze([
  'top_scorer', 'top_wicket_taker', 'most_sixes', 'most_fours', 'best_strike_rate', 'score', 'run_rate', 'target',
  'boundaries', 'extras', 'last_over', 'current_batters', 'current_bowler', 'player_stats', 'last_result',
]);

export const CANNOT_ANSWER =
  "I can't determine that from the available match data. Try asking about scores, run rate, top scorers, wickets, boundaries, extras or the last over.";

const UNSUPPORTED_PATTERNS = [
  /\bwho will\b|\bwill (they|he|it|we)\b|\bgoing to win\b|\bpredict|\bforecast|\bodds\b|\bbet/,
  /\bcareer\b|\baverage\b|\brecord\b|\branking|\bipl\b|\bworld cup\b|\bhistory\b|\blast season\b|\bage\b|\bsalary\b|\bweather\b|\bpitch report\b/,
];

const INTENT_PATTERNS = [
  ['most_sixes', /\bmost sixes\b|\bmost 6s\b|\bmost maximums\b/],
  ['most_fours', /\bmost fours\b|\bmost 4s\b/],
  ['top_wicket_taker', /\bwickets? taker|\bmost wickets\b|\bbest bowl|\btop bowler\b|\bleading bowler\b|\btaken the most\b/],
  ['best_strike_rate', /\b(best|highest|top) strike ?rate\b|\bstrike ?rate\b|\bbest pace\b|\bfastest (scorer|batter|batsman)\b|\bscoring (the )?fastest\b|\bquickest\b/],
  ['top_scorer', /\btop[- ]?scor|\bhighest scor|\bmost runs\b|\bleading run|\bbest bat/],
  ['last_over', /\b(previous|last|that) over\b|\bover just (finished|gone)\b/],
  ['run_rate', /\brun ?rate\b|\brpo\b|\bscoring rate\b|\basking rate\b|\brrr\b|\bcrr\b/],
  ['target', /\btarget\b|\bchas(e|ing)\b|\bhow many (runs )?(do|does) .* need\b|\bneed to win\b|\bruns needed\b/],
  ['boundaries', /\bboundar|\bhow many (fours|sixes|4s|6s)\b|\bfours and sixes\b/],
  ['extras', /\bextras\b|\bwides?\b|\bno[- ]?balls?\b|\bbyes\b|\bleg[- ]?byes\b/],
  ['current_bowler', /\bwho('s| is) bowling\b|\bcurrent bowler\b|\bbowling now\b/],
  ['current_batters', /\bwho('s| is| are) batting\b|\bat the crease\b|\bon strike\b|\bcurrent batters?\b|\bbatting now\b/],
  ['last_result', /\bwho won\b|\blast (game|match) result\b|\bresult of the last\b/],
  ['score', /\bscore\b|\bhow many runs\b|\bhow many wickets\b|\bwickets (down|fallen)\b|\btotal\b|\bwhat'?s the situation\b/],
];

function detectInningsScope(question, latestInnings) {
  if (/\b(first|1st) innings\b/.test(question)) return 1;
  if (/\b(second|2nd) innings\b/.test(question)) return 2;
  if (/\b(this|current) innings\b/.test(question)) return latestInnings;
  return null;
}

function findPlayer(question, roster) {
  const lower = question.toLowerCase();
  const full = roster.find((name) => lower.includes(name.toLowerCase()));
  if (full) return full;
  const tokens = new Set(lower.match(/[a-z]+/g) || []);
  const partial = roster.filter((name) => name.toLowerCase().split(' ').some((part) => part.length > 2 && tokens.has(part)));
  return partial.length === 1 ? partial[0] : null;
}

const COMMON_CAPITALISED = new Set(['Who', 'What', 'How', 'Which', 'When', 'Is', 'Are', 'Has', 'Have', 'Did', 'Does', 'Can', 'Tell', 'Give', 'The', 'In', 'Of', 'I', 'Show', 'Please', 'Hey', 'Krikbuzz']);

/** Capitalised words that look like a person we don't know about ("How many runs has Virat Kohli scored?"). */
function mentionsUnknownPerson(question, roster, teamWords) {
  const known = new Set([...roster.flatMap((name) => name.split(' ')), ...teamWords]);
  const words = question.match(/\b[A-Z][a-z]+\b/g) || [];
  return words.some((word) => !COMMON_CAPITALISED.has(word) && !known.has(word));
}

async function classifyWithAi(question, roster) {
  const result = await generateJson({
    system: `Classify a cricket fan's question about ONE live match into exactly one intent from this list:
${INTENTS.join(', ')}, unsupported.
Use "unsupported" for predictions, opinions, history, careers, anything not answerable from this match's ball-by-ball data,
or any player not in the roster. Roster: ${roster.join(', ')}.
Reply as JSON: {"intent": string, "player": string|null, "innings": 1|2|null}`,
    prompt: question,
    temperature: 0,
    maxOutputTokens: 60,
    priority: PRIORITY.USER_FACING,
    timeoutMs: 4000,
  });
  const intent = INTENTS.includes(result?.intent) ? result.intent : 'unsupported';
  const player = roster.includes(result?.player) ? result.player : null;
  if (intent === 'player_stats' && !player) return { intent: 'unsupported' };
  return { intent, player, innings: [1, 2].includes(result?.innings) ? result.innings : null };
}

export async function routeQuestion(question, { roster, teamWords, latestInnings }) {
  const lower = question.toLowerCase();
  if (UNSUPPORTED_PATTERNS.some((pattern) => pattern.test(lower))) return { intent: 'unsupported', router: 'rules' };

  const innings = detectInningsScope(lower, latestInnings);
  const player = findPlayer(question, roster);
  const match = INTENT_PATTERNS.find(([, pattern]) => pattern.test(lower));

  if (player && (!match || ['score', 'boundaries', 'most_sixes', 'most_fours', 'best_strike_rate', 'top_scorer'].includes(match[0]))) {
    return { intent: 'player_stats', player, innings, router: 'rules' };
  }
  if (match) {
    if (!player && mentionsUnknownPerson(question, roster, teamWords) && !['last_over', 'run_rate', 'target', 'extras', 'last_result'].includes(match[0])) {
      return { intent: 'unsupported', router: 'rules' };
    }
    return { intent: match[0], innings, router: 'rules' };
  }
  if (isAiConfigured()) {
    try {
      return { ...(await classifyWithAi(question, roster)), router: 'gemini' };
    } catch {
      // Classifier unavailable → refuse rather than guess.
    }
  }
  return { intent: 'unsupported', router: 'rules' };
}

const plural = (count, singular, pluralForm = `${singular}s`) => `${count} ${count === 1 ? singular : pluralForm}`;
const inningsLabel = (innings) => (innings ? ` in innings ${innings}` : ' in this game');

/** Build { facts, answer } for an intent. `answer` is the deterministic, fully grounded wording. */
export async function buildFacts(intent, { match, latest, innings, player }) {
  const { matchId } = match;
  const game = latest.game;
  const scope = { game, innings };
  const teamName = (code) => match.teams.find((team) => team.code === code)?.name ?? code;
  const score = latest.scoreAfter;

  switch (intent) {
    case 'top_scorer': {
      const [top, ...rest] = await stats.getBattingStats(matchId, scope, { limit: 3 });
      if (!top || top.balls === 0) return null;
      const tied = rest.filter((row) => row.runs === top.runs);
      if (tied.length) {
        const names = [top, ...tied].map((row) => row.name);
        return {
          facts: { scope, topScorer: top, tiedWith: tied },
          answer: `${names.slice(0, -1).join(', ')} and ${names.at(-1)} are the joint top scorers${inningsLabel(innings)} with ${top.runs} runs each.`,
        };
      }
      return {
        facts: { scope, topScorer: top, nextBest: rest },
        answer: `${top.name} (${teamName(top.team)}) is the top scorer${inningsLabel(innings)} with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes).`,
      };
    }
    case 'most_sixes':
    case 'most_fours': {
      const kind = intent === 'most_sixes' ? 'sixes' : 'fours';
      const [top] = await stats.getBattingStats(matchId, scope, { limit: 1, sortBy: kind });
      if (!top || top[kind] === 0) return { facts: { scope, [kind]: 0 }, answer: `No ${kind} have been hit${inningsLabel(innings)} yet.` };
      return { facts: { scope, leader: top }, answer: `${top.name} has hit the most ${kind}${inningsLabel(innings)}: ${top[kind]}.` };
    }
    case 'best_strike_rate': {
      const minBalls = 6;
      const [top, ...rest] = await stats.getBattingStats(matchId, scope, { limit: 3, sortBy: 'strikeRate', minBalls });
      if (!top) return { facts: { scope, minBalls, leader: null }, answer: `No batter has faced ${minBalls} balls${inningsLabel(innings)} yet, so there is no meaningful strike rate.` };
      return {
        facts: { scope, minBalls, leader: top, nextBest: rest },
        answer: `${top.name} has the best strike rate${inningsLabel(innings)} (min ${minBalls} balls): ${top.strikeRate}, with ${top.runs} runs off ${top.balls} balls.`,
      };
    }
    case 'top_wicket_taker': {
      const [top, ...rest] = await stats.getBowlingStats(matchId, scope, { limit: 3 });
      if (!top || top.wickets === 0) return { facts: { scope, wickets: 0 }, answer: `No bowler has taken a wicket${inningsLabel(innings)} yet.` };
      return {
        facts: { scope, topWicketTaker: top, nextBest: rest },
        answer: `${top.name} (${teamName(top.team)}) leads the wicket-takers${inningsLabel(innings)} with ${plural(top.wickets, 'wicket')} for ${top.runsConceded} runs in ${top.overs} overs.`,
      };
    }
    case 'score': {
      const innScores = await stats.getInningsScores(matchId, game);
      const facts = { battingTeam: teamName(latest.battingTeam), innings: latest.innings, score, inningsScores: innScores };
      const chase = score.target ? ` They need ${Math.max(score.target - score.runs, 0)} more to reach the target of ${score.target}.` : '';
      return { facts, answer: `${teamName(latest.battingTeam)} are ${score.runs}/${score.wickets} after ${score.overs} overs in innings ${latest.innings}.${chase}` };
    }
    case 'run_rate': {
      const facts = { battingTeam: teamName(latest.battingTeam), innings: latest.innings, runRate: score.runRate, requiredRunRate: score.requiredRunRate, runs: score.runs, overs: score.overs };
      const required = score.requiredRunRate !== null && score.requiredRunRate !== undefined ? ` The required run rate is ${score.requiredRunRate}.` : '';
      return { facts, answer: `The current run rate is ${score.runRate} (${score.runs} runs in ${score.overs} overs).${required}` };
    }
    case 'target': {
      if (!score.target) {
        return { facts: { innings: latest.innings, target: null }, answer: `There is no target yet — ${teamName(latest.battingTeam)} are batting first in innings ${latest.innings}.` };
      }
      const runsNeeded = Math.max(score.target - score.runs, 0);
      const ballsLeft = match.oversPerInnings * 6 - score.legalBalls;
      return {
        facts: { target: score.target, runs: score.runs, runsNeeded, ballsLeft, requiredRunRate: score.requiredRunRate },
        answer: `${teamName(latest.battingTeam)} need ${runsNeeded} runs from ${ballsLeft} balls to reach the target of ${score.target}.`,
      };
    }
    case 'boundaries': {
      const counts = await stats.getBoundaryCounts(matchId, scope);
      return { facts: { scope, ...counts }, answer: `There have been ${counts.total} boundaries${inningsLabel(innings)}: ${plural(counts.fours, 'four')} and ${plural(counts.sixes, 'six', 'sixes')}.` };
    }
    case 'extras': {
      const extras = await stats.getExtrasBreakdown(matchId, scope);
      return {
        facts: { scope, ...extras },
        answer: `${extras.total} extras${inningsLabel(innings)}: ${extras.wide} wides, ${extras.noball} no-balls, ${extras.bye} byes and ${extras.legbye} leg byes.`,
      };
    }
    case 'last_over': {
      const over = await stats.getLastCompletedOver(matchId);
      if (!over) return null;
      const wickets = over.wickets ? ` and ${plural(over.wickets, 'wicket')}` : '';
      return {
        facts: over,
        answer: `Over ${over.overNumber} (innings ${over.innings}) from ${over.bowler} went for ${over.runs} runs${wickets}: ${over.deliveries.join(' ')}.`,
      };
    }
    case 'current_batters': {
      const [a, b] = latest.batters;
      if (!a) return null;
      const line = (batter) => `${batter.name} ${batter.runs} (${batter.balls})${batter.onStrike ? ' on strike' : ''}`;
      return { facts: { batters: latest.batters }, answer: `At the crease: ${line(a)}${b ? ` and ${line(b)}` : ''}.` };
    }
    case 'current_bowler': {
      const bowler = latest.bowlerFigures;
      return { facts: { bowler }, answer: `${bowler.name} is bowling, with figures of ${bowler.wickets}/${bowler.runs} from ${bowler.overs} overs.` };
    }
    case 'player_stats': {
      const playerStats = await stats.getPlayerStats(matchId, game, player);
      const parts = [];
      if (playerStats.batting) {
        const { runs, balls, fours, sixes } = playerStats.batting;
        const status = playerStats.dismissal ? `out (${playerStats.dismissal.kind}, bowled by ${playerStats.dismissal.bowler})` : 'not out';
        const strikeRate = balls ? Math.round((runs / balls) * 10000) / 100 : 0;
        playerStats.batting.strikeRate = strikeRate;
        parts.push(`${player} has ${runs} runs off ${balls} balls (strike rate ${strikeRate}) with ${plural(fours, 'four')} and ${plural(sixes, 'six', 'sixes')}, ${status}`);
      }
      if (playerStats.bowling) {
        const { wickets, runsConceded, overs } = playerStats.bowling;
        parts.push(`${playerStats.batting ? 'and has' : `${player} has`} bowling figures of ${wickets}/${runsConceded} in ${overs} overs`);
      }
      if (!parts.length) return { facts: playerStats, answer: `${player} hasn't batted or bowled in this game yet.` };
      return { facts: playerStats, answer: `${parts.join(' ')}.` };
    }
    case 'last_result': {
      if (!match.lastResult) return { facts: { lastResult: null }, answer: 'No game has finished yet in this session, so there is no result to report.' };
      return { facts: { lastResult: match.lastResult }, answer: `Last game: ${match.lastResult}.` };
    }
    default:
      return null;
  }
}

const PHRASING_SYSTEM = `You are "Ask the Match", a cricket assistant inside a live match centre.
Answer the fan's question in at most 2 short sentences using ONLY the FACTS JSON.
- Never add numbers, names or claims that are not in FACTS.
- If FACTS do not answer the question, reply exactly: "${CANNOT_ANSWER}"
- No markdown.`;

async function phraseWithAi(question, facts, draft) {
  const text = await generateText({
    system: PHRASING_SYSTEM,
    prompt: `QUESTION: ${question}\nFACTS: ${JSON.stringify(facts)}\nDRAFT ANSWER (accurate, you may rephrase): ${draft}`,
    temperature: 0.3,
    maxOutputTokens: 120,
    priority: PRIORITY.USER_FACING,
    timeoutMs: 5000,
  });
  return text.replace(/\s+/g, ' ').trim();
}

export async function askMatch({ matchId, question }) {
  const match = await getMatchOrThrow(matchId);
  const latest = await stats.getLatestBall(matchId);
  if (!latest) return { answer: 'The match has not started yet, so there is no data to answer from.', intent: 'no_data', grounded: false, source: 'rules', facts: null };

  const roster = match.teams.flatMap((team) => team.players.map((p) => p.name));
  const teamWords = match.teams.flatMap((team) => [...team.name.split(' '), team.code, team.shortName]);
  const route = await routeQuestion(question, { roster, teamWords, latestInnings: latest.innings });

  if (route.intent === 'unsupported') {
    return { answer: CANNOT_ANSWER, intent: 'unsupported', grounded: false, source: route.router, facts: null };
  }

  const result = await buildFacts(route.intent, { match, latest, innings: route.innings ?? null, player: route.player });
  if (!result) return { answer: CANNOT_ANSWER, intent: route.intent, grounded: false, source: 'rules', facts: null };

  const allowedNumbers = [latest.game, latest.innings];
  if (isAiConfigured()) {
    try {
      const phrased = await phraseWithAi(question, result.facts, result.answer);
      if (phrased === CANNOT_ANSWER) return { answer: CANNOT_ANSWER, intent: route.intent, grounded: false, source: 'gemini', facts: result.facts };
      if (phrased.length <= 400 && isFaithfulRephrase(phrased, result.answer, { names: roster, allowed: allowedNumbers })) {
        return { answer: phrased, intent: route.intent, grounded: true, source: 'gemini', facts: result.facts };
      }
    } catch {
      // Fall through to the deterministic answer.
    }
  }
  return { answer: result.answer, intent: route.intent, grounded: true, source: 'rules', facts: result.facts };
}
