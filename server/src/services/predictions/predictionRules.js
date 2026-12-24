import { BUCKETS } from '../../models/Prediction.js';

export const POINTS = Object.freeze({ EXACT: 10, ADJACENT: 3, MISS: 0 });

export function bucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/** 10 for the right bucket, 3 for the neighbouring bucket, 0 otherwise. */
export function scorePrediction(predictedBucket, actualRuns) {
  const actualBucket = bucketForRuns(actualRuns);
  const distance = Math.abs(BUCKETS.indexOf(predictedBucket) - BUCKETS.indexOf(actualBucket));
  if (distance === 0) return { status: 'exact', points: POINTS.EXACT, actualBucket };
  if (distance === 1) return { status: 'close', points: POINTS.ADJACENT, actualBucket };
  return { status: 'miss', points: POINTS.MISS, actualBucket };
}

/**
 * Where the live game is, derived from the latest stored ball:
 *   { game, innings, startedOver } — `startedOver` is the highest over index already started
 *   in `innings` (-1 when that innings has not started yet).
 */
export function livePosition(latestBall) {
  if (!latestBall) return { game: 1, innings: 1, startedOver: -1 };
  if (latestBall.endOfInnings) {
    return latestBall.innings >= 2
      ? { game: latestBall.game + 1, innings: 1, startedOver: -1 }
      : { game: latestBall.game, innings: 2, startedOver: -1 };
  }
  return { game: latestBall.game, innings: latestBall.innings, startedOver: latestBall.over };
}

/**
 * Decide whether a prediction for (innings, over) is still open.
 * An over is locked as soon as any delivery of it (or anything after it) exists.
 */
export function predictionLockState(latestBall, { innings, over }, oversPerInnings) {
  const position = livePosition(latestBall);
  if (over < 0 || over >= oversPerInnings) {
    return { ...position, locked: true, reason: `Over must be between 0 and ${oversPerInnings - 1}.` };
  }
  if (innings < position.innings) {
    return { ...position, locked: true, reason: `Innings ${innings} is already over.` };
  }
  if (innings === position.innings && over <= position.startedOver) {
    return { ...position, locked: true, reason: `Predictions for over ${over + 1} are locked — it has already started.` };
  }
  return { ...position, locked: false, reason: null };
}

/** The over fans should be predicting right now. */
export function predictionWindow(latestBall, oversPerInnings) {
  const position = livePosition(latestBall);
  const nextOver = position.startedOver + 1;
  if (nextOver < oversPerInnings) {
    return { game: position.game, innings: position.innings, currentOver: position.startedOver, nextOver, open: true };
  }
  if (position.innings === 1) {
    return { game: position.game, innings: 2, currentOver: position.startedOver, nextOver: 0, open: true };
  }
  return { game: position.game, innings: position.innings, currentOver: position.startedOver, nextOver: null, open: false };
}
