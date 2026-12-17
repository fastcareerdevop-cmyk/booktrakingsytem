import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { CenterDispatch } from '../src/models/CenterDispatch';
import app from '../src/app';
import { connectDatabase, disconnectDatabase } from '../src/config/db';
import { Order, DispatchLog, VerificationAttempt, ImportBatch, BookStock, ProductCatalog, AuditLog } from '../src/models';
import ExcelJS from 'exceljs';
import { ENV } from '../src/config/env';
import * as emailService from '../src/services/email.service';

describe('FAST DISPATCH PRO Backend API Tests (MongoDB & Mongoose)', () => {
  let adminToken = '';
  let employeeToken = '';

  beforeAll(async () => {
    await connectDatabase();

    // Log in as Admin
    const adminRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'Admin@123' });

    expect(adminRes.status).toBe(200);
    expect(adminRes.body.data.token).toBeDefined();
    adminToken = adminRes.body.data.token;

    // Log in as Employee
    const empRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'emp1@example.com', password: 'Emp@123' });

    expect(empRes.status).toBe(200);
    expect(empRes.body.data.token).toBeDefined();
    employeeToken = empRes.body.data.token;
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  it('finds student dispatches by mobile across stored formats and combines the book filter', async () => {
    const studentId = randomUUID();
    const facultyId = randomUUID();
    const details = {
      name: 'Mobile search fixture',
      mobile: '0 (78789) 01234',
      email: 'center-search@example.com',
      remark: 'Test dispatch',
      itemType: 'PRODUCT',
      code: 'TEST-BUNDLE',
      quantity: 1,
      dispatchedBy: new mongoose.Types.ObjectId(),
      books: [
        { bookCode: 'SEARCH-1', bookName: 'First book', quantity: 1, remainingStock: 4 },
        { bookCode: 'SEARCH-2', bookName: 'Second book', quantity: 1, remainingStock: 4 },
      ],
    };
    try {
      await CenterDispatch.create([
        { ...details, _id: studentId, recipientType: 'STUDENT' },
        { ...details, _id: facultyId, recipientType: 'FACULTY' },
      ]);
      const auth = `Bearer ${adminToken}`;
      const result = await request(app).post('/api/center-dispatches/search/mobile').set('Authorization', auth)
        .send({ mobile: '+91 7878901234', bookCode: 'search-1' });
      expect(result.status).toBe(200);
      expect(result.body.data.total).toBe(1);
      expect(result.body.data.copies).toBe(1);
      expect(result.body.data.rows[0]).toMatchObject({ _id: studentId, name: details.name });
      expect(result.body.data.rows[0]).not.toHaveProperty('mobile');

      const view = await request(app).get(`/api/center-dispatches/${studentId}`).set('Authorization', auth);
      expect(view.status).toBe(200);
      expect(view.body.data).toMatchObject({ mobile: details.mobile, email: details.email });
    } finally {
      await CenterDispatch.deleteMany({ _id: { $in: [studentId, facultyId] } });
    }
  });

  it('searches dispatch inquiry by name, mobile and email and protects student details', async () => {
    const order = await Order.create({
      orderCode: 'INQUIRY-TEST-' + randomUUID(),
      studentName: 'Inquiry Example (Student)',
      mobileNumber: '+91 (78789) 02021',
      email: 'dispatch-inquiry@example.test',
      trackingId: 'INQUIRY-TRACK',
      courierName: 'DTDC',
      courierTrackingUrl: 'https://example.test/tracking',
      city: 'Indore',
      address: 'Example address',
      dispatchDate: '2026-12-10',
      createdAt: new Date('2026-12-08T18:30:00.000Z'),
      importBatchId: new mongoose.Types.ObjectId(),
      items: [{ bookCode: 'INQUIRY-BOOK', bookName: 'Inquiry Book', requiredQuantity: 2, dispatchedQuantity: 1 }],
    });
    try {
      const url = '/api/orders/dispatch-inquiry';
      const adminAuth = `Bearer ${adminToken}`;
      for (const filters of [
        { name: '(student)' }, { mobile: '7878902021' },
        { email: 'DISPATCH-INQUIRY@EXAMPLE.TEST' },
        { trackingId: '  inquiry-track  ' },
        { trackingId: 'INQUIRY-TRACK', fromDate: '2026-12-10', toDate: '2026-12-10' },
        { name: 'inquiry example', mobile: '07878902021' },
      ]) {
        const result = await request(app).post(url).set('Authorization', adminAuth).send(filters);
        expect(result.status).toBe(200);
        expect(result.headers['cache-control']).toBe('no-store');
        expect(result.body.data.orders).toContainEqual(expect.objectContaining({
          id: order.id,
          trackingId: 'INQUIRY-TRACK',
          address: 'Example address',
          dispatchDate: '2026-12-10',
          status: 'PARTIALLY_DISPATCHED',
          items: [expect.objectContaining({ bookName: 'Inquiry Book', requiredQuantity: 2, dispatchedQuantity: 1 })],
        }));
      }
      const onDispatchDate = await request(app).post(url).set('Authorization', adminAuth)
        .send({ fromDate: '2026-12-10', toDate: '2026-12-10' });
      expect(onDispatchDate.status).toBe(200);
      expect(onDispatchDate.body.data.orders).toContainEqual(expect.objectContaining({ id: order.id }));

      const beforeDispatch = await request(app).post(url).set('Authorization', adminAuth)
        .send({ email: order.email, toDate: '2026-12-09' });
      expect(beforeDispatch.body.data.total).toBe(0);

      await Order.updateOne({ _id: order._id }, { $unset: { dispatchDate: 1 } });
      const onCreatedDate = await request(app).post(url).set('Authorization', adminAuth)
        .send({ email: order.email, fromDate: '2026-12-09', toDate: '2026-12-09' });
      expect(onCreatedDate.body.data.total).toBe(1);

      const invalidDates = await request(app).post(url).set('Authorization', adminAuth)
        .send({ fromDate: '2026-12-10', toDate: '2026-12-09' });
      expect(invalidDates.status).toBe(400);
      const empty = await request(app).post(url).set('Authorization', adminAuth).send({});
      expect(empty.status).toBe(400);
      const mismatch = await request(app).post(url).set('Authorization', adminAuth)
        .send({ name: 'inquiry example', email: 'another@example.test' });
      expect(mismatch.body.data.total).toBe(0);
      const denied = await request(app).post(url).set('Authorization', `Bearer ${employeeToken}`)
        .send({ mobile: '7878902021' });
      expect(denied.status).toBe(403);
      expect(denied.body.code).toBe('PAGE_ACCESS_DENIED');
    } finally {
      await Order.deleteOne({ _id: order._id });
    }
  });

  it('resends the dispatch template without changing WhatsApp or clearing an earlier send on failure', async () => {
    const previousSend = new Date('2026-12-01T04:00:00Z');
    const order = await Order.create({
      orderCode: 'RESEND-TEST-' + randomUUID(), studentName: 'Resend Student', mobileNumber: '7878902021',
      email: 'resend-student@example.test', trackingId: 'RESEND-TRACK', courierName: 'DTDC',
      courierTrackingUrl: 'https://example.test/tracking', dispatchDate: '2026-12-02',
      emailSentAt: previousSend, whatsappSentAt: previousSend, importBatchId: new mongoose.Types.ObjectId(),
      items: [{ bookCode: 'RESEND-BOOK', bookName: 'Resend Book', productName: 'Resend Course', requiredQuantity: 1, dispatchedQuantity: 1 }],
    });
    const email = vi.spyOn(emailService, 'sendOrderEmail');
    try {
      const endpoint = `/api/orders/${order.id}/resend-dispatch-email`;
      const unauthorized = await request(app).post(endpoint).set('Authorization', `Bearer ${employeeToken}`);
      expect(unauthorized.status).toBe(403);
      expect(email).not.toHaveBeenCalled();
      const resend = () => request(app).post(endpoint).set('Authorization', `Bearer ${adminToken}`);

      email.mockResolvedValueOnce({ sent: false, reason: 'PROVIDER_REJECTED' });
      const failed = await resend();
      expect(failed.status).toBe(200);
      expect(failed.body.data).toMatchObject({
        emailSentAt: previousSend.toISOString(), emailDelivery: { sent: false },
      });

      email.mockResolvedValueOnce({ sent: true, messageId: 'resend-id', fallback: false });
      const sent = await resend();
      expect(sent.status).toBe(200);
      expect(sent.body.data.emailDelivery.sent).toBe(true);
      expect(email).toHaveBeenLastCalledWith(
        expect.objectContaining({ email: order.email, trackingId: 'RESEND-TRACK' }),
        expect.any(Array),
        { dispatchDate: '02-12-26', courierName: 'DTDC', courierTrackingUrl: 'https://example.test/tracking', consignment: 'Resend Course' },
      );
      const saved = await Order.findById(order.id);
      expect(saved?.emailSentAt?.getTime()).toBeGreaterThan(previousSend.getTime());
      expect(saved?.whatsappSentAt).toEqual(previousSend);
    } finally {
      email.mockRestore();
      await Order.deleteOne({ _id: order._id });
      await AuditLog.deleteMany({ entityId: order.id });
    }
  });

  describe('1. Authentication & Role Permissions', () => {
    it('should reject invalid credentials with 401', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'admin@example.com', password: 'WrongPassword' });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('INVALID_CREDENTIALS');
    });

    it('should allow Admin to access admin-only endpoints', async () => {
      const res = await request(app)
        .get('/api/reports/summary')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('should block Employee from accessing reports without the page permission', async () => {
      const res = await request(app)
        .get('/api/reports/summary')
        .set('Authorization', `Bearer ${employeeToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('PAGE_ACCESS_DENIED');
    });

    it('should block Employee from viewing all orders endpoint', async () => {
      const res = await request(app)
        .get('/api/orders')
        .set('Authorization', `Bearer ${employeeToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('should allow Employee to view outgoing orders', async () => {
      const res = await request(app)
        .get('/api/orders/outgoing')
        .set('Authorization', `Bearer ${employeeToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.orders)).toBe(true);
    });
  });

  describe('Book barcode updates', () => {
    it('updates the barcode sheet, stock, catalog and dispatch after editing a book', async () => {
      const token = `Bearer ${adminToken}`;
      const trackingId = new mongoose.Types.ObjectId().toString().toUpperCase();
      const oldCode = `OLD-${trackingId}`;
      const newCode = `NEW-${trackingId}`;
      const order = await Order.create({
        orderCode: trackingId,
        trackingId,
        studentName: 'Book Rename Test',
        mobileNumber: '9000000000',
        importBatchId: new mongoose.Types.ObjectId(),
        items: [{ bookCode: oldCode, bookName: 'Old title', requiredQuantity: 2, dispatchedQuantity: 1 }],
      });
      const book = await BookStock.create({
        bookCode: oldCode, bookName: 'Old title', availableQuantity: 2, totalInward: 3, totalDispatched: 1,
      });
      const product = await ProductCatalog.create({ productCode: trackingId, productName: 'Test bundle', books: [oldCode] });
      const log = await DispatchLog.create({
        orderId: order._id,
        orderItemId: order.items[0]._id.toString(),
        employeeId: new mongoose.Types.ObjectId(),
        verifiedBookCode: oldCode,
        dispatchedAt: new Date(),
      });

      try {
        const rename = await request(app)
          .put(`/api/stock/book/${oldCode}`)
          .set('Authorization', token)
          .send({ bookCode: newCode, bookName: 'New title' });
        expect(rename.status).toBe(200);
        const renamedBook = await BookStock.findById(book._id);
        expect(renamedBook).toMatchObject({ bookCode: newCode, bookName: 'New title', availableQuantity: 2 });
        expect((await ProductCatalog.findById(product._id))?.books).toEqual([newCode]);
        expect(await DispatchLog.findById(log._id)).toMatchObject({
          verifiedBookCode: newCode, originalBookCode: oldCode, bookName: 'New title',
        });

        const sheet = await request(app)
          .get('/api/orders/barcode-sheet')
          .query({ search: trackingId })
          .set('Authorization', token);
        expect(sheet.status).toBe(200);
        expect(sheet.body.data.find((item: { trackingId: string }) => item.trackingId === trackingId)?.items[0])
          .toMatchObject({ bookCode: newCode, bookName: 'New title', requiredQuantity: 2, dispatchedQuantity: 1 });

        const dispatch = await request(app)
          .post('/api/dispatch/verify')
          .set('Authorization', token)
          .send({ orderId: order._id.toString(), enteredCode: newCode });
        expect(dispatch.status).toBe(200);
        expect((await BookStock.findById(book._id))?.availableQuantity).toBe(1);
        expect(await BookStock.exists({ bookCode: oldCode })).toBeNull();
      } finally {
        await Promise.all([
          Order.deleteOne({ _id: order._id }),
          ProductCatalog.deleteOne({ _id: product._id }),
          BookStock.deleteOne({ _id: book._id }),
          DispatchLog.deleteMany({ orderId: order._id }),
          VerificationAttempt.deleteMany({ orderId: order._id }),
        ]);
      }
    });

    it('repairs an already-renamed book when its current details are saved again', async () => {
      const trackingId = new mongoose.Types.ObjectId().toString().toUpperCase();
      const oldCode = `OLD-${trackingId}`;
      const newCode = `NEW-${trackingId}`;
      const book = await BookStock.create({ bookCode: newCode, bookName: 'Current title', availableQuantity: 1 });
      const order = await Order.create({
        orderCode: trackingId,
        trackingId,
        studentName: 'Legacy Book Rename Test',
        mobileNumber: '9000000000',
        importBatchId: new mongoose.Types.ObjectId(),
        productCode: trackingId,
        items: [{
          bookCode: oldCode, bookName: 'Previous title', productCode: trackingId,
          requiredQuantity: 1, dispatchedQuantity: 1,
        }],
      });
      await AuditLog.create({
        action: 'BOOK_STOCK_UPDATED',
        entityType: 'BookStock',
        entityId: book._id.toString(),
        metadata: { old: { bookCode: oldCode }, new: { bookCode: newCode } },
      });

      try {
        const response = await request(app)
          .put(`/api/stock/book/${book._id}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ bookCode: newCode, bookName: 'Current title' });
        expect(response.status).toBe(200);
        const repaired = await Order.findById(order._id);
        expect(repaired?.items[0]).toMatchObject({
          bookCode: newCode, bookName: 'Current title', productCode: trackingId,
          requiredQuantity: 1, dispatchedQuantity: 1,
        });
        expect((await BookStock.findById(book._id))?.availableQuantity).toBe(1);
      } finally {
        await Promise.all([
          Order.deleteOne({ _id: order._id }),
          BookStock.deleteOne({ _id: book._id }),
          AuditLog.deleteMany({ entityType: 'BookStock', entityId: book._id.toString() }),
        ]);
      }
    });

    it('generates distinct book barcodes for simultaneous requests and rejects duplicate manual codes', async () => {
      const create = (body: { bookName: string; bookCode?: string }) => request(app)
        .post('/api/stock/barcode-catalog/book')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(body);

      const responses = await Promise.all([create({ bookName: 'First book' }), create({ bookName: 'Second book' })]);
      try {
        expect(responses.map((response) => response.status)).toEqual([201, 201]);
        const codes = responses.map((response) => response.body.data.bookCode);
        expect(codes[0]).toMatch(/^BOOK-\d+$/);
        expect(codes[1]).toMatch(/^BOOK-\d+$/);
        expect(codes[0]).not.toBe(codes[1]);
        const duplicate = await create({ bookName: 'Duplicate', bookCode: codes[0].toLowerCase() });
        expect(duplicate.status).toBe(409);
      } finally {
        const ids = responses.map((response) => response.body.data?.id).filter(Boolean);
        await BookStock.deleteMany({ _id: { $in: ids } });
      }
    });
  });

  describe('2. Dashboard & Quantity Summary Calculation', () => {
    it('should return accurate dashboard statistics', async () => {
      const res = await request(app)
        .get('/api/dashboard/summary')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveProperty('totalOrders');
      expect(res.body.data).toHaveProperty('totalBookTypes');
      expect(res.body.data).toHaveProperty('totalRequiredCopies');
      expect(res.body.data).toHaveProperty('totalDispatchedCopies');
      expect(res.body.data).toHaveProperty('totalPendingCopies');

      const data = res.body.data;
      expect(data.totalRequiredCopies).toBe(data.totalDispatchedCopies + data.totalPendingCopies);
    });
  });

  describe('3. Excel Import & Validation', () => {
    const catalogProducts = [
      { productCode: 'IMPORT-PREVIEW-TEST', productName: 'Catalog Preview Course', books: ['MATH101'] },
      { productCode: 'SINGLE-COURSE-001', productName: 'Single Book Course', books: ['SINGLE-BOOK-001'] },
      { productCode: 'PRODUCT-SCAN-COMBO-001', productName: 'Product Scan Test Course', books: ['PRODUCT-SCAN-BOOK-001'] },
    ];
    let catalogProductIds: mongoose.Types.ObjectId[] = [];

    beforeAll(async () => {
      const products = await ProductCatalog.insertMany(catalogProducts);
      catalogProductIds = products.map((product) => product._id);
    });

    afterAll(async () => {
      await ProductCatalog.deleteMany({ _id: { $in: catalogProductIds } });
    });

    it('should validate and preview an Excel file with valid records', async () => {
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Orders');

      worksheet.columns = [
        { header: 'Student Name', key: 'studentName' },
        { header: 'Mobile Number', key: 'mobileNumber' },
        { header: 'Email', key: 'email' },
        { header: 'Tracking ID', key: 'trackingId' },
        { header: 'Weight', key: 'weight' },
        { header: 'Product Code', key: 'productCode' },
        { header: 'Product Name', key: 'productName' },
        { header: 'Book Code', key: 'bookCode' },
        { header: 'Book Name', key: 'bookName' },
        { header: 'Quantity', key: 'quantity' },
      ];

      worksheet.addRow({
        studentName: 'Test Student One',
        mobileNumber: '9988776655',
        email: 'test1@example.com',
        trackingId: 'TR999',
        weight: '1.5 kg',
        productCode: 'import-preview-test',
        productName: 'Excel Preview Course',
        bookCode: 'MATH101',
        bookName: 'Mathematics Part 1',
        quantity: 2,
      });

      worksheet.addRow({
        studentName: 'Invalid Quantity Student',
        mobileNumber: '9988776656',
        email: 'test2@example.com',
        trackingId: 'TR1000',
        weight: '1.2 kg',
        productCode: 'UNLISTED-PRODUCT-TEST',
        bookCode: 'UNKNOWN-IMPORT-TEST',
        bookName: 'English Literature',
        quantity: -1,
      });

      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      const res = await request(app)
        .post('/api/imports/preview')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', buffer, 'test_orders.xlsx');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.validRowsCount).toBe(1);
      expect(res.body.data.invalidRowsCount).toBe(1);
      expect(res.body.data.validRows[0]).toMatchObject({
        productCode: 'IMPORT-PREVIEW-TEST',
        productName: 'Excel Preview Course',
      });
      expect(res.body.data.invalidRows[0].errors).toContain("Book 'UNKNOWN-IMPORT-TEST' was not found in the book directory.");
      expect(res.body.data.invalidRows[0].errors).toContain('Quantity must be a positive integer greater than 0.');
      const confirmation = await request(app)
        .post('/api/imports/confirm')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ validRows: [{ ...res.body.data.validRows[0], bookCode: 'UNKNOWN-IMPORT-TEST' }] });
      expect(confirmation.status).toBe(400);
      expect(confirmation.body.code).toBe('INVALID_BOOK');
    });

    it('should reject preview when Weight column is missing in Excel header', async () => {
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Orders No Weight');
      worksheet.columns = [
        { header: 'Student Name', key: 'studentName' },
        { header: 'Mobile Number', key: 'mobileNumber' },
        { header: 'Tracking ID', key: 'trackingId' },
        { header: 'Book Code', key: 'bookCode' },
        { header: 'Book Name', key: 'bookName' },
      ];
      worksheet.addRow({
        studentName: 'No Weight Student',
        mobileNumber: '9988776655',
        trackingId: 'TRNOWEIGHT',
        bookCode: 'MATH101',
        bookName: 'Mathematics',
      });
      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      const res = await request(app)
        .post('/api/imports/preview')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', buffer, 'no_weight.xlsx');

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('MISSING_COLUMNS');
      expect(res.body.message).toContain('Weight');
    });

    it('should warn when a book is not part of the given product instead of dropping the product code silently', async () => {
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Mismatch');
      worksheet.columns = [
        { header: 'Student Name', key: 'studentName' },
        { header: 'Mobile Number', key: 'mobileNumber' },
        { header: 'Tracking ID', key: 'trackingId' },
        { header: 'Weight', key: 'weight' },
        { header: 'Product Code', key: 'productCode' },
        { header: 'Book Code', key: 'bookCode' },
      ];
      worksheet.addRow({
        studentName: 'Mismatch Student', mobileNumber: '9988776657', trackingId: 'TRMISMATCH',
        weight: '1 kg', productCode: 'IMPORT-PREVIEW-TEST', bookCode: 'SINGLE-BOOK-001',
      });
      worksheet.addRow({
        studentName: 'Missing Product Student', mobileNumber: '9988776658', trackingId: 'TRNOPRODUCT',
        weight: '1 kg', productCode: 'NO-SUCH-PRODUCT', bookCode: 'MATH101',
      });
      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      const res = await request(app)
        .post('/api/imports/preview')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', buffer, 'mismatch.xlsx');

      expect(res.status).toBe(200);
      expect(res.body.data.invalidRowsCount).toBe(0);
      const [mismatch, missing] = res.body.data.validRows;
      expect(mismatch).toMatchObject({ productCode: '', bookCode: 'SINGLE-BOOK-001' });
      expect(mismatch.warnings).toEqual([
        "Book 'SINGLE-BOOK-001' is not part of product 'IMPORT-PREVIEW-TEST' in the product catalog, so it will be imported without a product code.",
      ]);
      expect(missing.warnings[0]).toContain("Product 'NO-SUCH-PRODUCT' was not found in the product catalog.");
    });

    it('should link a product code that appears more than once in the catalog by its book codes', async () => {
      await ProductCatalog.deleteMany({ productCode: 'DUP-PRODUCT-010' });
      await BookStock.deleteMany({ bookCode: { $in: ['DUPHW-010', 'DUPQB-010'] } });
      await BookStock.create([
        { bookCode: 'DUPHW-010', bookName: 'Dup Handwritten', availableQuantity: 1 },
        { bookCode: 'DUPQB-010', bookName: 'Dup Question Bank', availableQuantity: 1 },
      ]);
      await ProductCatalog.create([
        { productCode: 'DUP-PRODUCT-010', productName: 'Dup Batch A', books: ['DUPHW-010', 'DUPQB-010'] },
        { productCode: 'DUP-PRODUCT-010', productName: 'Dup Batch B', books: ['DUPHW-010'] },
      ]);
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Duplicate');
      worksheet.addRow(['Weight', 'courier', 'tracking_number', 'Course', 'P_Code', 'p_Books', 'Name', 'Mobile']);
      worksheet.addRow(['1.924', 'DTDC', 'TRDUPPRODUCT', 'Unlisted Course Name', 'DUP-PRODUCT-010',
        'DUPHW-010, DUPQB-010', 'Duplicate Student', '9988776659']);
      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      const res = await request(app)
        .post('/api/imports/preview')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', buffer, 'duplicate_product.xlsx');

      expect(res.status).toBe(200);
      expect(res.body.data.invalidRowsCount).toBe(0);
      expect(res.body.data.validRows.map((row: any) => [row.productCode, row.bookCode, row.warnings])).toEqual([
        ['DUP-PRODUCT-010', 'DUPHW-010', []],
        ['DUP-PRODUCT-010', 'DUPQB-010', []],
      ]);
      await ProductCatalog.deleteMany({ productCode: 'DUP-PRODUCT-010' });
      await BookStock.deleteMany({ bookCode: { $in: ['DUPHW-010', 'DUPQB-010'] } });
    });

    it('should mark row as invalid if Weight column is empty in a row', async () => {
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Orders Empty Weight');
      worksheet.columns = [
        { header: 'Student Name', key: 'studentName' },
        { header: 'Mobile Number', key: 'mobileNumber' },
        { header: 'Tracking ID', key: 'trackingId' },
        { header: 'Weight', key: 'weight' },
        { header: 'Product Code', key: 'productCode' },
        { header: 'Book Code', key: 'bookCode' },
        { header: 'Book Name', key: 'bookName' },
      ];
      worksheet.addRow({
        studentName: 'Empty Weight Student',
        mobileNumber: '9988776655',
        trackingId: 'TREMPTYWT',
        weight: '', // Empty weight!
        productCode: 'IMPORT-PREVIEW-TEST',
        bookCode: 'MATH101',
        bookName: 'Mathematics',
      });
      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      const res = await request(app)
        .post('/api/imports/preview')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', buffer, 'empty_weight.xlsx');

      expect(res.status).toBe(200);
      expect(res.body.data.invalidRowsCount).toBe(1);
      expect(res.body.data.invalidRows[0].errors.some((e: string) => e.includes('Weight'))).toBe(true);
    });

    it('should resolve the existing product code by course name and preserve its book code', async () => {
      await Order.deleteMany({ trackingId: 'SINGLEBOOKTEST' });
      await ImportBatch.deleteMany({ originalFileName: 'single_book_order.xlsx' });

      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Single Book');
      worksheet.columns = [
        { header: 'Student Name', key: 'studentName' },
        { header: 'Mobile Number', key: 'mobileNumber' },
        { header: 'Email', key: 'email' },
        { header: 'Tracking ID', key: 'trackingId' },
        { header: 'Weight', key: 'weight' },
        { header: 'P_CODE', key: 'productCode' },
        { header: 'Course', key: 'course' },
        { header: 'P_Books', key: 'bookCode' },
        { header: 'Book Name', key: 'bookName' },
        { header: 'Dispatch Date', key: 'dispatchDate' },
        { header: 'Couriered Through', key: 'courierName' },
        { header: 'Track Your Package at', key: 'courierTrackingUrl' },
      ];
      worksheet.addRow({
        studentName: 'Single Book Student',
        mobileNumber: '9988776655',
        email: 'singlebook@example.com',
        trackingId: 'SINGLEBOOKTEST',
        weight: '500g',
        productCode: '',
        course: 'Single Book Course',
        bookCode: 'SINGLE-BOOK-001',
        bookName: 'Single Test Book',
        dispatchDate: new Date('2026-12-08T00:00:00Z'),
        courierName: 'DTDC',
        courierTrackingUrl: { text: 'Track package', hyperlink: 'https://www.dtdc.in/track/test' },
      });

      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
      const preview = await request(app)
        .post('/api/imports/preview')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', buffer, 'single_book_order.xlsx');

      expect(preview.status).toBe(200);
      expect(preview.body.data.validRowsCount).toBe(1);
      expect(preview.body.data.validRows[0].productCode).toBe('SINGLE-COURSE-001');
      expect(preview.body.data.validRows[0].bookCode).toBe('SINGLE-BOOK-001');

      const previousWhatsAppEnabled = ENV.WHATSAPP_ENABLED;
      const previousWebhookUrl = ENV.WHATSAPP_WEBHOOK_URL;
      ENV.WHATSAPP_ENABLED = true;
      ENV.WHATSAPP_WEBHOOK_URL = 'https://example.test/webhook';
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response('accepted', { status: 200 })
      );
      const emailSpy = vi.spyOn(emailService, 'sendOrderEmail').mockResolvedValue({
        sent: true,
        messageId: 'test-message',
        fallback: false,
      });

      const confirmed = await request(app)
        .post('/api/imports/confirm')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          originalFileName: 'single_book_order.xlsx',
          fileHash: preview.body.data.fileHash,
          validRows: preview.body.data.validRows,
        });

      expect(confirmed.status).toBe(201);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(confirmed.body.data.whatsappNotifications).toEqual({
        total: 1,
        accepted: 1,
        notAccepted: 0,
      });
      expect(emailSpy).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'singlebook@example.com' }),
        expect.any(Array),
        {
          dispatchDate: '08-12-26',
          courierName: 'DTDC',
          courierTrackingUrl: 'https://www.dtdc.in/track/test',
          consignment: 'Single Book Course',
        },
      );
      expect(confirmed.body.data.emailNotifications).toEqual({
        total: 1,
        accepted: 1,
        notAccepted: 0,
      });
      fetchSpy.mockRestore();
      emailSpy.mockRestore();
      ENV.WHATSAPP_ENABLED = previousWhatsAppEnabled;
      ENV.WHATSAPP_WEBHOOK_URL = previousWebhookUrl;
      const order = await Order.findOne({ trackingId: 'SINGLEBOOKTEST' });
      expect(order).toBeDefined();
      expect(order!.whatsappSentAt).toBeInstanceOf(Date);
      expect(order!.emailSentAt).toBeInstanceOf(Date);
      expect(order!.productCode).toBe('SINGLE-COURSE-001');
      expect(order!.items).toHaveLength(1);
      expect(order!.items[0].productCode).toBe('SINGLE-COURSE-001');
      expect(order!.items[0].bookCode).toBe('SINGLE-BOOK-001');

      const dispatch = await request(app)
        .post('/api/dispatch/verify')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          orderItemId: order!.items[0]._id.toString(),
          enteredBookCode: 'SINGLE-BOOK-001',
        });
      expect(dispatch.status).toBe(200);
      expect(dispatch.body.data.scanType).toBe('BOOK_CODE');

      await Order.findByIdAndDelete(order!._id);
      await ImportBatch.findByIdAndDelete(order!.importBatchId);
      await BookStock.deleteOne({ bookCode: 'SINGLE-BOOK-001' });
    });

    it('should dispatch a product-code order when stock is missing without a MongoDB update conflict', async () => {
      const trackingId = 'PRODUCTSCANCONFLICTTEST';
      const bookCode = 'PRODUCT-SCAN-BOOK-001';
      await Order.deleteOne({ trackingId });
      await BookStock.deleteOne({ bookCode });

      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Product Scan');
      worksheet.columns = [
        { header: 'Student Name', key: 'studentName' },
        { header: 'Mobile Number', key: 'mobileNumber' },
        { header: 'Tracking ID', key: 'trackingId' },
        { header: 'Weight', key: 'weight' },
        { header: 'P_CODE', key: 'productCode' },
        { header: 'Course', key: 'course' },
        { header: 'P_Books', key: 'bookCode' },
        { header: 'Book Name', key: 'bookName' },
      ];
      worksheet.addRow({
        studentName: 'Product Scan Test Student',
        mobileNumber: '9988776655',
        trackingId,
        weight: '1.8 kg',
        productCode: 'PRODUCT-SCAN-COMBO-001',
        course: 'Excel Product Scan Course',
        bookCode,
        bookName: 'Product Scan Test Book',
      });

      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
      let batchId: string | undefined;
      try {
        const preview = await request(app)
          .post('/api/imports/preview')
          .set('Authorization', `Bearer ${adminToken}`)
          .attach('file', buffer, 'product_scan_order.xlsx');
        expect(preview.status).toBe(200);

        const confirmed = await request(app)
          .post('/api/imports/confirm')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            originalFileName: 'product_scan_order.xlsx',
            fileHash: preview.body.data.fileHash,
            validRows: preview.body.data.validRows,
          });
        expect(confirmed.status).toBe(201);

        const order = await Order.findOne({ trackingId });
        expect(order).toBeDefined();
        batchId = order!.importBatchId.toString();

        expect(order!.items[0].productName).toBe('Excel Product Scan Course');
        const catalog = await request(app)
          .get('/api/stock/barcode-catalog')
          .set('Authorization', `Bearer ${adminToken}`);
        expect(catalog.status).toBe(200);
        expect(await ProductCatalog.countDocuments({ productCode: 'PRODUCT-SCAN-COMBO-001' })).toBe(1);

        const dispatch = await request(app)
          .post('/api/dispatch/verify')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            orderId: order!._id.toString(),
            enteredCode: 'PRODUCT-SCAN-COMBO-001',
          });

        expect(dispatch.status).toBe(200);
        expect(dispatch.body.success).toBe(true);
        expect(dispatch.body.data.scanType).toBe('PRODUCT_CODE');
        const stock = await BookStock.findOne({ bookCode });
        expect(stock?.availableQuantity).toBe(-1);
        expect(stock?.bookName).toBe('Product Scan Test Book');
      } finally {
        const order = await Order.findOneAndDelete({ trackingId });
        await ImportBatch.findByIdAndDelete(batchId || order?.importBatchId);
        await BookStock.deleteOne({ bookCode });
      }
    });
  });

  describe('4. Server-Side Book Dispatch Verification', () => {
    it('should reject wrong book code and not change quantities', async () => {
      const allOrders = await Order.find();
      const order = allOrders.find((o) => o.items.some((i) => i.dispatchedQuantity < i.requiredQuantity));
      expect(order).toBeDefined();

      const item = order!.items.find((i) => i.dispatchedQuantity < i.requiredQuantity)!;
      const initialDispatched = item.dispatchedQuantity;
      const itemId = item._id.toString();

      const res = await request(app)
        .post('/api/dispatch/verify')
        .set('Authorization', `Bearer ${employeeToken}`)
        .send({
          orderItemId: itemId,
          enteredBookCode: 'WRONG_CODE_XYZ',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('Warning: Book code does not match this order. Please verify the book.');

      // Check DB unchanged
      const refreshedOrder = await Order.findById(order!._id);
      const refreshedItem = refreshedOrder!.items.find((i) => i._id.toString() === itemId);
      expect(refreshedItem!.dispatchedQuantity).toBe(initialDispatched);

      // Verify failed attempt recorded
      const failedAttempt = await VerificationAttempt.findOne({
        orderItemId: itemId,
        enteredBookCode: 'WRONG_CODE_XYZ',
        success: false,
      });
      expect(failedAttempt).toBeDefined();
    });

    it('should dispatch exactly 1 copy when correct book code is provided', async () => {
      const allOrders = await Order.find();
      const order = allOrders.find((o) => o.items.some((i) => i.dispatchedQuantity < i.requiredQuantity));
      expect(order).toBeDefined();

      const item = order!.items.find((i) => i.dispatchedQuantity < i.requiredQuantity)!;
      const initialDispatched = item.dispatchedQuantity;
      const itemId = item._id.toString();

      const res = await request(app)
        .post('/api/dispatch/verify')
        .set('Authorization', `Bearer ${employeeToken}`)
        .send({
          orderItemId: itemId,
          enteredBookCode: item.bookCode.toLowerCase(),
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toContain('dispatched successfully');
      expect(res.body.data.orderItem.dispatchedQuantity).toBe(initialDispatched + 1);

      // Check DB updated
      const refreshedOrder = await Order.findById(order!._id);
      const refreshedItem = refreshedOrder!.items.find((i) => i._id.toString() === itemId);
      expect(refreshedItem!.dispatchedQuantity).toBe(initialDispatched + 1);
    });

    it('should dispatch by orderId and enteredBookCode directly from Order Dispatch Box', async () => {
      const allOrders = await Order.find();
      const order = allOrders.find((o) => o.items.some((i) => i.dispatchedQuantity < i.requiredQuantity));
      expect(order).toBeDefined();

      const item = order!.items.find((i) => i.dispatchedQuantity < i.requiredQuantity)!;
      const initialDispatched = item.dispatchedQuantity;
      const initialOrderPending = order!.items.reduce(
        (acc, i) => acc + Math.max(0, i.requiredQuantity - i.dispatchedQuantity),
        0
      );

      const res = await request(app)
        .post('/api/dispatch/verify')
        .set('Authorization', `Bearer ${employeeToken}`)
        .send({
          orderId: order!._id.toString(),
          enteredBookCode: item.bookCode.toLowerCase(),
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.orderItem.bookCode).toBe(item.bookCode);
      expect(res.body.data.orderItem.dispatchedQuantity).toBe(initialDispatched + 1);
      expect(res.body.data.order.totalPending).toBe(initialOrderPending - 1);

      // Check wrong code rejection at order level
      const wrongRes = await request(app)
        .post('/api/dispatch/verify')
        .set('Authorization', `Bearer ${employeeToken}`)
        .send({
          orderId: order!._id.toString(),
          enteredBookCode: 'INVALID_ORDER_CODE_999',
        });

      expect(wrongRes.status).toBe(400);
      expect(wrongRes.body.success).toBe(false);
      expect(wrongRes.body.code).toBe('BOOK_CODE_MISMATCH');
    });

    it('should support idempotency key to prevent duplicate submissions', async () => {
      const allOrders = await Order.find();
      const order = allOrders.find((o) => o.items.some((i) => i.dispatchedQuantity < i.requiredQuantity));
      expect(order).toBeDefined();

      const item = order!.items.find((i) => i.dispatchedQuantity < i.requiredQuantity)!;
      const itemId = item._id.toString();
      const bookCode = item.bookCode;

      const idempotencyKey = `req-idemp-${Date.now()}`;

      // First dispatch
      const res1 = await request(app)
        .post('/api/dispatch/verify')
        .set('Authorization', `Bearer ${employeeToken}`)
        .send({
          orderItemId: itemId,
          enteredBookCode: bookCode,
          requestId: idempotencyKey,
        });

      expect(res1.status).toBe(200);
      expect(res1.body.success).toBe(true);

      // Second dispatch with same idempotency key
      const res2 = await request(app)
        .post('/api/dispatch/verify')
        .set('Authorization', `Bearer ${employeeToken}`)
        .send({
          orderItemId: itemId,
          enteredBookCode: bookCode,
          requestId: idempotencyKey,
        });

      expect(res2.status).toBe(200);
      expect(res2.body.data.alreadyProcessed).toBe(true);
      expect(res2.body.data.orderItem.dispatchedQuantity).toBe(res1.body.data.orderItem.dispatchedQuantity);
    });
  });

  describe('5. Reports & Excel Export', () => {
    it('should export dispatch report Excel file', async () => {
      const res = await request(app)
        .get('/api/reports/export?type=dispatches')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('spreadsheetml.sheet');
      expect(res.body).toBeDefined();
    });

    it('should retrieve book code summary', async () => {
      const res = await request(app)
        .get('/api/reports/book-summary')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(res.body.data[0]).toHaveProperty('bookCode');
      expect(res.body.data[0]).toHaveProperty('totalRequired');
      expect(res.body.data[0]).toHaveProperty('totalDispatched');
      expect(res.body.data[0]).toHaveProperty('totalPending');
    });
  });
});
