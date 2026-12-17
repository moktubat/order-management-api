import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/ApiError';
import { extractBearerToken, verifyToken } from '../utils/jwt';

/** Requires a valid JWT and attaches the caller to `req.user`. */
export const authenticate = (req: Request, _res: Response, next: NextFunction) => {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    return next(ApiError.unauthorized('Missing Authorization header. Use: Bearer <token>'));
  }

  try {
    const payload = verifyToken(token);
    req.user = { id: payload.sub, email: payload.email, role: payload.role };
    next();
  } catch {
    next(ApiError.unauthorized('Invalid or expired token'));
  }
};

/** Must run after `authenticate`. */
export const requireAdmin = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) {
    return next(ApiError.unauthorized());
  }
  if (req.user.role !== 'ADMIN') {
    return next(ApiError.forbidden('Admin access required'));
  }
  next();
};
