import { Ball } from '../../models/Ball.js';
import { Match } from '../../models/Match.js';
import { InningsSummary } from '../../models/InningsSummary.js';
import { demoMatchDocument, DEMO_MATCH_ID } from '../../config/demoMatch.js';
import { notFound } from '../../utils/httpError.js';
import { serializeBall, toBallMessage } from './ballSerializer.js';
import { getLatestBall, getRecentOvers, getInningsScores } from './matchStatsService.js';

const MAX_BALLS_PER_REQUEST = 5000;

export async function ensureDemoMatch(oversPerInnings) {
  const existing = await Match.findOne({ matchId: DEMO_MATCH_ID });
  if (existing) return existing;
  return Match.create(demoMatchDocument(oversPerInnings));
}

export async function findMatch(matchId) {
  return Match.findOne({ matchId }).lean();
}

export async function getMatchOrThrow(matchId) {
  const match = await findMatch(matchId);
  if (!match) throw notFound(`Match "${matchId}" does not exist.`);
  return match;
}

/** Used by the WebSocket server to validate a match and find the live edge. */
export async function lookupMatchForSocket(matchId) {
  const match = await findMatch(matchId);
  if (!match) return null;
  const latest = await Ball.findOne({ matchId }, { seq: 1 }).sort({ seq: -1 }).lean();
  return { matchId, latestSeq: latest?.seq ?? 0 };
}

function teamSummary(team) {
  return { code: team.code, name: team.name, shortName: team.shortName, color: team.color };
}

export async function listMatches() {
  const matches = await Match.find().sort({ createdAt: 1 }).lean();
  return Promise.all(
    matches.map(async (match) => {
      const latest = await getLatestBall(match.matchId);
      return {
        id: match.matchId,
        title: match.title,
        format: match.format,
        venue: match.venue,
        status: match.status,
        teams: match.teams.map(teamSummary),
        game: latest?.game ?? 1,
        innings: latest?.innings ?? 1,
        battingTeam: latest?.battingTeam ?? null,
        score: latest?.scoreAfter ?? null,
        latestSeq: latest?.seq ?? 0,
      };
    }),
  );
}

export async function getMatchSnapshot(matchId) {
  const match = await getMatchOrThrow(matchId);
  const latest = await getLatestBall(matchId);
  const game = latest?.game ?? 1;

  const [recentOvers, inningsScores, latestSummary] = await Promise.all([
    latest ? getRecentOvers(matchId, { game, innings: latest.innings, currentOver: latest.over }) : [],
    latest ? getInningsScores(matchId, game) : [],
    InningsSummary.findOne({ matchId }).sort({ createdAt: -1 }).lean(),
  ]);

  return {
    id: match.matchId,
    title: match.title,
    format: match.format,
    venue: match.venue,
    status: match.status,
    oversPerInnings: match.oversPerInnings,
    teams: match.teams.map((team) => ({ ...teamSummary(team), players: team.players.map((p) => p.name) })),
    game,
    innings: latest?.innings ?? 1,
    lastResult: match.lastResult,
    latestSeq: latest?.seq ?? 0,
    latestBall: latest ? serializeBall(latest) : null,
    recentOvers,
    inningsScores,
    latestSummary: latestSummary ? serializeSummary(latestSummary) : null,
  };
}

export async function fetchBallDocsAfter(matchId, since, limit) {
  const query = Ball.find({ matchId, seq: { $gt: since } }).sort({ seq: 1 });
  if (limit) query.limit(limit);
  return query.lean();
}

export async function getBallsSince(matchId, since = 0, limit) {
  await getMatchOrThrow(matchId);
  const docs = await fetchBallDocsAfter(matchId, since, limit ? Math.min(limit, MAX_BALLS_PER_REQUEST) : undefined);
  return docs.map(toBallMessage);
}

export function serializeSummary(summary) {
  return {
    id: summary._id.toString(),
    matchId: summary.matchId,
    game: summary.game,
    innings: summary.innings,
    battingTeam: summary.battingTeam,
    headline: summary.headline,
    highlights: summary.highlights,
    source: summary.source,
    createdAt: summary.createdAt,
  };
}

export async function getSummaries(matchId, limit = 10) {
  await getMatchOrThrow(matchId);
  const summaries = await InningsSummary.find({ matchId }).sort({ createdAt: -1 }).limit(limit).lean();
  return summaries.map(serializeSummary);
}
