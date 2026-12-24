import { authenticateToken } from '../services/auth/authService.js';
import { forbidden, unauthorized } from '../utils/httpError.js';

function bearerToken(req) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}

export async function requireAuth(req, res, next) {
  try {
    const token = bearerToken(req);
    if (!token) throw unauthorized();
    req.user = await authenticateToken(token);
    next();
  } catch (error) {
    next(error);
  }
}

/** Attach the user when a valid token is present, but don't require one. */
export async function optionalAuth(req, res, next) {
  const token = bearerToken(req);
  if (!token) return next();
  try {
    req.user = await authenticateToken(token);
    return next();
  } catch (error) {
    return next(error);
  }
}

/** Role check against the role stored in the database (loaded by requireAuth), never the client. */
export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return next(unauthorized());
  if (!roles.includes(req.user.role)) return next(forbidden(`This action requires the ${roles.join(' or ')} role.`));
  return next();
};
