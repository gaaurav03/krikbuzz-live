import mongoose from 'mongoose';

// Lease used to guarantee a single simulator writer per match across processes.
const lockSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  owner: { type: String, required: true },
  expiresAt: { type: Date, required: true },
});

export const Lock = mongoose.models.Lock || mongoose.model('Lock', lockSchema);
