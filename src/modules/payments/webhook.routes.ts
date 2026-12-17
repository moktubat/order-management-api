import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler';
import { paypalWebhook, stripeWebhook } from './webhook.controller';

/**
 * Webhook routes. They are mounted BEFORE express.json() in app.ts and each
 * path receives the raw Buffer body it needs for signature verification.
 *
 * Both handlers are wrapped in asyncHandler: Express 4 does not catch rejected
 * promises, so without the wrapper a signature failure would hang the request
 * instead of returning 400.
 */
const router = Router();

router.post('/stripe', asyncHandler(stripeWebhook));
router.post('/paypal', asyncHandler(paypalWebhook));

export const webhookRoutes = router;
