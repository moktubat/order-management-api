import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodTypeAny } from 'zod';

interface ParsedSegments {
  body?: unknown;
  params?: Record<string, string>;
  query?: unknown;
}

/**
 * Validates the whole request object against a Zod schema shaped like
 * `{ body?, params?, query? }` and writes the coerced values back onto `req`.
 *
 * Handlers therefore do `validate(createOrderSchema)` and get a typed,
 * sanitized `req.body`. Zod errors go straight to the central error handler.
 */
export const validate =
  (schema: ZodTypeAny): RequestHandler =>
  (req: Request, _res: Response, next: NextFunction) => {
    try {
      const parsed = schema.parse({
        body: req.body,
        params: req.params,
        query: req.query,
      }) as ParsedSegments;

      if (parsed.body !== undefined) {
        req.body = parsed.body;
      }
      if (parsed.params !== undefined) {
        req.params = parsed.params as Request['params'];
      }
      if (parsed.query !== undefined) {
        req.query = parsed.query as Request['query'];
      }

      next();
    } catch (error) {
      next(error);
    }
  };
