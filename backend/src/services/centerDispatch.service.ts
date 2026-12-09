import { createHash } from 'node:crypto';
import mongoose, { type ClientSession } from 'mongoose';
import { z } from 'zod';
import { BookStock } from '../models/BookStock';
import { CenterDispatch } from '../models/CenterDispatch';
import { ProductCatalog } from '../models/ProductCatalog';
import { normalizeCode } from './stock.service';

export const centerDispatchMobile = z.string().trim().regex(/^\+?[\d\s()-]+$/).refine(
  (value) => /^\d{7,15}$/.test(value.replace(/\D/g, '')),
  'Enter a valid mobile number',
);

const dispatchDetails = z.object({
  recipientType: z.enum(['STUDENT', 'FACULTY', 'OTHER']),
  name: z.string().trim().min(1).max(160),
  email: z.string().trim().email().max(254).or(z.literal('')).default(''),
  mobile: centerDispatchMobile.or(z.literal('')).default(''),
  remark: z.string().trim().min(1).max(1000),
  itemType: z.enum(['PRODUCT', 'BOOK']),
  code: z.string().trim().min(1).max(128).transform(normalizeCode),
  productId: z.string().regex(/^[0-9a-f]{24}$/i).optional(),
  quantity: z.number().int().min(1).max(1000),
  receiptNumber: z.string().trim().max(128).optional(),
});

function validateRecipient({ recipientType, email, mobile }: z.infer<typeof dispatchDetails>, ctx: z.RefinementCtx) {
  if (recipientType === 'FACULTY') return;
  if (!email) ctx.addIssue({ code: 'custom', path: ['email'], message: 'Email is required' });
  if (!mobile) ctx.addIssue({ code: 'custom', path: ['mobile'], message: 'Mobile number is required' });
}

export const centerDispatchInput = dispatchDetails.extend({ requestId: z.string().uuid() }).superRefine(validateRecipient);
export const centerDispatchUpdateInput = dispatchDetails.extend({ revision: z.number().int().nonnegative() }).superRefine(validateRecipient);

type DispatchInput = z.infer<typeof centerDispatchInput>;

const detailFields = dispatchDetails.omit({ receiptNumber: true }).keyof().options;

function requestFingerprint(readField: (field: keyof z.infer<typeof dispatchDetails>) => unknown) {
  const fields = detailFields.map(readField);
  const receiptNumber = readField('receiptNumber');
  // Preserve fingerprints from requests made before receipt numbers were supported.
  if (receiptNumber) fields.push(receiptNumber);
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}

async function resolveBookCodes(details: z.infer<typeof dispatchDetails>, session: ClientSession) {
  if (details.itemType === 'BOOK') return [details.code];

  const products = await ProductCatalog.find({
    productCode: details.code,
    isActive: { $ne: false },
    ...(details.productId ? { _id: details.productId } : {}),
  }).limit(2).session(session);

  if (products.length > 1) {
    throw { statusCode: 409, code: 'AMBIGUOUS_PRODUCT', message: 'Multiple products use this code. Select the exact product from the dropdown.' };
  }
  const codes = [...new Set((products[0]?.books ?? []).map(normalizeCode).filter(Boolean))].sort();
  if (!codes.length) {
    throw { statusCode: 400, code: 'EMPTY_PRODUCT', message: 'This active product has no books configured.' };
  }
  return codes;
}

export async function dispatchFromCenter(userId: string, input: DispatchInput) {
  const { requestId, ...details } = input;
  const fingerprint = requestFingerprint(field => details[field]);
  const readExisting = async () => {
    const existing = await CenterDispatch.findById(requestId);
    if (!existing) return null;
    const sameRequest = existing.createFingerprint
      ? existing.createFingerprint === fingerprint
      : Object.entries(details).every(([field, value]) =>
        field === 'receiptNumber' ? (existing.receiptNumber ?? '') === (value ?? '') : existing.get(field) === value);
    if (existing.dispatchedBy.toString() !== userId || !sameRequest) {
      throw { statusCode: 409, code: 'REQUEST_CONFLICT', message: 'This dispatch request has already been used.' };
    }
    return existing;
  };

  const existing = await readExisting();
  if (existing) return existing;

  try {
    return await mongoose.connection.transaction(async (session) => {
      const bookCodes = await resolveBookCodes(details, session);

      const books = [];
      for (const bookCode of bookCodes) {
        const stock = await BookStock.findOneAndUpdate(
          { bookCode, isActive: { $ne: false } },
          { $inc: { availableQuantity: -details.quantity, totalDispatched: details.quantity } },
          { new: true, session },
        );
        if (!stock) {
          throw { statusCode: 409, code: 'BOOK_UNAVAILABLE', message: `Book ${bookCode} is missing from the stock catalog or inactive.` };
        }
        books.push({ bookCode, bookName: stock.bookName, quantity: details.quantity, remainingStock: stock.availableQuantity });
      }

      const [dispatch] = await CenterDispatch.create([{ _id: requestId, ...details, books, dispatchedBy: userId, createFingerprint: fingerprint }], { session });
      return dispatch;
    });
  } catch (error) {
    // A simultaneous retry may have committed while this transaction was running.
    const committed = await readExisting();
    if (committed) return committed;
    throw error;
  }
}

