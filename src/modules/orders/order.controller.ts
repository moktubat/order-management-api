import type { Request, Response } from 'express';
import { asyncHandler } from '../../utils/asyncHandler';
import { orderService } from './order.service';

export const orderController = {
  create: asyncHandler(async (req: Request, res: Response) => {
    const result = await orderService.create(req.user!.id, req.body);
    res.status(201).json({ success: true, data: result });
  }),

  list: asyncHandler(async (req: Request, res: Response) => {
    const orders = await orderService.listForUser(req.user!.id);
    res.status(200).json({ success: true, data: orders });
  }),

  getOne: asyncHandler(async (req: Request, res: Response) => {
    const order = await orderService.getByIdForUser(req.user!.id, req.params.id);
    res.status(200).json({ success: true, data: order });
  }),

  updateStatus: asyncHandler(async (req: Request, res: Response) => {
    const order = await orderService.updateStatus(req.params.id, req.body);
    res.status(200).json({ success: true, data: order });
  }),
};
