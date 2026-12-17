import type { RoleName } from '../utils/jwt';

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
        role: RoleName;
      };
    }
  }
}

export {};
