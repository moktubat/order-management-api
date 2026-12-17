import type { Order, OrderItem } from '@prisma/client';

type OrderWithItems = Order & { items: OrderItem[] };

/**
 * Prisma returns money as `Decimal`, which serializes to a string in JSON.
 * The API contract exposes plain numbers, so convert explicitly.
 */
export const serializeOrder = (order: OrderWithItems) => ({
  id: order.id,
  userId: order.userId,
  items: order.items.map((item) => ({
    id: item.id,
    title: item.title,
    price: Number(item.price),
    quantity: item.quantity,
    lineTotal: Number(item.price) * item.quantity,
  })),
  totalAmount: Number(order.totalAmount),
  currency: order.currency,
  paymentMethod: order.paymentMethod,
  paymentStatus: order.paymentStatus,
  orderStatus: order.orderStatus,
  stripePaymentIntentId: order.stripePaymentIntentId,
  paypalOrderId: order.paypalOrderId,
  createdAt: order.createdAt,
  updatedAt: order.updatedAt,
});
