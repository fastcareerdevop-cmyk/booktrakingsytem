import { z } from 'zod';
import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import * as orderService from '../services/order.service';
import { successResponse, errorResponse } from '../utils/response';

const dispatchInquiryInput = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  mobile: z.string().trim().max(30).regex(/^\+?[\d ()-]+$/)
    .refine((value) => /^\d{7,15}$/.test(value.replace(/\D/g, '')), 'Enter a valid mobile number.').optional(),
  email: z.string().trim().max(254).email().optional(),
  trackingId: z.string().trim().min(1).max(128).optional(),
  fromDate: z.string().date().optional(),
  toDate: z.string().date().optional(),
  page: z.number().int().min(1).max(100000).default(1),
}).refine(({ name, mobile, email, trackingId, fromDate, toDate }) => Boolean(name || mobile || email || trackingId || fromDate || toDate), {
  message: 'Enter a student name, mobile number, email address, tracking ID, or date.',
}).refine(({ fromDate, toDate }) => !fromDate || !toDate || fromDate <= toDate, {
  message: 'From date must be on or before To date.',
});

export async function searchDispatchInquiry(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const criteria = dispatchInquiryInput.parse(req.body);
    res.set('Cache-Control', 'no-store');
    return successResponse(res, 'Dispatch inquiry results', await orderService.searchDispatchInquiry(criteria));
  } catch (error) {
    next(error);
  }
}

export async function getOrders(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const {
      search,
      status,
      bookCode,
      batchId,
      dateFilter,
      startDate,
      endDate,
      page,
      limit,
    } = req.query;

    const result = await orderService.listOrders({
      search: search as string,
      status: status as string,
      bookCode: bookCode as string,
      batchId: batchId as string,
      dateFilter: dateFilter as string,
      startDate: startDate as string,
      endDate: endDate as string,
      page: page ? parseInt(page as string, 10) : 1,
      limit: limit ? parseInt(limit as string, 10) : 10,
      outgoingOnly: false,
    });

    return successResponse(res, 'Orders retrieved', result);
  } catch (error) {
    next(error);
  }
}

export async function getOutgoingOrders(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const {
      search,
      status,
      bookCode,
      batchId,
      dateFilter,
      startDate,
      endDate,
      page,
      limit,
    } = req.query;

    const result = await orderService.listOrders({
      search: search as string,
      status: status as string,
      bookCode: bookCode as string,
      batchId: batchId as string,
      dateFilter: dateFilter as string,
      startDate: startDate as string,
      endDate: endDate as string,
      page: page ? parseInt(page as string, 10) : 1,
      limit: limit ? parseInt(limit as string, 10) : 10,
      outgoingOnly: true,
    });

    return successResponse(res, 'Outgoing orders retrieved', result);
  } catch (error) {
    next(error);
  }
}

export async function markOrderEmailSent(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    const order = await orderService.markOrderEmailSent(id, req.user?.id || 'system');
    const emailStatus = order.emailDelivery?.sent ? 'sent' : 'not sent';
    const whatsappStatus = order.whatsappDelivery?.sent ? 'sent' : 'not sent';
    return successResponse(res, `Notification result — email: ${emailStatus}; WhatsApp: ${whatsappStatus}.`, order);
  } catch (error) {
    next(error);
  }
}

export async function resendDispatchEmail(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const id = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid order ID.').parse(req.params.id);
    const result = await orderService.resendDispatchEmail(id, req.user!.id);
    const message = result.emailDelivery.sent ? 'Dispatch email accepted by Resend.' : 'Dispatch email was not sent.';
    return successResponse(res, message, result);
  } catch (error) {
    next(error);
  }
}

export async function retryOrderWhatsApp(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    const result = await orderService.retryOrderWhatsApp(id, req.user?.id || 'system');
    const status = result.whatsappDelivery.sent ? 'accepted by Teleobi' : 'not sent';
    return successResponse(res, `WhatsApp notification ${status}.`, result);
  } catch (error) {
    next(error);
  }
}

export async function getOrderById(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    const order = await orderService.getOrderById(id);
    return successResponse(res, 'Order details retrieved', order);
  } catch (error) {
    next(error);
  }
}

export async function getOrderItems(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    const order = await orderService.getOrderById(id);
    return successResponse(res, 'Order items retrieved', order.items);
  } catch (error) {
    next(error);
  }
}

export async function getMonthlyDispatchReport(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const { month } = req.query;
    if (typeof month !== 'string' || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) {
      return errorResponse(res, 'Select a month in YYYY-MM format', 'INVALID_MONTH', 400);
    }
    const report = await orderService.getMonthlyDispatchReport(month);
    return successResponse(res, 'Monthly dispatch report retrieved', report);
  } catch (error) {
    next(error);
  }
}

export async function getBarcodeSheet(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const { batchId, search, courier, date, startDate, endDate, status } = req.query;
    const result = await orderService.getBarcodeSheetData({
      batchId: batchId as string,
      search: search as string,
      courier: courier as string,
      date: date as string,
      startDate: startDate as string,
      endDate: endDate as string,
      status: status as string,
    });
    return successResponse(res, 'Barcode sheet data retrieved', result);
  } catch (error) {
    next(error);
  }
}

export async function listRecycledOrders(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    return successResponse(res, 'Recycle Bin', await orderService.listRecycledOrders());
  } catch (error) {
    next(error);
  }
}

export async function restoreOrder(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const result = await orderService.restoreOrder(req.user!.id, req.params.id);
    return successResponse(res, 'Order restored', result);
  } catch (error) {
    next(error);
  }
}

export async function deleteOrders(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const { orderIds, confirmedCount } = req.body ?? {};
    if (!Array.isArray(orderIds) || orderIds.length !== confirmedCount ||
        orderIds.some((id: unknown) => typeof id !== 'string')) {
      return errorResponse(res, 'Confirm the exact number of selected orders', 'INVALID_ORDER_IDS', 400);
    }
    const result = await orderService.deleteOrders(req.user!.id, orderIds);
    return successResponse(res, result.message, result);
  } catch (error) {
    next(error);
  }
}

export async function cancelOrderDispatch(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    const result = await orderService.cancelOrderDispatch(id, req.user?.id || 'system');
    return successResponse(res, result.message, result);
  } catch (error) {
    next(error);
  }
}

export async function adminUpdateOrder(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    if (!req.user || req.user.role !== 'ADMIN') {
      return errorResponse(res, 'Only administrators can edit order details', 'UNAUTHORIZED', 403);
    }
    const { id } = req.params;
    const { pin, studentName, mobileNumber, email, trackingId, courierName, weight, productCode, items } = req.body;

    if (!pin) {
      return errorResponse(res, '4-digit Security PIN is required to update order', 'PIN_REQUIRED', 400);
    }

    const updated = await orderService.adminUpdateOrder(
      id,
      { pin, studentName, mobileNumber, email, trackingId, courierName, weight, productCode, items },
      { id: req.user.id, name: req.user.name }
    );

    return successResponse(res, 'Order details updated successfully with PIN authorization.', updated);
  } catch (error) {
    next(error);
  }
}
