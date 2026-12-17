import Stripe from 'stripe';
import { env } from '../../config/env';
import { ApiError } from '../../utils/ApiError';

let stripeClient: Stripe | null = null;

export const getStripe = (): Stripe => {
  if (!env.STRIPE_SECRET_KEY) {
    throw ApiError.serviceUnavailable('Stripe is not configured. Set STRIPE_SECRET_KEY in .env');
  }
  if (!stripeClient) {
    stripeClient = new Stripe(env.STRIPE_SECRET_KEY);
  }
  return stripeClient;
};

interface CreateIntentArgs {
  orderId: string;
  userId: string;
  amount: number;
  currency?: string;
}

/**
 * Creates a Stripe PaymentIntent and returns its client secret.
 * The order id/user id are stored in metadata so the webhook can find the order
 * without trusting anything the browser sends back.
 */
export const createStripePaymentIntent = async ({
  orderId,
  userId,
  amount,
  currency = 'usd',
}: CreateIntentArgs): Promise<{ clientSecret: string; paymentIntentId: string }> => {
  const stripe = getStripe();

  const intent = await stripe.paymentIntents.create({
    // Stripe expects the smallest currency unit (cents).
    amount: Math.round(amount * 100),
    currency,
    metadata: { orderId, userId },
    automatic_payment_methods: { enabled: true },
  });

  if (!intent.client_secret) {
    throw ApiError.serviceUnavailable('Stripe did not return a client secret');
  }

  return { clientSecret: intent.client_secret, paymentIntentId: intent.id };
};

/** Verifies the `stripe-signature` header against the raw request body. */
export const constructStripeEvent = (rawBody: Buffer, signature: string | undefined): Stripe.Event => {
  if (!env.STRIPE_WEBHOOK_SECRET) {
    throw ApiError.serviceUnavailable('STRIPE_WEBHOOK_SECRET is not configured');
  }
  if (!signature) {
    throw ApiError.badRequest('Missing stripe-signature header');
  }
  try {
    return getStripe().webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
  } catch {
    throw ApiError.badRequest('Invalid Stripe webhook signature');
  }
};
