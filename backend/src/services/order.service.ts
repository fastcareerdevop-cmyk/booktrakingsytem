import mongoose from 'mongoose';
import { Order, DispatchLog, ImportBatch, VerificationAttempt, BookStock } from '../models';
import { logAudit } from '../utils/audit';
import { parseDateFilter } from '../utils/date';
import { sendOrderEmail } from './email.service';
import { buildDispatchEmailDetails } from './dispatchEmail.template';
import { sendOrderWhatsAppMessage } from './whatsapp.service';
import { verifySecurityPin } from './security.service';
import { resolveCourierTracking, normalizeBookCode, normalizeTrackingId } from '../utils/normalize';

export type ItemStatus = 'PENDING' | 'PARTIALLY_DISPATCHED' | 'COMPLETED';
export type OrderStatus = 'PENDING' | 'PARTIALLY_DISPATCHED' | 'COMPLETED';

export function computeItemStatus(required: number, dispatched: number): ItemStatus {
  if (dispatched === 0) return 'PENDING';
  if (dispatched < required) return 'PARTIALLY_DISPATCHED';
  return 'COMPLETED';
}

export function computeOrderStatus(items: { requiredQuantity: number; dispatchedQuantity: number }[]): OrderStatus {
  if (!items || items.length === 0) return 'PENDING';
  const allCompleted = items.every((i) => i.dispatchedQuantity >= i.requiredQuantity);
  if (allCompleted) return 'COMPLETED';
  const noneDispatched = items.every((i) => i.dispatchedQuantity === 0);
  if (noneDispatched) return 'PENDING';
  return 'PARTIALLY_DISPATCHED';
}

function inquiryMobilePattern(mobile: string) {
  const digits = mobile.replace(/\D/g, '').replace(/^(?:0|(?:00)?91)(?=\d{10}$)/, '');
  const separator = '[ ()-]*';
  const prefix = digits.length === 10 ? `(?:(?:00${separator})?9${separator}1${separator}|0${separator})?` : '';
  return new RegExp(`^\\+?${separator}${prefix}${digits.split('').join(separator)}${separator}$`);
}

export async function searchDispatchInquiry(criteria: {
  name?: string; mobile?: string; email?: string; trackingId?: string; fromDate?: string; toDate?: string; page: number;
}) {
  const { name, mobile, email, trackingId, fromDate, toDate, page } = criteria;
  const limit = 10;
  const literal = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const { startDate, endDate } = parseDateFilter('custom', fromDate || toDate, toDate || fromDate);
  const dateFilter = fromDate || toDate ? {
    $or: [
      { dispatchDate: { ...(fromDate && { $gte: fromDate }), ...(toDate && { $lte: toDate }), $nin: [null, ''] } },
      {
        dispatchDate: { $in: [null, ''] },
        createdAt: { ...(fromDate && { $gte: startDate }), ...(toDate && { $lte: endDate }) },
      },
    ],
  } : {};
  const filter = {
    ...dateFilter,
    ...(name ? { studentName: new RegExp(name.split(/\s+/).map(literal).join('\\s+'), 'i') } : {}),
    ...(mobile ? { mobileNumber: inquiryMobilePattern(mobile) } : {}),
    ...(email ? { email: email.toLowerCase() } : {}),
    ...(trackingId ? { trackingId: normalizeTrackingId(trackingId) } : {}),
  };

  const [orders, total] = await Promise.all([
    Order.find(filter).select('orderCode productCode studentName mobileNumber email emailSentAt whatsappSentAt '
      + 'trackingId weight city address dispatchDate courierName courierTrackingUrl importBatchId items createdAt updatedAt')
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit).limit(limit)
      .populate('importBatchId', 'originalFileName uploadedAt').lean(),
    Order.countDocuments(filter),
  ]);

  return {
    orders: orders.map(({ _id, importBatchId, items = [], ...order }) => ({
      ...order,
      id: _id.toString(),
      importBatch: importBatchId,
      status: computeOrderStatus(items),
      items: items.map(({ _id: itemId, ...item }) => ({ ...item, id: itemId.toString() })),
    })),
    page,
    limit,
    total,
  };
}

export interface ListOrdersParams {
  search?: string;
  status?: string;
  bookCode?: string;
  batchId?: string;
  dateFilter?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  limit?: number;
  outgoingOnly?: boolean;
}

