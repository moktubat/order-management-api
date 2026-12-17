import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { env } from '../config/env';
import { ApiError } from '../utils/ApiError';

export const notFoundHandler = (req: Request, _res: Response, next: NextFunction) => {
  next(ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl}`));
};

/**
 * Central error handler. Every error leaving a controller ends up here and is
 * converted into one predictable JSON shape:
 *   { success: false, message: string, details?: unknown }
 */
export const errorHandler = (
  error: unknown,
  _req: Request,
  res: Response,
  // Express needs the 4-argument signature to treat this as an error handler.
  _next: NextFunction,
) => {
  if (error instanceof ZodError) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      details: error.issues.map((issue) => ({
        field: issue.path.join('.') || '(root)',
        message: issue.message,
      })),
    });
  }

  if (error instanceof ApiError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    });
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      const target = (error.meta?.target as string[] | undefined)?.join(', ') ?? 'field';
      return res.status(409).json({
        success: false,
        message: `A record with that ${target} already exists`,
      });
    }
    if (error.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Resource not found' });
    }
    if (error.code === 'P2003') {
      return res.status(400).json({ success: false, message: 'Related record does not exist' });
    }
  }

  if (error instanceof Prisma.PrismaClientValidationError) {
    return res.status(400).json({ success: false, message: 'Invalid query parameters' });
  }

  if (error instanceof SyntaxError && 'body' in error) {
    return res.status(400).json({ success: false, message: 'Malformed JSON body' });
  }

  const message = error instanceof Error ? error.message : 'Unexpected error';
  console.error('[unhandled error]', error);

  return res.status(500).json({
    success: false,
    message: 'Internal server error',
    ...(env.NODE_ENV === 'development' ? { details: message } : {}),
  });
};
