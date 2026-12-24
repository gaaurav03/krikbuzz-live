import mongoose from 'mongoose';

export const BUCKETS = Object.freeze(['0-5', '6-10', '11+']);
export const PREDICTION_STATUS = Object.freeze({
  PENDING: 'pending',
  EXACT: 'exact',
  CLOSE: 'close',
  MISS: 'miss',
  VOID: 'void',
});

const predictionSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    game: { type: Number, required: true },
    innings: { type: Number, required: true },
    over: { type: Number, required: true },
    bucket: { type: String, enum: BUCKETS, required: true },
    status: { type: String, enum: Object.values(PREDICTION_STATUS), default: PREDICTION_STATUS.PENDING },
    points: { type: Number, default: null },
    actualRuns: { type: Number, default: null },
    actualBucket: { type: String, default: null },
    scoredAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// One prediction per fan per over — enforced by the database, not just the UI.
predictionSchema.index({ matchId: 1, userId: 1, game: 1, innings: 1, over: 1 }, { unique: true });
predictionSchema.index({ matchId: 1, game: 1, innings: 1, over: 1, status: 1 });
predictionSchema.index({ matchId: 1, status: 1, userId: 1 });

export const Prediction = mongoose.models.Prediction || mongoose.model('Prediction', predictionSchema);
