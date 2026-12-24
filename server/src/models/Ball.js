import mongoose from 'mongoose';

export const EXTRA_TYPES = Object.freeze(['wide', 'noball', 'bye', 'legbye']);

const batterSnapshotSchema = new mongoose.Schema(
  {
    name: String,
    runs: Number,
    balls: Number,
    fours: Number,
    sixes: Number,
    onStrike: Boolean,
  },
  { _id: false },
);

const ballSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    seq: { type: Number, required: true },
    game: { type: Number, required: true },
    innings: { type: Number, required: true },
    over: { type: Number, required: true }, // 0-based: completed overs when bowled
    ballInOver: { type: Number, required: true }, // legal balls in this over after this delivery
    legalBallNumber: { type: Number, required: true }, // legal balls in the innings after this delivery
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    striker: { type: String, required: true },
    nonStriker: { type: String, required: true },
    bowler: { type: String, required: true },
    runs: { type: Number, default: 0 }, // runs off the bat
    extras: {
      type: { type: String, enum: [...EXTRA_TYPES, null], default: null },
      runs: { type: Number, default: 0 },
    },
    totalRuns: { type: Number, required: true },
    isLegal: { type: Boolean, required: true },
    isBoundary: { type: Boolean, default: false },
    isWicket: { type: Boolean, default: false },
    wicket: {
      kind: { type: String, default: null },
      playerOut: { type: String, default: null },
      fielder: { type: String, default: null },
    },
    scoreAfter: {
      runs: Number,
      wickets: Number,
      legalBalls: Number,
      overs: String,
      runRate: Number,
      target: { type: Number, default: null },
      requiredRunRate: { type: Number, default: null },
    },
    batters: [batterSnapshotSchema],
    bowlerFigures: { name: String, overs: String, runs: Number, wickets: Number },
    endOfOver: { type: Boolean, default: false },
    endOfInnings: { type: Boolean, default: false },
    commentary: {
      text: { type: String, default: null },
      source: { type: String, default: null }, // 'gemini' | 'template'
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, game: 1, innings: 1, over: 1 });

export const Ball = mongoose.models.Ball || mongoose.model('Ball', ballSchema);