export async function listOrders(params: ListOrdersParams) {
  const page = Math.max(1, params.page || 1);
  const limit = Math.max(1, Math.min(100, params.limit || 10));
  const skip = (page - 1) * limit;

  const { startDate, endDate } = parseDateFilter(params.dateFilter, params.startDate, params.endDate);

  const query: any = {};

  if (params.outgoingOnly) {
    query.emailSentAt = null;
  }

  if (params.batchId && params.batchId.trim()) {
    try {
      const mongoose = require('mongoose');
      query.importBatchId = new mongoose.Types.ObjectId(params.batchId.trim());
    } catch {
      query.importBatchId = params.batchId.trim();
    }
  }

  if (startDate && endDate) {
    query.createdAt = {
      $gte: startDate,
      $lte: endDate,
    };
  }

  if (params.search && params.search.trim()) {
    const q = params.search.trim();
    const regex = new RegExp(q, 'i');
    query.$or = [
      { orderCode: regex },
      { studentName: regex },
      { mobileNumber: regex },
      { email: regex },
      { trackingId: regex },
      { productCode: regex },
      { 'items.bookCode': regex },
      { 'items.bookName': regex },
    ];
  }

  if (params.bookCode && params.bookCode.trim()) {
    query['items.bookCode'] = params.bookCode.trim().toUpperCase();
  }

  const statusFilter = params.status && params.status !== 'ALL'
    ? { status: params.status }
    : params.outgoingOnly ? { status: { $ne: 'COMPLETED' } } : {};
  const [{ orders, totals }] = await Order.aggregate<{
    orders: Record<string, unknown>[];
    totals: { _id: OrderStatus; count: number; required: number; dispatched: number }[];
  }>([
    { $match: Order.find(query).cast() },
    {
      $set: {
        status: {
          $switch: {
            branches: [
              { case: { $eq: [{ $size: { $ifNull: ['$items', []] } }, 0] }, then: 'PENDING' },
              {
                case: {
                  $allElementsTrue: [{
                    $map: {
                      input: '$items',
                      as: 'item',
                      in: { $gte: [{ $ifNull: ['$$item.dispatchedQuantity', 0] }, '$$item.requiredQuantity'] },
                    },
                  }],
                },
                then: 'COMPLETED',
              },
              {
                case: {
                  $allElementsTrue: [{
                    $map: {
                      input: '$items',
                      as: 'item',
                      in: { $eq: [{ $ifNull: ['$$item.dispatchedQuantity', 0] }, 0] },
                    },
                  }],
                },
                then: 'PENDING',
              },
            ],
            default: 'PARTIALLY_DISPATCHED',
          },
        },
      },
    },
    {
      $facet: {
        orders: [
          { $match: statusFilter },
          { $sort: { createdAt: -1, _id: -1 } },
          { $skip: skip },
          { $limit: limit },
        ],
        totals: [
          {
            $group: {
              _id: '$status',
              count: { $sum: 1 },
              required: { $sum: { $sum: '$items.requiredQuantity' } },
              dispatched: { $sum: { $sum: '$items.dispatchedQuantity' } },
            },
          },
        ],
      },
    },
  ]);

  const pageOrders = await Order.populate(
    orders.map((order) => Order.hydrate(order)),
    { path: 'importBatchId', select: 'originalFileName uploadedAt' }
  );
  const paginatedOrders = pageOrders.map((order: any) => {
    const totalRequired = order.items.reduce((acc: number, item: any) => acc + item.requiredQuantity, 0);
    const totalDispatched = order.items.reduce((acc: number, item: any) => acc + item.dispatchedQuantity, 0);
    const totalPending = Math.max(0, totalRequired - totalDispatched);
    const status = computeOrderStatus(order.items);

    const itemsWithStatus = order.items.map((item: any) => ({
      id: item._id.toString(),
      orderId: order._id.toString(),
      productCode: item.productCode || order.productCode || '',
      productName: item.productName || 'Product',
      bookCode: item.bookCode,
      bookName: item.bookName,
      requiredQuantity: item.requiredQuantity,
      dispatchedQuantity: item.dispatchedQuantity,
      pendingQuantity: Math.max(0, item.requiredQuantity - item.dispatchedQuantity),
      status: computeItemStatus(item.requiredQuantity, item.dispatchedQuantity),
    }));

    return {
      id: order._id.toString(),
      orderCode: order.orderCode || order.productCode,
      productCode: order.productCode,
      studentName: order.studentName,
      mobileNumber: order.mobileNumber,
      email: order.email,
      emailSentAt: order.emailSentAt,
      whatsappSentAt: order.whatsappSentAt,
      trackingId: order.trackingId,
      weight: order.weight || '',
      city: order.city || '',
      address: order.address || '',
      courierName: order.courierName || resolveCourierTracking(order.courierName, order.courierTrackingUrl, order.trackingId).courierName,
      courierTrackingUrl: order.courierTrackingUrl || resolveCourierTracking(order.courierName, order.courierTrackingUrl, order.trackingId).courierTrackingUrl,
      importBatchId: order.importBatchId?._id?.toString() || order.importBatchId?.toString(),
      importBatch: order.importBatchId && typeof order.importBatchId === 'object'
        ? {
            id: order.importBatchId._id?.toString(),
            originalFileName: order.importBatchId.originalFileName,
            uploadedAt: order.importBatchId.uploadedAt,
          }
        : undefined,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      totalRequired,
      totalDispatched,
      totalPending,
      status,
      items: itemsWithStatus,
    };
  });

  let total = 0;
  let allOrdersCount = 0;
  let allRequired = 0;
  let allDispatched = 0;
  for (const group of totals) {
    allOrdersCount += group.count;
    allRequired += group.required;
    allDispatched += group.dispatched;
    const requestedStatus = statusFilter.status;
    const matchesStatus = typeof requestedStatus === 'string'
      ? group._id === requestedStatus
      : !requestedStatus || group._id !== 'COMPLETED';
    if (matchesStatus) total += group.count;
  }
  const allPending = Math.max(0, allRequired - allDispatched);

  const stats = {
    totalOrders: total,
    allOrdersCount,
    ordersInQueue: total,
    totalRequiredCopies: allRequired,
    totalDispatchedCopies: allDispatched,
    totalPendingCopies: allPending,
  };

  return {
    orders: paginatedOrders,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
    stats,
  };
}

