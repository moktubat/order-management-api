import { Prisma, type Order } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { emitOrderUpdate } from '../../socket';
import { ApiError } from '../../utils/ApiError';
import { serializeOrder } from '../../utils/serialize';
import { createPayPalOrder } from '../payments/paypal.service';
import { createStripePaymentIntent } from '../payments/stripe.service';
import type { CreateOrderInput, UpdateOrderStatusInput } from './order.schema';

const withItems = { items: true } as const;

type OrderWithItems = Order & { items: { id: string; orderId: string; title: string; price: Prisma.Decimal; quantity: number }[] };

interface CreateOrderResult {
  order: ReturnType<typeof serializeOrder>;
  payment: {
    provider: 'stripe' | 'paypal';
    clientSecret?: string;
    approvalUrl?: string;
    paymentIntentId?: string;
    paypalOrderId?: string;
  };
}

export const orderService = {
  /**
   * Creates the order in the DB first (so the webhook always has something to
   * update), then initializes the payment provider and stores its reference.
   */
  async create(userId: string, input: CreateOrderInput): Promise<CreateOrderResult> {
    const total = input.items.reduce(
      (sum, item) => sum.add(new Prisma.Decimal(item.price).mul(item.quantity)),
      new Prisma.Decimal(0),
    );

    const order = (await prisma.order.create({
      data: {
        userId,
        totalAmount: total,
        paymentMethod: input.paymentMethod,
        items: {
          create: input.items.map((item) => ({
            title: item.title,
            price: new Prisma.Decimal(item.price),
            quantity: item.quantity,
          })),
        },
      },
      include: withItems,
    })) as OrderWithItems;

    try {
      if (input.paymentMethod === 'stripe') {
        const { clientSecret, paymentIntentId } = await createStripePaymentIntent({
          orderId: order.id,
          userId,
          amount: Number(total),
        });

        const updated = (await prisma.order.update({
          where: { id: order.id },
          data: { stripePaymentIntentId: paymentIntentId },
          include: withItems,
        })) as OrderWithItems;

        return {
          order: serializeOrder(updated),
          payment: { provider: 'stripe', clientSecret, paymentIntentId },
        };
      }

      const { paypalOrderId, approvalUrl } = await createPayPalOrder({
        orderId: order.id,
        amount: Number(total),
      });

      const updated = (await prisma.order.update({
        where: { id: order.id },
        data: { paypalOrderId },
        include: withItems,
      })) as OrderWithItems;

      return {
        order: serializeOrder(updated),
        payment: { provider: 'paypal', approvalUrl, paypalOrderId },
      };
    } catch (error) {
      // The order exists but could not be paid for: record the failure and
      // return an honest upstream error instead of a generic 500.
      await prisma.order.update({
        where: { id: order.id },
        data: { paymentStatus: 'failed' },
      });
      console.error('[orders] payment initialization failed', error);
      throw ApiError.serviceUnavailable(
        `${input.paymentMethod === 'stripe' ? 'Stripe' : 'PayPal'} payment could not be initialized. ` +
          `The order was saved with paymentStatus "failed".`,
      );
    }
  },

  async listForUser(userId: string) {
    const orders = (await prisma.order.findMany({
      where: { userId },
      include: withItems,
      orderBy: { createdAt: 'desc' },
    })) as OrderWithItems[];

    return orders.map(serializeOrder);
  },

  async getByIdForUser(userId: string, orderId: string) {
    const order = (await prisma.order.findFirst({
      where: { id: orderId, userId },
      include: withItems,
    })) as OrderWithItems | null;

    if (!order) throw ApiError.notFound('Order not found');
    return serializeOrder(order);
  },

  /** Admin-only status change, with an instant Socket.io notification. */
  async updateStatus(orderId: string, input: UpdateOrderStatusInput) {
    const existing = await prisma.order.findUnique({ where: { id: orderId }, include: withItems });
    if (!existing) throw ApiError.notFound('Order not found');

    const updated = (await prisma.order.update({
      where: { id: orderId },
      data: { orderStatus: input.orderStatus },
      include: withItems,
    })) as OrderWithItems;

    emitOrderUpdate(updated.userId, {
      orderId: updated.id,
      status: updated.orderStatus,
      orderStatus: updated.orderStatus,
      paymentStatus: updated.paymentStatus,
      totalAmount: Number(updated.totalAmount),
      updatedAt: updated.updatedAt,
    });

    return serializeOrder(updated);
  },

  /** Called only by verified payment webhooks. */
  async markPaid(orderId: string) {
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw ApiError.notFound('Order not found');

    // Idempotent: providers retry webhooks, so never re-emit for a paid order.
    if (order.paymentStatus === 'paid') {
      return order;
    }

    const updated = await prisma.order.update({
      where: { id: orderId },
      data: { paymentStatus: 'paid', orderStatus: 'processing' },
    });

    emitOrderUpdate(updated.userId, {
      orderId: updated.id,
      status: updated.orderStatus,
      orderStatus: updated.orderStatus,
      paymentStatus: updated.paymentStatus,
      totalAmount: Number(updated.totalAmount),
      updatedAt: updated.updatedAt,
    });

    return updated;
  },

  async markFailed(orderId: string) {
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw ApiError.notFound('Order not found');
    if (order.paymentStatus === 'paid') return order;

    const updated = await prisma.order.update({
      where: { id: orderId },
      data: { paymentStatus: 'failed' },
    });

    emitOrderUpdate(updated.userId, {
      orderId: updated.id,
      status: updated.orderStatus,
      orderStatus: updated.orderStatus,
      paymentStatus: updated.paymentStatus,
      totalAmount: Number(updated.totalAmount),
      updatedAt: updated.updatedAt,
    });

    return updated;
  },

  async findByStripeIntent(paymentIntentId: string) {
    return prisma.order.findFirst({ where: { stripePaymentIntentId: paymentIntentId } });
  },

  async findByPayPalOrderId(paypalOrderId: string) {
    return prisma.order.findFirst({ where: { paypalOrderId } });
  },
};
