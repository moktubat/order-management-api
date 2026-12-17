import { Router } from 'express';
import { authRoutes } from '../modules/auth/auth.routes';
import { chatbotRoutes } from '../modules/chatbot/chatbot.routes';
import { orderRoutes } from '../modules/orders/order.routes';

const router = Router();

router.use('/auth', authRoutes);
router.use('/orders', orderRoutes);
router.use('/chatbot', chatbotRoutes);

export const apiRoutes = router;
