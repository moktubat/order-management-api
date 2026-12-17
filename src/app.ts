import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { allowedOrigins, env } from './config/env';
import { errorHandler, notFoundHandler } from './middlewares/error.middleware';
import { globalLimiter } from './middlewares/rateLimit.middleware';
import { webhookRoutes } from './modules/payments/webhook.routes';
import { apiRoutes } from './routes';

export const createApp = (): Express => {
  const app = express();

  // Render/Railway/Heroku terminate TLS in front of the app.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet());
  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
    }),
  );

  /**
   * Webhooks MUST be mounted before express.json(): Stripe and PayPal signature
   * verification requires the untouched raw body bytes.
   */
  app.use('/webhooks', express.raw({ type: 'application/json', limit: '1mb' }), webhookRoutes);

  app.use(express.json({ limit: '1mb' }));
  app.use(globalLimiter);

  app.get('/health', (_req, res) => {
    res.status(200).json({
      success: true,
      status: 'ok',
      environment: env.NODE_ENV,
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.use(apiRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};
