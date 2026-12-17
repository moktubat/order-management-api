import type { NextFunction, Request, RequestHandler, Response } from 'express';

type AsyncRoute = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;

/** Wraps an async controller so rejected promises reach the error handler. */
export const asyncHandler =
  (handler: AsyncRoute): RequestHandler =>
  (req, res, next) => {
    handler(req, res, next).catch(next);
  };
