import mongoose from 'mongoose';

const teamSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    name: { type: String, required: true },
    shortName: { type: String, required: true },
    color: { type: String, required: true },
    players: [{ name: String, role: String }],
  },
  { _id: false },
);

const matchSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    format: { type: String, default: 'T10' },
    venue: { type: String, default: '' },
    oversPerInnings: { type: Number, required: true },
    teams: { type: [teamSchema], validate: (teams) => teams.length === 2 },
    status: { type: String, enum: ['scheduled', 'live', 'completed'], default: 'live' },
    // Position of the live game; kept in sync by the simulator for cheap reads.
    game: { type: Number, default: 1 },
    innings: { type: Number, default: 1 },
    latestSeq: { type: Number, default: 0 },
    lastResult: { type: String, default: '' },
  },
  { timestamps: true },
);

export const Match = mongoose.models.Match || mongoose.model('Match', matchSchema);
