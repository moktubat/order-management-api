import { z } from 'zod';

const orderStatusEnum = z.enum(['pending', 'processing', 'shipped', 'delivered']);

export const createOrderSchema = z.object({
  body: z.object({
    items: z
      .array(
        z.object({
          title: z.string().trim().min(1, 'Item title is required').max(200),
          price: z.coerce.number().positive('Price must be greater than 0'),
          quantity: z.coerce.number().int().min(1, 'Quantity must be at least 1').max(999),
        }),
      )
      .min(1, 'At least one item is required')
      .max(50, 'Too many items in a single order'),
    paymentMethod: z.enum(['stripe', 'paypal']),
  }),
});

export const updateOrderStatusSchema = z.object({
  params: z.object({
    id: z.string().min(1, 'Order id is required'),
  }),
  body: z.object({
    orderStatus: orderStatusEnum,
  }),
});

export const orderIdSchema = z.object({
  params: z.object({
    id: z.string().min(1, 'Order id is required'),
  }),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>['body'];
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>['body'];