export async function markOrderEmailSent(orderId: string, actorUserId: string) {
  const order = await Order.findById(orderId);

  if (!order) {
    throw { statusCode: 404, message: 'Order not found', code: 'ORDER_NOT_FOUND' };
  }

  if (order.emailSentAt) {
    if (order.whatsappSentAt) {
      return {
        id: order._id.toString(),
        emailSentAt: order.emailSentAt,
        whatsappSentAt: order.whatsappSentAt,
        studentName: order.studentName,
        trackingId: order.trackingId,
        emailDelivery: { sent: true, alreadySent: true },
        whatsappDelivery: { sent: true, alreadySent: true },
        alreadySent: true,
      };
    }
  }

  const dispatchItems = order.items.map((item: any) => ({
    bookCode: item.bookCode,
    bookName: item.bookName,
    productName: item.productName,
    requiredQuantity: item.requiredQuantity,
    dispatchedQuantity: item.dispatchedQuantity,
  }));

  const [emailOutcome, whatsappOutcome] = await Promise.allSettled([
    order.emailSentAt
      ? Promise.resolve({ sent: true, alreadySent: true })
      : sendOrderEmail(
          {
            name: order.studentName,
            email: order.email,
            trackingId: order.trackingId,
            orderCode: order.orderCode,
          },
          dispatchItems
        ),
    order.whatsappSentAt
      ? Promise.resolve({ sent: true, alreadySent: true })
      : sendOrderWhatsAppMessage(
          {
            name: order.studentName,
            mobileNumber: order.mobileNumber,
            trackingId: order.trackingId,
            orderCode: order.orderCode,
            courierName: order.courierName || '',
            courierTrackingUrl: order.courierTrackingUrl || '',
            dispatchDate: new Date(),
            email: order.email,
          },
          dispatchItems
        ),
  ]);

  const emailResult =
    emailOutcome.status === 'fulfilled'
      ? emailOutcome.value
      : { sent: false, reason: 'DELIVERY_FAILED', error: String(emailOutcome.reason) };
  const whatsappResult =
    whatsappOutcome.status === 'fulfilled'
      ? whatsappOutcome.value
      : { sent: false, reason: 'DELIVERY_FAILED', error: String(whatsappOutcome.reason) };

  if (!emailResult.sent) {
    const reason = 'reason' in emailResult ? emailResult.reason : 'unknown reason';
    console.warn(`[NOTIFICATION] Email not delivered for order ${order._id}: ${reason}`);
  }
  if (!whatsappResult.sent) {
    const reason = 'reason' in whatsappResult ? whatsappResult.reason : 'unknown reason';
    console.warn(`[NOTIFICATION] WhatsApp not delivered for order ${order._id}: ${reason}`);
  }

  const sentAt = new Date();
  if (emailResult.sent && !order.emailSentAt) order.emailSentAt = sentAt;
  if (whatsappResult.sent && !order.whatsappSentAt) order.whatsappSentAt = sentAt;
  if (emailResult.sent || whatsappResult.sent) await order.save();

  await logAudit({
    actorUserId,
    action: 'ORDER_EMAIL_SENT',
    entityType: 'Order',
    entityId: order._id.toString(),
    metadata: {
      studentName: order.studentName,
      email: order.email,
      mobileNumber: order.mobileNumber,
      trackingId: order.trackingId,
      emailSentAt: order.emailSentAt,
      whatsappSentAt: order.whatsappSentAt,
      emailDelivery: emailResult,
      whatsappDelivery: whatsappResult,
    },
  });

  return {
    id: order._id.toString(),
    emailSentAt: order.emailSentAt,
    whatsappSentAt: order.whatsappSentAt,
    studentName: order.studentName,
    trackingId: order.trackingId,
    emailDelivery: emailResult,
    whatsappDelivery: whatsappResult,
    alreadySent: false,
  };
}

