import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { inject } from 'vitest';
import { Match } from '../../server/src/models/Match.js';
import { demoMatchDocument } from '../../server/src/config/demoMatch.js';

export async function connectTestDb() {
  const uri = inject('mongoUri');
  await mongoose.connect(uri, { dbName: `krikbuzz_test_${crypto.randomUUID().slice(0, 8)}` });
  await mongoose.connection.syncIndexes();
}

export async function clearTestDb() {
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
}

export async function disconnectTestDb() {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}

export async function createDemoMatch(oversPerInnings = 2) {
  return Match.create(demoMatchDocument(oversPerInnings));
}
