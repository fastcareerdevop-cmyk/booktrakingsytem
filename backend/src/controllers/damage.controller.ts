import { NextFunction, Response } from 'express';
import mongoose, { ClientSession } from 'mongoose';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/auth';
import { BookStock } from '../models/BookStock';
import { DamagedBook, damageSources } from '../models/DamagedBook';
import { errorResponse, successResponse } from '../utils/response';

const entrySchema = z.object({
  entryId: z.string().uuid(),
  bookCode: z.string().trim().min(1).max(100).transform((code) => code.toUpperCase()),
  bookName: z.string().trim().min(1).max(250),
  quantity: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  source: z.enum(damageSources),
  deductFromMainStock: z.boolean(),
  confirmedDeduction: z.boolean(),
}).refine(
  (entry) => !entry.deductFromMainStock || (entry.source !== 'COURIER' && entry.confirmedDeduction),
  { message: 'Main stock deductions require confirmation and are only available for printer damage and other damage.' }
);

export async function listDamageBooks(_req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const books = await BookStock.find({}, { _id: 0, bookCode: 1, bookName: 1 }).sort({ bookCode: 1 }).lean();
    return successResponse(res, 'Damage book catalog retrieved', books);
  } catch (error) {
    next(error);
  }
}

export async function getDamageTotals(_req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const totals = await DamagedBook.aggregate<{ bookCode: string; quantity: number }>([
      { $group: { _id: '$bookCode', quantity: { $sum: '$quantity' } } },
      { $project: { _id: 0, bookCode: '$_id', quantity: 1 } },
    ]);
    return successResponse(res, 'Damage stock totals retrieved', totals);
  } catch (error) {
    next(error);
  }
}

export async function listDamage(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const page = z.coerce.number().int().min(1).max(1_000_000).parse(req.query.page ?? 1);
    const pageSize = 25;
    const [entries, total] = await Promise.all([
      DamagedBook.find().sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
      DamagedBook.countDocuments(),
    ]);
    return successResponse(res, 'Damage entries retrieved', { entries, total, pageSize });
  } catch (error) {
    next(error);
  }
}

export async function addDamage(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const { entryId, bookCode, bookName, quantity, source, deductFromMainStock } = entrySchema.parse(req.body);
    const entry = {
      _id: entryId,
      bookCode,
      bookName,
      quantity,
      source,
      deductedFromMainStock: deductFromMainStock,
      recordedBy: new mongoose.Types.ObjectId(req.user!.id),
    };

    const saveEntry = async (session?: ClientSession) => {
      const result = await DamagedBook.updateOne(
        { _id: entryId },
        { $setOnInsert: entry },
        { upsert: true, session, timestamps: false, setDefaultsOnInsert: false }
      );
      if (!result.upsertedCount || !deductFromMainStock) return;

      const stock = await BookStock.updateOne(
        { bookCode, availableQuantity: { $gte: quantity } },
        { $inc: { availableQuantity: -quantity } },
        { session }
      );
      if (!stock.matchedCount) {
        throw Object.assign(new Error('There are not enough copies of this book in main stock.'), {
          statusCode: 409,
          code: 'INSUFFICIENT_MAIN_STOCK',
        });
      }
    };

    const now = new Date();
    Object.assign(entry, { createdAt: now, updatedAt: now });

    if (deductFromMainStock) {
      await mongoose.connection.transaction(saveEntry);
    } else {
      await saveEntry();
    }

    const saved = await DamagedBook.findById(entryId).orFail().lean();
    if (saved.recordedBy.toString() !== entry.recordedBy.toString() ||
        saved.bookCode !== bookCode || saved.bookName !== bookName || saved.quantity !== quantity ||
        saved.source !== source || saved.deductedFromMainStock !== deductFromMainStock) {
      return errorResponse(res, 'This entry ID has already been used.', 'DAMAGE_ENTRY_CONFLICT', 409);
    }
    return successResponse(res, 'Damage entry saved', saved, 201);
  } catch (error) {
    next(error);
  }
}
