import { createServer } from 'http';
import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './lib/prisma';
import { initSocket } from './socket';

const app = createApp();
const httpServer = createServer(app);

initSocket(httpServer);

const server = httpServer.listen(env.PORT, '0.0.0.0', () => {
  console.log(`API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  console.log(`Socket.io ready on the same port — authenticate with auth.token or ?token=`);
});

const shutdown = async (signal: string) => {
  console.log(`\n${signal} received, shutting down...`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  // Don't hang forever on open connections.
  setTimeout(() => process.exit(1), 10_000).unref();
};

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});
