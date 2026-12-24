import { Router } from 'express';
import { authRoutes } from './authRoutes.js';
import { matchRoutes } from './matchRoutes.js';

export const apiRoutes = Router()
  .get('/health', (req, res) => res.json({ status: 'ok' }))
  .use('/auth', authRoutes)
  .use('/matches', matchRoutes);
