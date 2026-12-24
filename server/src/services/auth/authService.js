import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { User, ROLES } from '../../models/User.js';
import { conflict, HttpError, unauthorized } from '../../utils/httpError.js';
import { logger } from '../../utils/logger.js';

const BCRYPT_ROUNDS = env.isTest ? 4 : 11;
// Equalise timing for unknown emails so login doesn't reveal which accounts exist.
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', BCRYPT_ROUNDS);

export function signToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, env.jwtSecret, { expiresIn: env.jwtExpiresIn });
}

function authResponse(user) {
  return { token: signToken(user), user: user.toPublicJSON() };
}

/** Public signups are always fans; roles are never taken from the request. */
export async function signup({ email, password, name }) {
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  try {
    const user = await User.create({ email, passwordHash, name, role: ROLES.FAN });
    return authResponse(user);
  } catch (error) {
    if (error.code === 11000) throw conflict('EMAIL_TAKEN', 'An account with this email already exists.');
    throw error;
  }
}

export async function login({ email, password }) {
  const user = await User.findOne({ email: email.toLowerCase() }).select('+passwordHash');
  const valid = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !valid) throw new HttpError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.');
  return authResponse(user);
}

/** Verify a bearer token and load the user, so role changes and deletions take effect immediately. */
export async function authenticateToken(token) {
  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret);
  } catch {
    throw unauthorized('Invalid or expired token.');
  }
  const user = await User.findById(payload.sub);
  if (!user) throw unauthorized('Account no longer exists.');
  return user.toPublicJSON();
}

/** Create or update the admin account from ADMIN_EMAIL / ADMIN_PASSWORD. */
export async function ensureAdminAccount({ email, password, name }) {
  if (!email || !password) {
    logger.warn('ADMIN_EMAIL / ADMIN_PASSWORD not set — no admin account configured');
    return null;
  }
  if (password.length < 8) throw new Error('ADMIN_PASSWORD must be at least 8 characters');
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const admin = await User.findOneAndUpdate(
    { email: email.toLowerCase() },
    { $set: { passwordHash, role: ROLES.ADMIN, name } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
  logger.info('Admin account ready', { email: admin.email });
  return admin.toPublicJSON();
}