export async function resendDispatchEmail(orderId: string, actorUserId: string) {
  const order = await Order.findById(orderId)
    .populate<{ importBatchId: { uploadedAt: Date } | null }>('importBatchId', 'uploadedAt');
  if (!order) {
    throw { statusCode: 404, message: 'Order not found', code: 'ORDER_NOT_FOUND' };
  }
  if (!order.email) {
    throw { statusCode: 400, message: 'This order has no student email address.', code: 'NO_EMAIL' };
  }

  const emailDelivery = await sendOrderEmail(
    { name: order.studentName, email: order.email, trackingId: order.trackingId, orderCode: order.orderCode },
    order.items,
    buildDispatchEmailDetails(order, order.items, order.importBatchId?.uploadedAt),
  );
  if (emailDelivery.sent) {
    order.emailSentAt = new Date();
    await order.save();
  }

  await logAudit({
    actorUserId,
    action: 'ORDER_DISPATCH_EMAIL_RESEND',
    entityType: 'Order',
    entityId: order.id,
    metadata: { trackingId: order.trackingId, emailDelivery, emailSentAt: order.emailSentAt },
  });
  return { id: order.id, emailSentAt: order.emailSentAt, emailDelivery };
}

export async function retryOrderWhatsApp(orderId: string, actorUserId: string) {
  const order = await Order.findById(orderId);

  if (!order) {
    throw { statusCode: 404, message: 'Order not found', code: 'ORDER_NOT_FOUND' };
  }

  // Older versions could mark a dev fallback as sent. Clear that unverifiable
  // status before an explicit retry so it cannot suppress the webhook attempt.
  order.whatsappSentAt = null;
  await order.save();

  const items = order.items.map((item: any) => ({
    bookCode: item.bookCode,
    bookName: item.bookName,
    productName: item.productName,
    requiredQuantity: item.requiredQuantity,
    dispatchedQuantity: item.dispatchedQuantity,
  }));

  let whatsappDelivery;
  try {
    whatsappDelivery = await sendOrderWhatsAppMessage(
      {
        name: order.studentName,
        mobileNumber: order.mobileNumber,
        trackingId: order.trackingId,
        orderCode: order.orderCode,
        courierName: order.courierName || '',
        courierTrackingUrl: order.courierTrackingUrl || '',
        dispatchDate: new Date(),
        email: order.email,
      },
      items
    );
  } catch (error) {
    whatsappDelivery = {
      sent: false,
      reason: 'DELIVERY_FAILED',
      error: error instanceof Error ? error.message : String(error),
    };
  }

  if (whatsappDelivery.sent) {
    order.whatsappSentAt = new Date();
    await order.save();
  }

  await logAudit({
    actorUserId,
    action: 'ORDER_WHATSAPP_RETRY',
    entityType: 'Order',
    entityId: order._id.toString(),
    metadata: {
      trackingId: order.trackingId,
      whatsappDelivery,
      whatsappSentAt: order.whatsappSentAt,
    },
  });

  return {
    id: order._id.toString(),
    studentName: order.studentName,
    trackingId: order.trackingId,
    whatsappSentAt: order.whatsappSentAt,
    whatsappDelivery,
  };
}

