import mongoose from 'mongoose';
import { logger } from '../utils/logger.js';

mongoose.set('strictQuery', true);

export async function connectDatabase(uri) {
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));
  mongoose.connection.on('error', (error) => logger.error('MongoDB error', { error: error.message }));

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000, maxPoolSize: 20 });
  logger.info('MongoDB connected', { host: mongoose.connection.host, db: mongoose.connection.name });
  return mongoose.connection;
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
}
