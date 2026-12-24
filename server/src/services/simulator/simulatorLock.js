import { Lock } from '../../models/Lock.js';

/**
 * Acquire or renew a lease. Succeeds if nobody holds it, it expired, or we already own it.
 * A competing live owner makes the upsert collide on the unique key → returns false.
 */
export async function acquireLease(key, owner, ttlMs) {
  const now = new Date();
  try {
    const lock = await Lock.findOneAndUpdate(
      { key, $or: [{ owner }, { expiresAt: { $lt: now } }] },
      { $set: { owner, expiresAt: new Date(now.getTime() + ttlMs) } },
      { upsert: true, returnDocument: 'after' },
    ).lean();
    return lock.owner === owner;
  } catch (error) {
    if (error.code === 11000) return false;
    throw error;
  }
}

export async function releaseLease(key, owner) {
  await Lock.deleteOne({ key, owner });
}