export async function getOrderById(orderId: string) {
  const order = await Order.findById(orderId).populate('importBatchId', 'originalFileName uploadedAt');

  if (!order) {
    throw { statusCode: 404, message: 'Order not found', code: 'ORDER_NOT_FOUND' };
  }

  const totalRequired = order.items.reduce((acc, item) => acc + item.requiredQuantity, 0);
  const totalDispatched = order.items.reduce((acc, item) => acc + item.dispatchedQuantity, 0);
  const totalPending = Math.max(0, totalRequired - totalDispatched);
  const status = computeOrderStatus(order.items);

  // Fetch dispatch logs and verification attempts for this order
  const logs = await DispatchLog.find({ orderId: order._id })
    .populate('employeeId', 'name email')
    .sort({ dispatchedAt: -1 });

  const items = order.items.map((item) => {
    const itemLogs = logs
      .filter((l) => l.orderItemId === item._id.toString())
      .map((l) => ({
        id: l._id.toString(),
        verifiedBookCode: l.verifiedBookCode,
        quantity: l.quantity,
        dispatchedAt: l.dispatchedAt,
        result: l.result,
        employee: l.employeeId,
      }));

    return {
      id: item._id.toString(),
      orderId: order._id.toString(),
      productCode: item.productCode || order.productCode || '',
      productName: item.productName || 'Product',
      bookCode: item.bookCode,
      bookName: item.bookName,
      requiredQuantity: item.requiredQuantity,
      dispatchedQuantity: item.dispatchedQuantity,
      pendingQuantity: Math.max(0, item.requiredQuantity - item.dispatchedQuantity),
      status: computeItemStatus(item.requiredQuantity, item.dispatchedQuantity),
      dispatchLogs: itemLogs,
    };
  });

  return {
    id: order._id.toString(),
    orderCode: order.orderCode || order.productCode,
    productCode: order.productCode,
    studentName: order.studentName,
    mobileNumber: order.mobileNumber,
    email: order.email,
    emailSentAt: order.emailSentAt,
    whatsappSentAt: order.whatsappSentAt,
    trackingId: order.trackingId,
    weight: order.weight || '',
    city: order.city || '',
    address: order.address || '',
    courierName: order.courierName || resolveCourierTracking(order.courierName, order.courierTrackingUrl, order.trackingId).courierName,
    courierTrackingUrl: order.courierTrackingUrl || resolveCourierTracking(order.courierName, order.courierTrackingUrl, order.trackingId).courierTrackingUrl,
    importBatchId: order.importBatchId?._id?.toString() || order.importBatchId?.toString(),
    importBatch: order.importBatchId,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    totalRequired,
    totalDispatched,
    totalPending,
    status,
    items,
  };
}

export async function getDashboardSummary() {
  const todayRange = parseDateFilter('today');
  const [allOrders, totalBatches, todayDispatches] = await Promise.all([
    Order.find().select('items.bookCode items.requiredQuantity items.dispatchedQuantity -_id').lean(),
    ImportBatch.countDocuments({ status: 'COMPLETED' }),
    DispatchLog.countDocuments({
      result: 'SUCCESS',
      dispatchedAt: { $gte: todayRange.startDate, $lte: todayRange.endDate },
    }),
  ]);

  let totalRequired = 0;
  let totalDispatched = 0;
  let completedOrders = 0;
  let partiallyDispatchedOrders = 0;
  let pendingOrders = 0;
  const distinctBookCodes = new Set<string>();

  for (const o of allOrders) {
    const items = (o.items ?? []).map((item) => ({
      bookCode: item.bookCode,
      requiredQuantity: item.requiredQuantity,
      dispatchedQuantity: item.dispatchedQuantity === undefined ? 0 : item.dispatchedQuantity,
    }));
    const oStatus = computeOrderStatus(items);
    if (oStatus === 'COMPLETED') completedOrders++;
    else if (oStatus === 'PARTIALLY_DISPATCHED') partiallyDispatchedOrders++;
    else pendingOrders++;

    for (const item of items) {
      totalRequired += item.requiredQuantity;
      totalDispatched += item.dispatchedQuantity;
      distinctBookCodes.add(item.bookCode);
    }
  }

  const totalPending = Math.max(0, totalRequired - totalDispatched);

  return {
    totalOrders: allOrders.length,
    totalStudents: allOrders.length,
    totalBookTypes: distinctBookCodes.size,
    totalRequiredCopies: totalRequired,
    totalDispatchedCopies: totalDispatched,
    totalPendingCopies: totalPending,
    completedOrders,
    partiallyDispatchedOrders,
    pendingOrders,
    todayDispatches,
    totalImportBatches: totalBatches,
  };
}

// ─── Barcode Sheet Data ───────────────────────────────────────────────────────
// Returns all orders with productCode + bookCodes for barcode print/download page
export async function getMonthlyDispatchReport(month: string) {
  const [year, monthNumber] = month.split('-').map(Number);
  // Midnight in Asia/Kolkata, with an exclusive start of the following month.
  const start = new Date(Date.UTC(year, monthNumber - 1, 1, 0, -330));
  const end = new Date(Date.UTC(year, monthNumber, 1, 0, -330));

  const orderIds = await DispatchLog.distinct('orderId', {
    dispatchedAt: { $gte: start, $lt: end },
    result: 'SUCCESS',
    action: { $ne: 'CANCELLED_AND_RESTOCKED' },
  });

  return Order.find({ _id: { $in: orderIds }, 'items.dispatchedQuantity': { $gt: 0 } })
    .select('trackingId studentName weight courierName -_id')
    .sort({ orderCode: 1 })
    .lean();
}

