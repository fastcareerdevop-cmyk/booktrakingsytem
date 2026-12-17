import ExcelJS from 'exceljs';
import { expect, it, vi } from 'vitest';
import { confirmImport, parseAndPreviewExcel } from '../src/services/import.service';

const { createOrder } = vi.hoisted(() => ({ createOrder: vi.fn() }));
vi.mock('../src/utils/audit', () => ({ logAudit: vi.fn() }));
vi.mock('../src/models', () => ({
  ImportBatch: { create: async () => ({ _id: 'batch' }) },
  Order: { create: createOrder, find: (query: any) => query.orderCode ? { lean: () => [] } : [] },
  BookStock: { find: () => ({ select: () => ({ lean: () => [
    { bookCode: 'ONLY-BOOK', bookName: 'Standalone' },
    { bookCode: 'OFF', isActive: false },
  ] }) }) },
  ProductCatalog: { find: () => ({ select: () => ({
    lean: () => ['DTSM2-002', 'DTQB-002', 'OFF'].map(productCode => ({
      productCode, productName: productCode, books: [productCode], isActive: true,
    })),
  }) }) },
}));

async function preview(books: string, products?: string) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Orders');
  const header = ['Student Name', 'Mobile Number', 'Tracking ID', 'Weight', 'Book Code'];
  const row = ['Test Student', '9988776655', 'TR999', '1.672', books];
  if (products !== undefined) {
    header.push('Product Code');
    row.push(products);
  }
  sheet.addRow(header);
  sheet.addRow(row);
  return parseAndPreviewExcel(Buffer.from(await workbook.xlsx.writeBuffer()), 'orders.xlsx');
}

it('pairs parallel codes once and preserves product-only imports', async () => {
  const codes = 'DTSM2-002, DTQB-002';
  for (const books of [codes, '']) {
    const result = await preview(books, codes);
    expect(result.validRows.map(row => [row.productCode, row.bookCode])).toEqual([
      ['DTSM2-002', 'DTSM2-002'], ['DTQB-002', 'DTQB-002'],
    ]);
  }
});

it.each([undefined, 'UNKNOWN', 'DTSM2-002', 'X,Y,Z'])('accepts standalone books with product %s', async product => {
  const result = await preview(' only-book ', product);
  expect(result.invalidRows).toEqual([]);
  expect(result.validRows).toMatchObject([{ bookCode: 'ONLY-BOOK', productCode: '' }]);
  expect(result.validRows[0].warnings).toHaveLength(product === undefined ? 0 : 1);
});

it('confirms valid books without linking unrelated products and rechecks invalid codes', async () => {
  const { validRows } = await preview('ONLY-BOOK', 'UNKNOWN');
  const confirm = (bookCode: string) => confirmImport('0123456789abcdef01234567', 'test.xlsx', 'hash',
    [{ ...validRows[0], productCode: 'DTSM2-002', bookCode }]);
  await confirm('only-book');
  expect(createOrder).toHaveBeenCalledWith(expect.objectContaining({
    items: [expect.objectContaining({ productCode: '', bookCode: 'ONLY-BOOK' })],
  }));
  for (const code of ['MISSING', 'OFF']) {
    const result = await preview('DTSM2-002, ' + code, 'DTSM2-002');
    expect(result.validRows).toHaveLength(1);
    expect(result.invalidRows).toMatchObject([{ bookCode: code }]);
    await expect(confirm(code)).rejects.toMatchObject({ code: 'INVALID_BOOK' });
  }
  expect(createOrder).toHaveBeenCalledTimes(1);
});
