import { z } from 'zod';
import { BUCKETS } from '../models/Prediction.js';

const requiredString = (label) =>
  z.string({ error: (issue) => (issue.input === undefined ? `${label} is required.` : `${label} must be a string.`) });

const trimmed = (min, max, label) =>
  requiredString(label)
    .trim()
    .min(min, `${label} must be at least ${min} character${min === 1 ? '' : 's'}.`)
    .max(max, `${label} must be at most ${max} characters.`);

const email = requiredString('Email').trim().toLowerCase().pipe(z.email('Enter a valid email address.').max(254));

const integer = (label, { min, max } = {}) => {
  let schema = z.coerce.number({ error: `${label} must be a number.` }).int(`${label} must be an integer.`);
  if (min !== undefined) schema = schema.min(min, `${label} must be ≥ ${min}.`);
  if (max !== undefined) schema = schema.max(max, `${label} must be ≤ ${max}.`);
  return schema;
};

// Unknown keys (e.g. `role`) are stripped: signups can never choose their role.
export const signupSchema = z.object({
  email,
  password: requiredString('Password').min(8, 'Password must be at least 8 characters.').max(128),
  name: trimmed(2, 40, 'Name'),
});

export const loginSchema = z.object({
  email,
  password: requiredString('Password').min(1, 'Password is required.').max(128),
});

export const matchParamsSchema = z.object({
  id: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid match id.'),
});

export const ballsQuerySchema = z.object({
  since: integer('since', { min: 0 }).default(0),
  limit: integer('limit', { min: 1, max: 5000 }).optional(),
});

export const predictionSchema = z.object({
  innings: z.preprocess((value) => (value === undefined ? value : Number(value)), z.number({ error: 'innings is required.' }).int().min(1, 'innings must be 1 or 2.').max(2, 'innings must be 1 or 2.')),
  over: z.preprocess((value) => (value === undefined ? value : Number(value)), z.number({ error: 'over is required.' }).int('over must be an integer.').min(0, 'over must be ≥ 0.')),
  bucket: z.enum(BUCKETS, { error: `bucket must be one of ${BUCKETS.join(', ')}.` }),
});

export const chatSchema = z.object({
  text: trimmed(1, 280, 'Message'),
});

export const chatQuerySchema = z.object({
  limit: integer('limit', { min: 1, max: 100 }).default(50),
});

export const askSchema = z.object({
  question: trimmed(3, 300, 'Question'),
});

export const simulateSchema = z
  .object({
    action: z.enum(['step', 'pause', 'resume'], { error: 'action must be step, pause or resume.' }).default('step'),
    count: integer('count', { min: 1, max: 36 }).default(1),
  })
  .prefault({});
