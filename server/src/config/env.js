import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(currentDir, '../../..');

// The root .env is the single source of configuration; server/.env may override it locally.
dotenv.config({ path: path.join(projectRoot, '.env') });
dotenv.config({ path: path.join(projectRoot, 'server', '.env'), override: true });

const toInt = (value, fallback) => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const toBool = (value, fallback) => {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
};

const nodeEnv = process.env.NODE_ENV || 'development';
const isTest = nodeEnv === 'test';

const jwtSecret = process.env.JWT_SECRET || (isTest ? 'test-secret' : '');
if (!jwtSecret || (nodeEnv === 'production' && jwtSecret.startsWith('change-me'))) {
  throw new Error('JWT_SECRET must be set to a long random value (see .env.example).');
}

export const env = Object.freeze({
  nodeEnv,
  isTest,
  isProduction: nodeEnv === 'production',
  projectRoot,
  port: toInt(process.env.PORT, 4000),
  clientOrigins: (process.env.CLIENT_ORIGIN || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),

  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/krikbuzz',

  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  admin: {
    email: process.env.ADMIN_EMAIL || '',
    password: process.env.ADMIN_PASSWORD || '',
    name: process.env.ADMIN_NAME || 'Match Admin',
  },

  gemini: {
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    requestsPerMinute: toInt(process.env.GEMINI_RPM, 12),
    // Commentary has its own small allowance so it can never starve moderation / Ask the Match.
    commentaryPerMinute: toInt(process.env.GEMINI_COMMENTARY_RPM, 4),
    timeoutMs: toInt(process.env.GEMINI_TIMEOUT_MS, 6000),
  },
  moderationOnAiFailure: process.env.MODERATION_ON_AI_FAILURE === 'reject' ? 'reject' : 'rules',

  simulator: {
    enabled: toBool(process.env.SIMULATOR_ENABLED, !isTest),
    ballIntervalMs: Math.min(toInt(process.env.SIM_BALL_INTERVAL_MS, 2500), 3000),
    oversPerInnings: Math.max(1, Math.min(toInt(process.env.SIM_OVERS_PER_INNINGS, 10), 50)),
  },

  redisUrl: process.env.REDIS_URL || '',
});
