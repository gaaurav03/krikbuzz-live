import mongoose from 'mongoose';

const inningsSummarySchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    game: { type: Number, required: true },
    innings: { type: Number, required: true },
    battingTeam: { type: String, required: true },
    headline: { type: String, required: true },
    highlights: { type: [String], validate: (items) => items.length === 3 },
    facts: { type: mongoose.Schema.Types.Mixed, required: true },
    source: { type: String, required: true }, // 'gemini' | 'template'
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

inningsSummarySchema.index({ matchId: 1, game: 1, innings: 1 }, { unique: true });

export const InningsSummary =
  mongoose.models.InningsSummary || mongoose.model('InningsSummary', inningsSummarySchema);
