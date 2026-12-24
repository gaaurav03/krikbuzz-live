import { createSlidingWindowLimiter } from '../utils/rateLimiter.js';
import { HttpError } from '../utils/httpError.js';

/** Generic per-user (or per-IP) request limiter for endpoints such as login and Ask the Match. */
export function rateLimit({ limit, windowMs, name, keyFn = (req) => req.user?.id ?? req.ip }) {
  const limiter = createSlidingWindowLimiter({ limit, windowMs });
  const middleware = (req, res, next) => {
    const key = `${name}:${keyFn(req)}`;
    const result = limiter.hit(key);
    if (!result.allowed) {
      return next(new HttpError(429, 'RATE_LIMITED', 'Too many requests. Please slow down.', { retryAfterMs: result.retryAfterMs }));
    }
    return next();
  };
  middleware.reset = limiter.reset;
  return middleware;
}
