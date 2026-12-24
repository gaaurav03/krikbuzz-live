import { Router } from 'express';
import * as matchController from '../controllers/matchController.js';
import * as predictionController from '../controllers/predictionController.js';
import * as chatController from '../controllers/chatController.js';
import * as askController from '../controllers/askController.js';
import * as simulatorController from '../controllers/simulatorController.js';
import { optionalAuth, requireAuth, requireRole } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/httpError.js';
import { ROLES } from '../models/User.js';
import {
  askSchema,
  ballsQuerySchema,
  chatQuerySchema,
  chatSchema,
  matchParamsSchema,
  predictionSchema,
  simulateSchema,
} from '../validators/schemas.js';

const params = { params: matchParamsSchema };
export const askLimiter = rateLimit({ name: 'ask', limit: 30, windowMs: 60_000 });

export const matchRoutes = Router()
  .get('/', asyncHandler(matchController.listMatches))
  .get('/:id', validate(params), asyncHandler(matchController.getMatch))
  .get('/:id/balls', validate({ ...params, query: ballsQuerySchema }), asyncHandler(matchController.getBalls))
  .get('/:id/summaries', validate(params), asyncHandler(matchController.getSummaries))

  .post('/:id/predictions', requireAuth, validate({ ...params, body: predictionSchema }), asyncHandler(predictionController.createPrediction))
  .get('/:id/predictions/me', requireAuth, validate(params), asyncHandler(predictionController.listMyPredictions))
  .get('/:id/predictions/window', validate(params), asyncHandler(predictionController.getWindow))
  .get('/:id/leaderboard', validate(params), asyncHandler(predictionController.getLeaderboard))

  .get('/:id/chat', validate({ ...params, query: chatQuerySchema }), asyncHandler(chatController.listMessages))
  .post('/:id/chat', requireAuth, validate({ ...params, body: chatSchema }), asyncHandler(chatController.postMessage))

  .post('/:id/ask', optionalAuth, askLimiter, validate({ ...params, body: askSchema }), asyncHandler(askController.ask))

  .post(
    '/:id/simulate',
    requireAuth,
    requireRole(ROLES.ADMIN),
    validate({ ...params, body: simulateSchema }),
    asyncHandler(simulatorController.simulate),
  );
