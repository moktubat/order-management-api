import { Router } from 'express';
import { authenticate } from '../../middlewares/auth.middleware';
import { chatbotLimiter } from '../../middlewares/rateLimit.middleware';
import { validate } from '../../middlewares/validate.middleware';
import { chatbotController } from './chatbot.controller';
import { chatSchema } from './chatbot.schema';

const router = Router();

router.use(authenticate);

router.post('/', chatbotLimiter, validate(chatSchema), chatbotController.chat);
router.get('/history', chatbotController.history);

export const chatbotRoutes = router;
