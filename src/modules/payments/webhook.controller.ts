import type { Request, Response } from 'express';
import { prisma } from '../../lib/prisma';
import { ApiError } from '../../utils/ApiError';
import { capturePayPalOrder, verifyPayPalWebhook } from '../payments/paypal.service';
import { constructStripeEvent } from '../payments/stripe.service';
import { orderService } from '../orders/order.service';

/**
 * Stripe webhook: POST /webhooks/stripe
 *
 * Mounted with `express.raw()` because signature verification needs the exact
 * bytes Stripe sent. Payment status is only ever changed here — never from a
 * client request.
 */
export const stripeWebhook = async (req: Request, res: Response): Promise<void> => {
  const signature = req.headers['stripe-signature'];
  const event = constructStripeEvent(
    req.body as Buffer,
    typeof signature === 'string' ? signature : undefined,
  );

  try {
    switch (event.type) {
      case 'payment_intent.succeeded': {
        const intent = event.data.object as { id: string; metadata?: Record<string, string> };
        const orderId = intent.metadata?.orderId;
        const order = orderId ? { id: orderId } : await orderService.findByStripeIntent(intent.id);
        if (order) await orderService.markPaid(order.id);
        break;
      }

      case 'payment_intent.payment_failed': {
        const intent = event.data.object as { id: string; metadata?: Record<string, string> };
        const orderId = intent.metadata?.orderId;
        const order = orderId ? { id: orderId } : await orderService.findByStripeIntent(intent.id);
        if (order) await orderService.markFailed(order.id);
        break;
      }

      default:
        // Other event types are acknowledged but ignored.
        break;
    }
  } catch (error) {
    // Acknowledge anyway: Stripe retries non-2xx responses and a retry storm
    // helps nobody. The failure is logged for investigation.
    console.error('[stripe webhook] handler error', error);
  }

  res.status(200).json({ received: true });
};

interface PayPalEvent {
  id?: string;
  event_type?: string;
  resource?: {
    id?: string;
    supplementary_data?: { related_ids?: { order_id?: string } };
    purchase_units?: Array<{ reference_id?: string; custom_id?: string }>;
  };
}

/** Finds the local order referenced by a PayPal event. */
const resolveOrderId = async (event: PayPalEvent, paypalOrderId?: string): Promise<string | null> => {
  if (paypalOrderId) {
    const byPayPalId = await orderService.findByPayPalOrderId(paypalOrderId);
    if (byPayPalId) return byPayPalId.id;
  }

  // createPayPalOrder() sets reference_id to our internal order id.
  const referenceId = event.resource?.purchase_units?.[0]?.reference_id;
  if (referenceId) {
    const byReference = await prisma.order.findUnique({ where: { id: referenceId } });
    if (byReference) return byReference.id;
  }

  return null;
};

/**
 * PayPal webhook: POST /webhooks/paypal
 *
 * The signature is verified with PayPal's own verification endpoint before any
 * order state changes.
 */
export const paypalWebhook = async (req: Request, res: Response): Promise<void> => {
  const rawBody = req.body as Buffer;
  let event: PayPalEvent;

  try {
    event = JSON.parse(rawBody.toString('utf8')) as PayPalEvent;
  } catch {
    throw ApiError.badRequest('Malformed PayPal webhook payload');
  }

  const verified = await verifyPayPalWebhook(
    {
      transmissionId: req.headers['paypal-transmission-id'] as string | undefined,
      transmissionTime: req.headers['paypal-transmission-time'] as string | undefined,
      transmissionSig: req.headers['paypal-transmission-sig'] as string | undefined,
      certUrl: req.headers['paypal-cert-url'] as string | undefined,
      authAlgo: req.headers['paypal-auth-algo'] as string | undefined,
    },
    event,
  );

  if (!verified) {
    throw ApiError.badRequest('Invalid PayPal webhook signature');
  }

  try {
    const paypalOrderId =
      event.resource?.supplementary_data?.related_ids?.order_id ?? event.resource?.id ?? undefined;
    const orderId = await resolveOrderId(event, paypalOrderId);

    switch (event.event_type) {
      case 'PAYMENT.CAPTURE.COMPLETED':
        if (orderId) await orderService.markPaid(orderId);
        break;

      case 'CHECKOUT.ORDER.APPROVED': {
        // Buyer approved in the PayPal UI: capture the funds server-side, then
        // mark the order paid. PAYMENT.CAPTURE.COMPLETED may also arrive; the
        // markPaid update is idempotent.
        if (paypalOrderId) {
          try {
            await capturePayPalOrder(paypalOrderId);
          } catch (error) {
            console.error('[paypal webhook] capture failed', error);
          }
        }
        if (orderId) await orderService.markPaid(orderId);
        break;
      }

      case 'PAYMENT.CAPTURE.DENIED':
      case 'PAYMENT.CAPTURE.REVERSED':
        if (orderId) await orderService.markFailed(orderId);
        break;

      default:
        break;
    }
  } catch (error) {
    console.error('[paypal webhook] handler error', error);
  }

  res.status(200).json({ received: true });
};
