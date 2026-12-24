import { badRequest } from '../utils/httpError.js';

/** Validate and replace req.body / req.query / req.params with the parsed Zod output. */
export const validate = (schemas) => (req, res, next) => {
  for (const part of ['params', 'query', 'body']) {
    if (!schemas[part]) continue;
    const result = schemas[part].safeParse(req[part] ?? {});
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({ field: issue.path.join('.') || part, message: issue.message }));
      return next(badRequest(details[0]?.message || 'Invalid request.', details));
    }
    req.validated = { ...(req.validated || {}), [part]: result.data };
  }
  return next();
};
