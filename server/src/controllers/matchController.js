import * as matchService from '../services/match/matchService.js';

export async function listMatches(req, res) {
  res.json({ matches: await matchService.listMatches() });
}

export async function getMatch(req, res) {
  res.json({ match: await matchService.getMatchSnapshot(req.validated.params.id) });
}

export async function getBalls(req, res) {
  const { since, limit } = req.validated.query;
  res.json({ balls: await matchService.getBallsSince(req.validated.params.id, since, limit) });
}

export async function getSummaries(req, res) {
  res.json({ summaries: await matchService.getSummaries(req.validated.params.id) });
}
