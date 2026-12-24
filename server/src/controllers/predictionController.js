import * as predictionService from '../services/predictions/predictionService.js';

export async function createPrediction(req, res) {
  const prediction = await predictionService.submitPrediction({
    matchId: req.validated.params.id,
    userId: req.user.id,
    ...req.validated.body,
  });
  res.status(201).json({ prediction });
}

export async function listMyPredictions(req, res) {
  res.json({ predictions: await predictionService.listUserPredictions(req.validated.params.id, req.user.id) });
}

export async function getWindow(req, res) {
  res.json(await predictionService.getWindow(req.validated.params.id));
}

export async function getLeaderboard(req, res) {
  res.json({ leaderboard: await predictionService.getLeaderboard(req.validated.params.id) });
}
