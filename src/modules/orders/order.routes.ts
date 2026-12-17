import { Router } from 'express';
import { authenticate, requireAdmin } from '../../middlewares/auth.middleware';
import { validate } from '../../middlewares/validate.middleware';
import { orderController } from './order.controller';
import { createOrderSchema, orderIdSchema, updateOrderStatusSchema } from './order.schema';

const router = Router();

router.use(authenticate);

router.post('/', validate(createOrderSchema), orderController.create);
router.get('/', orderController.list);
router.get('/:id', validate(orderIdSchema), orderController.getOne);

// Admin-only: changing status triggers a live Socket.io event for the owner.
router.patch('/:id/status', requireAdmin, validate(updateOrderStatusSchema), orderController.updateStatus);

export const orderRoutes = router;
