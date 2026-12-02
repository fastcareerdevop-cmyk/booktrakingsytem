import mongoose from 'mongoose';
import { z } from 'zod';
import { BookStock } from '../models/BookStock';
import { CenterDispatch } from '../models/CenterDispatch';
import { ProductCatalog } from '../models/ProductCatalog';
import { normalizeCode } from './stock.service';

export const centerDispatchInput = z.object({
  requestId: z.string().uuid(),
  recipientType: z.enum(['STUDENT', 'FACULTY', 'OTHER']),
  name: z.string().trim().min(1).max(160),
  email: z.string().trim().email().max(254).or(z.literal('')).default(''),
  mobile: z.string().trim().regex(/^\+?[\d\s()-]+$/).refine(
    (value) => value.replace(/\D/g, '').length >= 7 && value.replace(/\D/g, '').length <= 15,
    'Enter a valid mobile number',
  ).or(z.literal('')).default(''),
  remark: z.string().trim().min(1).max(1000),
  itemType: z.enum(['PRODUCT', 'BOOK']),
  code: z.string().trim().min(1).max(128).transform(normalizeCode),
  productId: z.string().regex(/^[0-9a-f]{24}$/i).optional(),
  quantity: z.number().int().min(1).max(1000),
}).superRefine(({ recipientType, email, mobile }, ctx) => {
  if (recipientType === 'FACULTY') return;
  if (!email) ctx.addIssue({ code: 'custom', path: ['email'], message: 'Email is required' });
  if (!mobile) ctx.addIssue({ code: 'custom', path: ['mobile'], message: 'Mobile number is required' });
});

type DispatchInput = z.infer<typeof centerDispatchInput>;

export async function dispatchFromCenter(userId: string, input: DispatchInput) {
  const { requestId, ...details } = input;
  const readExisting = async () => {
    const existing = await CenterDispatch.findById(requestId);
    if (!existing) return null;
    const sameRequest = Object.entries(details).every(([field, value]) => existing.get(field) === value);
    if (existing.dispatchedBy.toString() !== userId || !sameRequest) {
      throw { statusCode: 409, code: 'REQUEST_CONFLICT', message: 'This dispatch request has already been used.' };
    }
    return existing;
  };

  const existing = await readExisting();
  if (existing) return existing;

  try {
    return await mongoose.connection.transaction(async (session) => {
      let bookCodes = [details.code];
      if (details.itemType === 'PRODUCT') {
        const products = await ProductCatalog.find({
          productCode: details.code,
          isActive: { $ne: false },
          ...(details.productId ? { _id: details.productId } : {}),
        }).limit(2).session(session);
        if (products.length > 1) {
          throw { statusCode: 409, code: 'AMBIGUOUS_PRODUCT', message: 'Multiple products use this code. Select the exact product from the dropdown.' };
        }
        bookCodes = [...new Set((products[0]?.books ?? []).map(normalizeCode).filter(Boolean))].sort();
        if (!bookCodes.length) {
          throw { statusCode: 400, code: 'EMPTY_PRODUCT', message: 'This active product has no books configured.' };
        }
      }

      const books = [];
      for (const bookCode of bookCodes) {
        const stock = await BookStock.findOneAndUpdate(
          { bookCode, isActive: { $ne: false }, availableQuantity: { $gte: details.quantity } },
          { $inc: { availableQuantity: -details.quantity, totalDispatched: details.quantity } },
          { new: true, session },
        );
        if (!stock) {
          throw { statusCode: 409, code: 'INSUFFICIENT_STOCK', message: `Book ${bookCode} is inactive, missing, or has insufficient stock for ${details.quantity} copies.` };
        }
        books.push({ bookCode, bookName: stock.bookName, quantity: details.quantity, remainingStock: stock.availableQuantity });
      }

      const [dispatch] = await CenterDispatch.create([{ _id: requestId, ...details, books, dispatchedBy: userId }], { session });
      return dispatch;
    });
  } catch (error) {
    // A simultaneous retry may have committed while this transaction was running.
    const committed = await readExisting();
    if (committed) return committed;
    throw error;
  }
}

export async function listCenterDispatches(page: number, bookCode?: string) {
  const limit = 25;
  const filter = bookCode ? { 'books.bookCode': normalizeCode(bookCode) } : {};
  const [rows, total, totals] = await Promise.all([
    CenterDispatch.find(filter).select('-email -mobile').sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit).limit(limit).lean(),
    CenterDispatch.countDocuments(filter),
    CenterDispatch.aggregate<{ copies: number }>([
      { $match: filter },
      { $unwind: '$books' },
      { $match: filter },
      { $group: { _id: null, copies: { $sum: '$books.quantity' } } },
    ]),
  ]);
  return { rows, total, page, limit, copies: totals[0]?.copies ?? 0 };
}
