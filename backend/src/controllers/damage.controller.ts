import { NextFunction, Response } from 'express';
import mongoose, { ClientSession } from 'mongoose';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/auth';
import { BookStock } from '../models/BookStock';
import { DamagedBook, damageSources } from '../models/DamagedBook';
import { errorResponse, successResponse } from '../utils/response';

const damageFields = z.object({
  bookCode: z.string().trim().min(1).max(100).transform((code) => code.toUpperCase()),
  bookName: z.string().trim().min(1).max(250),
  quantity: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  source: z.enum(damageSources),
  sourceDetail: z.string().trim().max(250).default(''),
  deductFromMainStock: z.boolean(),
  confirmedDeduction: z.boolean(),
});

function deductionConfirmed(entry: z.infer<typeof damageFields>) {
  return !entry.deductFromMainStock || (entry.source !== 'COURIER' && entry.confirmedDeduction);
}
const deductionMessage = 'Main stock deductions require confirmation and are only available for printer damage and other damage.';
const entrySchema = damageFields.extend({ entryId: z.string().uuid() }).refine(deductionConfirmed, deductionMessage);
const versionSchema = z.object({ updatedAt: z.string().datetime().transform((value) => new Date(value)) });
const editSchema = damageFields.merge(versionSchema).refine(deductionConfirmed, deductionMessage);

async function adjustMainStock(bookCode: string, change: number, session?: ClientSession) {
  if (!change) return;
  const stock = await BookStock.updateOne(
    change < 0 ? { bookCode, availableQuantity: { $gte: -change } } : { bookCode },
    { $inc: { availableQuantity: change } },
    { session }
  );
  if (!stock.matchedCount) {
    throw Object.assign(new Error(change < 0
      ? 'There are not enough copies of this book in main stock.'
      : 'This book no longer exists in main stock, so its deduction cannot be reversed.'), {
      statusCode: 409,
      code: change < 0 ? 'INSUFFICIENT_MAIN_STOCK' : 'MAIN_STOCK_BOOK_MISSING',
    });
  }
}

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
    const { entryId, bookCode, bookName, quantity, source, sourceDetail, deductFromMainStock } = entrySchema.parse(req.body);
    const entry = {
      _id: entryId,
      bookCode,
      bookName,
      quantity,
      source,
      sourceDetail,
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

      await adjustMainStock(bookCode, -quantity, session);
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
        saved.source !== source || (saved.sourceDetail ?? '') !== sourceDetail || saved.deductedFromMainStock !== deductFromMainStock) {
      return errorResponse(res, 'This entry ID has already been used.', 'DAMAGE_ENTRY_CONFLICT', 409);
    }
    return successResponse(res, 'Damage entry saved', saved, 201);
  } catch (error) {
    next(error);
  }
}

async function mutateDamage(req: AuthenticatedRequest, res: Response, next: NextFunction, remove: boolean) {
  try {
    const entryId = z.string().uuid().parse(req.params.id);
    const changes = remove ? null : editSchema.parse(req.body);
    const { updatedAt } = changes ?? versionSchema.parse(req.body);
    const previous = await DamagedBook.findOne({ _id: entryId, updatedAt }).lean();
    if (!previous) {
      return errorResponse(res, 'This entry has changed or been deleted. Refresh the list and try again.', 'DAMAGE_ENTRY_CONFLICT', 409);
    }

    const oldDeduction = previous.deductedFromMainStock ? previous.quantity : 0;
    const newDeduction = changes?.deductFromMainStock ? changes.quantity : 0;
    const update = async (session?: ClientSession) => {
      const filter = { _id: entryId, updatedAt };
      const applied = changes
        ? (await DamagedBook.updateOne(filter, {
            $set: {
              bookCode: changes.bookCode,
              bookName: changes.bookName,
              quantity: changes.quantity,
              source: changes.source,
              sourceDetail: changes.sourceDetail,
              deductedFromMainStock: changes.deductFromMainStock,
              updatedAt: new Date(Math.max(Date.now(), updatedAt.getTime() + 1)),
            },
          }, { session, timestamps: false })).matchedCount
        : (await DamagedBook.deleteOne(filter, { session })).deletedCount;
      if (!applied) {
        throw Object.assign(new Error('This entry has changed or been deleted. Refresh the list and try again.'), {
          statusCode: 409, code: 'DAMAGE_ENTRY_CONFLICT',
        });
      }

      if (changes?.bookCode === previous.bookCode) {
        await adjustMainStock(previous.bookCode, oldDeduction - newDeduction, session);
      } else {
        await adjustMainStock(previous.bookCode, oldDeduction, session);
        if (changes) await adjustMainStock(changes.bookCode, -newDeduction, session);
      }
    };

    if (oldDeduction || newDeduction) {
      await mongoose.connection.transaction(update);
    } else {
      await update();
    }
    return successResponse(res, remove ? 'Damage entry deleted' : 'Damage entry updated');
  } catch (error) {
    next(error);
  }
}

export function editDamage(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  return mutateDamage(req, res, next, false);
}

export function deleteDamage(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  return mutateDamage(req, res, next, true);
}
