import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app';
import { connectDatabase, disconnectDatabase } from '../src/config/db';
import { Order, BookStock } from '../src/models';

describe('Dispatch by book code when the order has no product code', () => {
  let adminToken = '';
  const trackingId = 'NOPRODUCTCODETEST';
  const orderCode = 'NOPRD-TEST-0001';
  const bookCodes = ['NOPRD-BOOK-A', 'NOPRD-BOOK-B'];
  // Stored as it can arrive from Excel: an en dash and a zero-width space.
  const storedOddCode = 'NOPRD\u2013BOOK\u200B-C';
  const stockCodes = [...bookCodes, storedOddCode.toUpperCase()];

  beforeAll(async () => {
    await connectDatabase();
    const res = await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: 'Admin@123' });
    adminToken = res.body.data.token;
    await Order.deleteMany({ trackingId });
    await BookStock.deleteMany({ bookCode: { $in: stockCodes } });
  });

  afterAll(async () => {
    await Order.deleteMany({ trackingId });
    await BookStock.deleteMany({ bookCode: { $in: stockCodes } });
    await disconnectDatabase();
  });

  it('dispatches every book by scanning its book code', async () => {
    const order = await Order.create({
      orderCode,
      productCode: '',
      studentName: 'No Product Student',
      mobileNumber: '9000000001',
      trackingId,
      importBatchId: new mongoose.Types.ObjectId(),
      items: [...bookCodes, storedOddCode].map((bookCode) => ({
        productCode: '',
        bookCode,
        bookName: `Book ${bookCode}`,
        requiredQuantity: 1,
        dispatchedQuantity: 0,
      })),
    });

    const auth = `Bearer ${adminToken}`;
    // Load the order by its student code, then scan each book code, as the dispatch box does.
    const loaded = await request(app).post('/api/dispatch/verify').set('Authorization', auth)
      .send({ enteredCode: orderCode, enteredBookCode: orderCode });
    expect(loaded.status, JSON.stringify(loaded.body)).toBe(200);

    // The odd code is typed with a normal hyphen, as on the sticker.
    for (const code of [...bookCodes, 'noprd-book-c']) {
      const scan = await request(app).post('/api/dispatch/verify').set('Authorization', auth)
        .send({ orderId: order._id.toString(), enteredCode: code, enteredBookCode: code });
      expect(scan.status, JSON.stringify(scan.body)).toBe(200);
    }

    const after = await Order.findById(order._id);
    expect(after!.items.every((i: any) => i.dispatchedQuantity === i.requiredQuantity)).toBe(true);
  });
});
