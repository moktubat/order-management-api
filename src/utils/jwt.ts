import jwt from 'jsonwebtoken';
import { env } from '../config/env';

export type RoleName = 'USER' | 'ADMIN';

export interface TokenPayload extends jwt.JwtPayload {
  sub: string;
  email: string;
  role: RoleName;
}

export const signToken = (payload: { sub: string; email: string; role: RoleName }): string =>
  jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });

export const verifyToken = (token: string): TokenPayload => {
  const decoded = jwt.verify(token, env.JWT_SECRET);
  if (typeof decoded === 'string') {
    throw new Error('Malformed token payload');
  }
  return decoded as TokenPayload;
};

/** Accepts both `Bearer <token>` and a raw token. */
export const extractBearerToken = (header?: string): string | null => {
  if (!header) return null;
  const trimmed = header.trim();
  if (/^bearer\s+/i.test(trimmed)) {
    return trimmed.replace(/^bearer\s+/i, '');
  }
  return trimmed;
};
