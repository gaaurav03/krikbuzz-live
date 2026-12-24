import { Prediction, BUCKETS, PREDICTION_STATUS } from '../../models/Prediction.js';
import { Ball } from '../../models/Ball.js';
import { conflict } from '../../utils/httpError.js';
import { getMatchOrThrow } from '../match/matchService.js';
import { getLatestBall } from '../match/matchStatsService.js';
import { predictionLockState, predictionWindow, scorePrediction } from './predictionRules.js';
import { publish } from '../../websocket/broadcaster.js';

const SCORED_STATUSES = [PREDICTION_STATUS.EXACT, PREDICTION_STATUS.CLOSE, PREDICTION_STATUS.MISS];

function serializePrediction(prediction) {
  return {
    id: prediction._id.toString(),
    matchId: prediction.matchId,
    game: prediction.game,
    innings: prediction.innings,
    over: prediction.over,
    bucket: prediction.bucket,
    status: prediction.status,
    points: prediction.points,
    actualRuns: prediction.actualRuns,
    actualBucket: prediction.actualBucket,
    createdAt: prediction.createdAt,
  };
}

export async function submitPrediction({ matchId, userId, innings, over, bucket }) {
  const match = await getMatchOrThrow(matchId);
  const latest = await getLatestBall(matchId);
  const lock = predictionLockState(latest, { innings, over }, match.oversPerInnings);
  if (lock.locked) throw conflict('PREDICTION_LOCKED', lock.reason);

  try {
    const prediction = await Prediction.create({ matchId, userId, game: lock.game, innings, over, bucket });
    return serializePrediction(prediction);
  } catch (error) {
    if (error.code === 11000) throw conflict('PREDICTION_EXISTS', `You already predicted over ${over + 1} of innings ${innings}.`);
    throw error;
  }
}

export async function getWindow(matchId) {
  const match = await getMatchOrThrow(matchId);
  const latest = await getLatestBall(matchId);
  return { ...predictionWindow(latest, match.oversPerInnings), oversPerInnings: match.oversPerInnings, buckets: BUCKETS };
}

export async function listUserPredictions(matchId, userId, limit = 30) {
  await getMatchOrThrow(matchId);
  const predictions = await Prediction.find({ matchId, userId }).sort({ createdAt: -1 }).limit(limit).lean();
  return predictions.map(serializePrediction);
}

/**
 * Score every pending prediction for a completed over. Idempotent: only `pending`
 * predictions are touched, so running it twice never awards points twice.
 * Predictions created at or after the over's first delivery are voided (lock race guard).
 */
export async function scoreOver({ matchId, game, innings, over, runs }) {
  const firstBall = await Ball.findOne({ matchId, game, innings, over }, { createdAt: 1 }).sort({ seq: 1 }).lean();
  const base = { matchId, game, innings, over, status: PREDICTION_STATUS.PENDING };
  const scoredAt = new Date();

  let voided = 0;
  if (firstBall) {
    const result = await Prediction.updateMany(
      { ...base, createdAt: { $gte: firstBall.createdAt } },
      { $set: { status: PREDICTION_STATUS.VOID, points: 0, actualRuns: runs, scoredAt } },
    );
    voided = result.modifiedCount;
  }

  let scored = 0;
  for (const bucket of BUCKETS) {
    const { status, points, actualBucket } = scorePrediction(bucket, runs);
    const result = await Prediction.updateMany(
      { ...base, bucket },
      { $set: { status, points, actualRuns: runs, actualBucket, scoredAt } },
    );
    scored += result.modifiedCount;
  }
  return { scored, voided, actualBucket: scorePrediction(BUCKETS[0], runs).actualBucket };
}

/** An innings that ends mid-over (all out / target reached) can't settle the remaining overs. */
export async function voidPendingForInnings({ matchId, game, innings }) {
  const result = await Prediction.updateMany(
    { matchId, game, innings, status: PREDICTION_STATUS.PENDING },
    { $set: { status: PREDICTION_STATUS.VOID, points: 0, scoredAt: new Date() } },
  );
  return result.modifiedCount;
}

export async function getLeaderboard(matchId, limit = 25) {
  await getMatchOrThrow(matchId);
  const rows = await Prediction.aggregate([
    { $match: { matchId, status: { $in: SCORED_STATUSES } } },
    {
      $group: {
        _id: '$userId',
        points: { $sum: '$points' },
        correct: { $sum: { $cond: [{ $eq: ['$status', PREDICTION_STATUS.EXACT] }, 1, 0] } },
        close: { $sum: { $cond: [{ $eq: ['$status', PREDICTION_STATUS.CLOSE] }, 1, 0] } },
        predictions: { $sum: 1 },
        firstAt: { $min: '$createdAt' },
      },
    },
    { $sort: { points: -1, correct: -1, firstAt: 1 } },
    { $limit: limit },
    { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user', pipeline: [{ $project: { name: 1 } }] } },
  ]);
  return rows.map((row, index) => ({
    rank: index + 1,
    userId: row._id.toString(),
    name: row.user[0]?.name ?? 'Unknown fan',
    points: row.points,
    correct: row.correct,
    close: row.close,
    predictions: row.predictions,
  }));
}

/** Called by the simulator when an over completes: score, then push results to fans. */
export async function settleOver({ matchId, game, innings, over, runs }) {
  const result = await scoreOver({ matchId, game, innings, over, runs });
  publish(matchId, { type: 'over_complete', matchId, game, innings, over, runs, bucket: result.actualBucket });
  if (result.scored || result.voided) {
    publish(matchId, { type: 'leaderboard', matchId, leaderboard: await getLeaderboard(matchId) });
  }
  return result;
}

