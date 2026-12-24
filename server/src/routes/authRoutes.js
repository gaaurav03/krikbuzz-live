import { Router } from 'express';
import * as authController from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/httpError.js';
import { loginSchema, signupSchema } from '../validators/schemas.js';

// Brute-force protection per account+IP; signup gets a generous per-IP budget (load tests sign up many fans).
export const loginLimiter = rateLimit({ name: 'login', limit: 10, windowMs: 60_000, keyFn: (req) => `${req.ip}:${String(req.body?.email || '').toLowerCase()}` });
export const signupLimiter = rateLimit({ name: 'signup', limit: 300, windowMs: 60_000 });

export const authRoutes = Router()
  .post('/signup', signupLimiter, validate({ body: signupSchema }), asyncHandler(authController.signup))
  .post('/login', loginLimiter, validate({ body: loginSchema }), asyncHandler(authController.login))
  .get('/me', requireAuth, asyncHandler(authController.me));
