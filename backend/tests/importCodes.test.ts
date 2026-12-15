import ExcelJS from 'exceljs';
import { expect, it, vi } from 'vitest';
import { parseAndPreviewExcel } from '../src/services/import.service';
import { splitImportCodes } from '../src/utils/importCodes';

vi.mock('../src/models', () => ({
  ProductCatalog: {
    find: () => ({
      select: () => ({
        lean: () => ['DTSM2-002', 'DTQB-002'].map(productCode => ({
          productCode, productName: productCode, books: [productCode], isActive: true,
        })),
      }),
    }),
  },
}));

it('pairs two comma-separated products once and still rejects unknown codes', async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Orders');
  sheet.addRow(['Student Name', 'Mobile Number', 'Tracking ID', 'Weight', 'Product Code', 'Book Code']);
  const codes = 'DTSM2-002, DTQB-002';
  sheet.addRow(['Test Student', '9988776655', 'TR999', 1.672, codes, codes]);
  sheet.addRow(['Second Student', '9988776656', 'TR998', 1.672, 'DTSM2-002, UNKNOWN', codes]);
  const preview = await parseAndPreviewExcel(Buffer.from(await workbook.xlsx.writeBuffer()), 'orders.xlsx');
  expect(preview.validRows.map(row => [row.productCode, row.bookCode])).toEqual([
    ['DTSM2-002', 'DTSM2-002'], ['DTQB-002', 'DTQB-002'], ['DTSM2-002', 'DTSM2-002'],
  ]);
  expect(preview.invalidRows).toHaveLength(1);
  expect(preview.invalidRows[0].errors).toContain("Product 'UNKNOWN' was not found in the product catalog.");
});

it('preserves bundles and blocks ambiguous book assignments', () => {
  expect(splitImportCodes('P', 'A,B').bookGroups).toEqual(['A,B']);
  expect(splitImportCodes('P\nQ', 'A,B\nC').bookGroups).toEqual(['A,B', 'C']);
  expect(splitImportCodes('P,Q', '').bookGroups).toEqual([]);
  expect(splitImportCodes('P,Q', 'A,B,C').error).toBeTruthy();
});
