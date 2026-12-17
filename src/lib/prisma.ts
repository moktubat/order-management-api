import { PrismaClient } from '@prisma/client';
import { env } from '../config/env';

/**
 * Single PrismaClient per process. In development `tsx watch` reloads modules,
 * so the instance is cached on `globalThis` to avoid connection leaks.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