export async function getBarcodeSheetData(params: {
  batchId?: string;
  search?: string;
  courier?: string;
  date?: string;
  startDate?: string;
  endDate?: string;
  status?: string;
}) {
  const andClauses: any[] = [];
  if (params.batchId) {
    const mongoose = require('mongoose');
    andClauses.push({ importBatchId: new mongoose.Types.ObjectId(params.batchId) });
  }
  if (params.date) {
    const start = new Date(params.date);
    start.setHours(0, 0, 0, 0);
    const end = new Date(params.date);
    end.setHours(23, 59, 59, 999);
    andClauses.push({ createdAt: { $gte: start, $lte: end } });
  } else if (params.startDate || params.endDate) {
    const dateQuery: any = {};
    if (params.startDate) {
      const s = new Date(params.startDate);
      s.setHours(0, 0, 0, 0);
      dateQuery.$gte = s;
    }
    if (params.endDate) {
      const e = new Date(params.endDate);
      e.setHours(23, 59, 59, 999);
      dateQuery.$lte = e;
    }
    andClauses.push({ createdAt: dateQuery });
  }
  if (params.courier && params.courier !== 'ALL') {
    const courierParam = params.courier.trim();
    if (courierParam.toLowerCase() === 'trackon') {
      andClauses.push({
        $or: [
          { courierName: /track[ou]n/i },
          { trackingId: /^50\d+/ },
        ],
      });
    } else if (courierParam.toLowerCase() === 'dtdc') {
      andClauses.push({
        $or: [
          { courierName: /dtdc/i },
          { trackingId: /^[DZBK]\d+/i },
          { $and: [{ courierName: { $in: ['', null] } }, { trackingId: { $not: /^50\d+/ } }, { trackingId: { $not: /IN$/i } }] },
        ],
      });
    } else if (courierParam.toLowerCase() === 'india post' || courierParam.toLowerCase() === 'indiapost') {
      andClauses.push({
        $or: [
          { courierName: /india\s*post|speed\s*post|\bpost\b/i },
          { trackingId: /IN$/i },
        ],
      });
    } else {
      const escapedCourier = courierParam.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      andClauses.push({ courierName: new RegExp(`^${escapedCourier}$`, 'i') });
    }
  }
  if (params.search) {
    const escapedSearch = params.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escapedSearch, 'i');
    andClauses.push({
      $or: [
        { orderCode: regex },
        { studentName: regex },
        { trackingId: regex },
        { courierName: regex },
        { email: regex },
        { productCode: regex },
        { mobileNumber: regex },
        { 'items.productCode': regex },
        { 'items.productName': regex },
        { 'items.bookCode': regex },
        { 'items.bookName': regex },
      ],
    });
  }

  const query = andClauses.length > 0 ? { $and: andClauses } : {};

  const orders = await Order.find(query)
    .select('orderCode productCode studentName mobileNumber email trackingId weight city address courierName courierTrackingUrl items createdAt')
    .sort({ orderCode: 1 });

  return orders.map((order: any) => {
    // Extract distinct products in this order
    const productsMap = new Map<string, string>();
    order.items.forEach((item: any) => {
      const pCode = item.productCode || order.productCode || '';
      const pName = item.productName || 'Product';
      if (!productsMap.has(pCode)) {
        productsMap.set(pCode, pName);
      }
    });

    const products = Array.from(productsMap.entries()).map(([code, name]) => ({
      productCode: code,
      productName: name,
    }));

    const resolvedCourier = resolveCourierTracking(order.courierName, order.courierTrackingUrl, order.trackingId);
    const courierName = order.courierName || resolvedCourier.courierName;
    const courierTrackingUrl = order.courierTrackingUrl || resolvedCourier.courierTrackingUrl;

    if (!order.courierName && courierName) {
      Order.updateOne({ _id: order._id }, { $set: { courierName, courierTrackingUrl } }).exec().catch(() => {});
    }

    return {
      id: order._id.toString(),
      orderCode: order.orderCode || order.productCode,
      productCode: order.productCode,
      products,
      studentName: order.studentName,
      mobileNumber: order.mobileNumber,
      email: order.email,
      trackingId: order.trackingId,
      weight: order.weight || '',
      city: order.city || '',
      address: order.address || '',
      courierName,
      courierTrackingUrl,
      createdAt: order.createdAt,
      totalRequired: order.items.reduce((s: number, i: any) => s + i.requiredQuantity, 0),
      totalDispatched: order.items.reduce((s: number, i: any) => s + i.dispatchedQuantity, 0),
      status: computeOrderStatus(order.items),
      items: order.items.map((item: any) => ({
        id: item._id.toString(),
        productCode: item.productCode || order.productCode || '',
        productName: item.productName || 'Product',
        bookCode: item.bookCode,
        bookName: item.bookName,
        requiredQuantity: item.requiredQuantity,
        dispatchedQuantity: item.dispatchedQuantity,
        pendingQuantity: Math.max(0, item.requiredQuantity - item.dispatchedQuantity),
        status: computeItemStatus(item.requiredQuantity, item.dispatchedQuantity),
      })),
    };
  });
}

