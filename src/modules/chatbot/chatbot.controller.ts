import type { Request, Response } from 'express';
import { asyncHandler } from '../../utils/asyncHandler';
import { chatService } from './chatService';

export const chatbotController = {
  chat: asyncHandler(async (req: Request, res: Response) => {
    const result = await chatService.reply(req.user!.id, req.body.message);
    res.status(200).json(result);
  }),

  history: asyncHandler(async (req: Request, res: Response) => {
    const messages = await chatService.history(req.user!.id);
    res.status(200).json({ success: true, data: messages });
  }),
};