export async function getCenterDispatch(id: string) {
  const dispatch = await CenterDispatch.findById(id).select('-createFingerprint').lean();
  if (!dispatch) {
    throw { statusCode: 404, code: 'DISPATCH_NOT_FOUND', message: 'Center dispatch not found.' };
  }
  return { ...dispatch, revision: dispatch.revision ?? 0 };
}

export async function updateCenterDispatch(userId: string, id: string, input: z.infer<typeof centerDispatchUpdateInput>) {
  const { revision, ...details } = input;

  return mongoose.connection.transaction(async (session) => {
    const dispatch = await CenterDispatch.findById(id).session(session);
    if (!dispatch) {
      throw { statusCode: 404, code: 'DISPATCH_NOT_FOUND', message: 'Center dispatch not found.' };
    }
    if ((dispatch.revision ?? 0) !== revision) {
      throw { statusCode: 409, code: 'STALE_DISPATCH', message: 'This dispatch has changed. Reopen it to see the latest details.' };
    }

    const previousBooks = new Map(dispatch.books.map(book => [book.bookCode, book]));
    const sameItem = dispatch.itemType === details.itemType && dispatch.code === details.code &&
      (dispatch.productId ?? undefined) === details.productId;
    // Retain the original bundle contents if the item itself has not changed.
    const desiredCodes = new Set(sameItem ? previousBooks.keys() : await resolveBookCodes(details, session));
    const affectedCodes = [...new Set([...previousBooks.keys(), ...desiredCodes])].sort();
    const books = [];

    for (const bookCode of affectedCodes) {
      const previous = previousBooks.get(bookCode);
      const quantity = desiredCodes.has(bookCode) ? details.quantity : 0;
      const difference = quantity - (previous?.quantity ?? 0);
      if (difference === 0) {
        if (previous) books.push(previous.toObject());
        continue;
      }

      const stock = await BookStock.findOneAndUpdate(
        {
          bookCode,
          ...(difference > 0 ? { isActive: { $ne: false } } : { totalDispatched: { $gte: -difference } }),
        },
        { $inc: { availableQuantity: -difference, totalDispatched: difference } },
        { new: true, session },
      );
      if (!stock) {
        throw { statusCode: 409, code: 'BOOK_UNAVAILABLE', message: `Stock for ${bookCode} could not be adjusted. Check the stock catalog and retry.` };
      }
      if (quantity) books.push({ bookCode, bookName: stock.bookName, quantity, remainingStock: stock.availableQuantity });
    }

    const fingerprint = dispatch.createFingerprint ?? requestFingerprint(field => dispatch.get(field));
    dispatch.set({
      ...details,
      productId: details.productId,
      books,
      revision: revision + 1,
      updatedBy: userId,
      createFingerprint: fingerprint,
    });
    await dispatch.save({ session });
    return { id: dispatch.id, books: dispatch.books };
  });
}

export async function listCenterDispatches(page: number, bookCode?: string, mobile?: string) {
  const limit = 25;
  const bookFilter = bookCode ? { 'books.bookCode': normalizeCode(bookCode) } : {};
  const digits = mobile?.replace(/\D/g, '');
  // Accept legacy local numbers with a trunk zero as well as Indian international prefixes.
  const localNumber = digits?.replace(/^(?:0|(?:00)?91)(?=\d{10}$)/, '');
  const separators = '[ ()\\s-]*';
  const indianPrefix = `(?:(?:0${separators}0${separators})?9${separators}1${separators}|0${separators})?`;
  const mobilePattern = localNumber && new RegExp(
    `^\\+?${separators}${localNumber.length === 10 ? indianPrefix : ''}${localNumber.split('').join(separators)}${separators}$`,
  );
  const filter = {
    ...bookFilter,
    ...(mobilePattern ? { recipientType: 'STUDENT', mobile: mobilePattern } : {}),
  };
  const [rows, total, totals] = await Promise.all([
    CenterDispatch.find(filter).select('-email -mobile -createFingerprint').sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit).limit(limit).lean(),
    CenterDispatch.countDocuments(filter),
    CenterDispatch.aggregate<{ copies: number }>([
      { $match: filter },
      { $unwind: '$books' },
      { $match: bookFilter },
      { $group: { _id: null, copies: { $sum: '$books.quantity' } } },
    ]),
  ]);
  return { rows, total, page, limit, copies: totals[0]?.copies ?? 0 };
}