export async function clearAllOrders(userId: string) {
  try {
    await Order.collection.dropIndex('productCode_1');
  } catch (e) {}

  const deletedOrders = await Order.deleteMany({});
  const deletedBatches = await ImportBatch.deleteMany({});
  const deletedLogs = await DispatchLog.deleteMany({});
  const deletedAttempts = await VerificationAttempt.deleteMany({});

  await logAudit({
    actorUserId: userId,
    action: 'ALL_ORDERS_CLEARED',
    entityType: 'Order',
    entityId: 'ALL',
    metadata: {
      ordersRemoved: deletedOrders.deletedCount,
      batchesRemoved: deletedBatches.deletedCount,
      logsRemoved: deletedLogs.deletedCount,
      attemptsRemoved: deletedAttempts.deletedCount,
    },
  });

  return {
    message: 'All orders, batches, and dispatch history have been deleted successfully.',
    ordersRemoved: deletedOrders.deletedCount,
    batchesRemoved: deletedBatches.deletedCount,
  };
}

export async function deleteOrders(userId: string, orderIds: string[]) {
  const uniqueIds = Array.from(new Set(orderIds.map((id) => id.trim())));
  if (uniqueIds.length === 0 || uniqueIds.length > 500 || uniqueIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
    throw {
      statusCode: 400,
      message: 'Select between 1 and 500 valid orders to delete.',
      code: 'INVALID_ORDER_IDS',
    };
  }

  const objectIds = uniqueIds.map((id) => new mongoose.Types.ObjectId(id));
  const orders = await Order.find({ _id: { $in: objectIds } }).select('_id');
  if (orders.length !== objectIds.length) {
    throw {
      statusCode: 404,
      message: 'One or more selected orders were not found. Refresh the page and try again.',
      code: 'ORDERS_NOT_FOUND',
    };
  }

  const existingIds = orders.map((order) => order._id);
  const [deletedLogs, deletedAttempts] = await Promise.all([
    DispatchLog.deleteMany({ orderId: { $in: existingIds } }),
    VerificationAttempt.deleteMany({ orderId: { $in: existingIds } }),
  ]);
  const deletedOrders = await Order.deleteMany({ _id: { $in: existingIds } });

  await logAudit({
    actorUserId: userId,
    action: 'ORDERS_BULK_DELETED',
    entityType: 'Order',
    entityId: 'BULK',
    metadata: {
      orderIds: uniqueIds,
      ordersRemoved: deletedOrders.deletedCount,
      logsRemoved: deletedLogs.deletedCount,
      attemptsRemoved: deletedAttempts.deletedCount,
    },
  });

  return {
    message: `${deletedOrders.deletedCount} selected order(s) and their dispatch history deleted. Physical dispatch stock was not restored.`,
    ordersRemoved: deletedOrders.deletedCount,
    logsRemoved: deletedLogs.deletedCount,
    attemptsRemoved: deletedAttempts.deletedCount,
  };
}

export interface AdminUpdateOrderInput {
  pin: string;
  studentName?: string;
  mobileNumber?: string;
  email?: string;
  trackingId?: string;
  courierName?: string;
  weight?: string;
  productCode?: string;
  items?: {
    _id?: string;
    productCode?: string;
    productName?: string;
    bookCode: string;
    bookName: string;
    requiredQuantity: number;
    dispatchedQuantity?: number;
  }[];
}

export async function adminUpdateOrder(
  orderId: string,
  data: AdminUpdateOrderInput,
  adminUser: { id: string; name: string }
) {
  // 1. Verify 4-digit Security PIN first
  await verifySecurityPin(data.pin);

  const order = await Order.findById(orderId);
  if (!order) {
    throw { statusCode: 404, message: 'Order not found', code: 'ORDER_NOT_FOUND' };
  }

  const previousSnapshot = {
    studentName: order.studentName,
    mobileNumber: order.mobileNumber,
    email: order.email,
    trackingId: order.trackingId,
    courierName: order.courierName,
    productCode: order.productCode,
    itemsCount: order.items.length,
  };

  if (data.studentName !== undefined) order.studentName = data.studentName.trim();
  if (data.mobileNumber !== undefined) order.mobileNumber = data.mobileNumber.trim();
  if (data.email !== undefined) order.email = data.email ? data.email.trim().toLowerCase() : null;
  if (data.trackingId !== undefined) order.trackingId = data.trackingId.trim().toUpperCase();
  if (data.courierName !== undefined) order.courierName = data.courierName.trim();
  if (data.weight !== undefined) order.weight = data.weight.trim();
  if (data.productCode !== undefined) order.productCode = data.productCode.trim().toUpperCase();

  if (Array.isArray(data.items) && data.items.length > 0) {
    // If dispatched quantity changed (e.g. reset to 0 or modified), sync BookStock
    for (const newItem of data.items) {
      const existingItem = order.items.find(
        (it) => (newItem._id && it._id.toString() === newItem._id.toString()) || it.bookCode === newItem.bookCode
      );
      if (existingItem) {
        const newDispatched = Math.max(0, Number(newItem.dispatchedQuantity) || 0);
        const oldDispatched = existingItem.dispatchedQuantity || 0;
        const diff = newDispatched - oldDispatched;
        if (diff !== 0) {
          const cleanCode = normalizeBookCode(existingItem.bookCode);
          // diff < 0 means items were returned/cancelled -> add back to warehouse stock!
          await BookStock.findOneAndUpdate(
            { bookCode: cleanCode },
            {
              $inc: {
                availableQuantity: -diff,
                totalDispatched: diff,
              },
            }
          );
        }
      }
    }

    order.items = data.items.map((it) => ({
      _id: it._id ? new mongoose.Types.ObjectId(it._id) : new mongoose.Types.ObjectId(),
      productCode: (it.productCode || order.productCode || '').trim().toUpperCase(),
      productName: it.productName || 'Default Product',
      bookCode: it.bookCode.trim().toUpperCase(),
      bookName: it.bookName.trim(),
      requiredQuantity: Math.max(1, Number(it.requiredQuantity) || 1),
      dispatchedQuantity: Math.max(0, Number(it.dispatchedQuantity) || 0),
    }));
  }

  await order.save();

  await logAudit({
    actorUserId: adminUser.id,
    action: 'ORDER_EDITED_BY_ADMIN',
    entityType: 'Order',
    entityId: order._id.toString(),
    metadata: {
      adminName: adminUser.name,
      previous: previousSnapshot,
      updated: {
        studentName: order.studentName,
        mobileNumber: order.mobileNumber,
        email: order.email,
        trackingId: order.trackingId,
        productCode: order.productCode,
        itemsCount: order.items.length,
      },
    },
  });

  return getOrderById(order._id.toString());
}

export async function cancelOrderDispatch(orderId: string, actorUserId: string) {
  const order = await Order.findById(orderId);
  if (!order) {
    throw { statusCode: 404, message: 'Order nahi mila', code: 'ORDER_NOT_FOUND' };
  }

  let totalRestored = 0;
  const restoredItems: { bookCode: string; restoredQuantity: number }[] = [];

  for (const item of order.items) {
    const qty = item.dispatchedQuantity || 0;
    if (qty > 0) {
      const cleanCode = normalizeBookCode(item.bookCode);
      // Restore physical stock to warehouse
      await BookStock.findOneAndUpdate(
        { bookCode: cleanCode },
        {
          $inc: {
            availableQuantity: qty,
            totalDispatched: -qty,
          },
        }
      );
      item.dispatchedQuantity = 0;
      totalRestored += qty;
      restoredItems.push({ bookCode: cleanCode, restoredQuantity: qty });
    }
  }

  // Cancel logs
  await DispatchLog.updateMany(
    { orderId: order._id },
    { $set: { action: 'CANCELLED_AND_RESTOCKED' } }
  );

  order.emailSentAt = null;
  order.whatsappSentAt = null;
  await order.save();

  await logAudit({
    actorUserId,
    action: 'ORDER_DISPATCH_CANCELLED_STOCK_RESTORED',
    entityType: 'Order',
    entityId: order._id.toString(),
    metadata: {
      orderCode: order.orderCode,
      studentName: order.studentName,
      totalRestored,
      restoredItems,
    },
  });

  return {
    orderId: order._id.toString(),
    totalRestored,
    restoredItems,
    order: await getOrderById(order._id.toString()),
    message: `Order dispatch cancel ho gaya hai aur ${totalRestored} books warehouse stock me wapas add kar di gayi hain.`,
  };
}
