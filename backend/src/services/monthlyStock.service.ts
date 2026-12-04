import ExcelJS from 'exceljs';
import { AuditLog, BookStock, DispatchLog, StockInward } from '../models';
import { CenterDispatch } from '../models/CenterDispatch';
import { DamagedBook } from '../models/DamagedBook';
import { normalizeBookCode } from '../utils/normalize';

const ist = 'Asia/Kolkata';
const dateFormat = new Intl.DateTimeFormat('en-CA', { timeZone: ist, year: 'numeric', month: '2-digit', day: '2-digit' });
export const stockReportNote =
  'In/Out uses retained warehouse records (IST). Balances are reconstructed from current stock and may differ from past snapshots if historical records were edited or removed.';

type Movement = { code: string; name?: string; date: string; net: number; inward?: number; outward?: number };
type DayStock = { inward: number; outward: number };

function bookGroup(code: string, name: string) {
  const prefix = code.split(/[-_ ]/, 1)[0].replace(/\d+$/, '') || code;
  const course = /^I(?:AA|AS|AE|GS|DT|SM|FM|C)|^INT/.test(prefix) || /\b(?:CA\s+)?Inter(?:mediate)?\b/i.test(name)
    ? 'CA Inter'
    : /^(?:FR|AF(?:M|ON|OS|HW|QB)|FDT|FIDT|DT|AUD|ACR|AMCQ|ADC|AQB|AUSP)/.test(prefix) || /\bCA Final\b/i.test(name)
      ? 'CA Final' : 'Other courses';
  const subjects: [RegExp, string][] = [
    [/^(IAE|AUD|ACR|AMCQ|ADC|AQB|AUSP)/, 'Audit'],
    [/^(IAA|IAS|IAC(?=ST|BR))/, 'Advanced Accounting'],
    [/^AF(?:M|ON|OS|HW|QB)/, 'AFM'], [/^FR/, 'FR'], [/^(FIDT|IDT|IGS)/, 'IDT'],
    [/^(FDT|DT)/, 'DT'], [/^ISM/, 'SM'], [/^IFM/, 'FM'], [/^(IC|COST)/, 'Costing'],
  ];
  const subject = subjects.find(([pattern]) => pattern.test(prefix))?.[1] ?? prefix;
  return { course, subject };
}

export async function getMonthlyStockReport(month: string) {
  const [year, monthNumber] = month.split('-').map(Number);
  const start = new Date(Date.UTC(year, monthNumber - 1, 1, 0, -330));
  const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const localDate = (field: string) => ({ $dateToString: { format: '%Y-%m-%d', timezone: ist, date: field } });
  const stockEvent = { $gte: start };

  const [books, inward, dispatched, center, damage, edits] = await Promise.all([
    BookStock.find().select('bookCode bookName availableQuantity createdAt').lean(),
    StockInward.aggregate<Movement>([
      { $match: { entryDate: stockEvent } },
      { $group: { _id: { code: '$bookCode', date: localDate('$entryDate') }, name: { $last: '$bookName' },
        inward: { $sum: { $max: ['$quantity', 0] } }, outward: { $sum: { $max: [{ $multiply: ['$quantity', -1] }, 0] } },
        net: { $sum: '$quantity' } } },
      { $project: { _id: 0, code: '$_id.code', date: '$_id.date', name: 1, inward: 1, outward: 1, net: 1 } },
    ]),
    DispatchLog.aggregate<Movement>([
      { $match: { dispatchedAt: stockEvent, result: 'SUCCESS' } },
      { $group: { _id: { code: '$verifiedBookCode', date: localDate('$dispatchedAt') },
        qty: { $sum: { $ifNull: ['$quantity', 1] } } } },
      { $project: { _id: 0, code: '$_id.code', date: '$_id.date', net: { $multiply: ['$qty', -1] } } },
    ]),
    CenterDispatch.aggregate<Movement>([
      { $match: { createdAt: stockEvent } }, { $unwind: '$books' },
      { $group: { _id: { code: '$books.bookCode', date: localDate('$createdAt') },
        name: { $last: '$books.bookName' }, qty: { $sum: '$books.quantity' } } },
      { $project: { _id: 0, code: '$_id.code', date: '$_id.date', name: 1, net: { $multiply: ['$qty', -1] } } },
    ]),
    DamagedBook.find({ createdAt: stockEvent, deductedFromMainStock: true }).select('bookCode bookName quantity createdAt').lean(),
    AuditLog.find({ createdAt: stockEvent, action: { $in: ['BOOK_STOCK_UPDATED', 'ORDER_DISPATCH_CANCELLED_STOCK_RESTORED'] } })
      .select('action createdAt metadata').sort({ createdAt: 1 }).lean(),
  ]);

  // Book code edits rewrite the inward codes. Resolve older dispatch codes to the current code.
  const codeAliases = new Map<string, string>();
  for (const record of edits) {
    if (record.action !== 'BOOK_STOCK_UPDATED') continue;
    const oldCode = normalizeBookCode(record.metadata?.old?.bookCode);
    const newCode = normalizeBookCode(record.metadata?.new?.bookCode);
    if (oldCode && newCode && oldCode !== newCode) codeAliases.set(oldCode, newCode);
  }
  const stockByCode = new Map(books.map(book => [normalizeBookCode(book.bookCode), book]));
  function currentCode(raw: string) {
    let code = normalizeBookCode(raw);
    const visited = new Set<string>();
    while (!stockByCode.has(code) && codeAliases.has(code) && !visited.has(code)) {
      visited.add(code);
      code = codeAliases.get(code)!;
    }
    return code;
  }

  type Summary = { name: string; sinceStart: number; withinMonth: number; daily: DayStock[] };
  const totals = new Map<string, Summary>();
  function apply(event: Movement) {
    const code = currentCode(event.code);
    if (!code || !Number.isFinite(event.net)) return;
    let row = totals.get(code);
    if (!row) {
      row = { name: event.name || '', sinceStart: 0, withinMonth: 0,
        daily: Array.from({ length: days }, () => ({ inward: 0, outward: 0 })) };
      totals.set(code, row);
    }
    row.name ||= event.name || '';
    row.sinceStart += event.net;
    if (!event.date.startsWith(month + '-')) return;
    const day = row.daily[Number(event.date.slice(-2)) - 1];
    if (!day) return;
    day.inward += event.inward ?? Math.max(0, event.net);
    day.outward += event.outward ?? Math.max(0, -event.net);
    row.withinMonth += event.net;
  }
  for (const events of [inward, dispatched, center]) events.forEach(apply);
  for (const record of damage) {
    apply({ code: record.bookCode, name: record.bookName, date: dateFormat.format(record.createdAt), net: -record.quantity });
  }
  for (const record of edits) {
    const date = dateFormat.format(record.createdAt);
    if (record.action === 'BOOK_STOCK_UPDATED') {
      const { old, new: updated } = record.metadata ?? {};
      if (updated?.bookCode && typeof updated.availableQuantity === 'number' && typeof old?.availableQuantity === 'number') {
        apply({ code: updated.bookCode, name: updated.bookName, date, net: updated.availableQuantity - old.availableQuantity });
      }
    } else if (Array.isArray(record.metadata?.restoredItems)) {
      for (const item of record.metadata.restoredItems) {
        apply({ code: item.bookCode, date, net: Number(item.restoredQuantity) });
      }
    }
  }

  const rows = Array.from(new Set([...stockByCode.keys(), ...totals.keys()])).flatMap(code => {
    const stock = stockByCode.get(code);
    const movement = totals.get(code);
    const daily = movement?.daily ?? Array.from({ length: days }, () => ({ inward: 0, outward: 0 }));
    const hasActivity = daily.some(day => day.inward || day.outward);
    if (!hasActivity && (!stock || (stock.createdAt && dateFormat.format(stock.createdAt).slice(0, 7) > month))) return [];
    const name = stock?.bookName || movement?.name || code;
    const opening = (stock?.availableQuantity ?? 0) - (movement?.sinceStart ?? 0);
    const closing = opening + (movement?.withinMonth ?? 0);
    return [{ code, name, ...bookGroup(code, name), opening, closing, daily }];
  }).sort((a, b) => a.course.localeCompare(b.course) || a.subject.localeCompare(b.subject) || a.code.localeCompare(b.code));

  return { month, days, rows, note: stockReportNote };
}

export async function exportMonthlyStockExcel(month: string) {
  const report = await getMonthlyStockReport(month);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Monthly Stock', { views: [{ state: 'frozen', xSplit: 4, ySplit: 3 }] });
  sheet.columns = [{ width: 35 }, { width: 16 }, { width: 12 }, { width: 12 },
    ...Array.from({ length: report.days * 2 }, () => ({ width: 6 }))];
  const lastColumn = 4 + report.days * 2;
  sheet.mergeCells(1, 1, 1, lastColumn);
  sheet.getCell('A1').value = `Monthly Warehouse Stock - ${month} (IST)`;
  for (const [i, label] of ['Book Name', 'Code', 'Op. Bal', 'Cl. Bal'].entries()) {
    sheet.mergeCells(2, i + 1, 3, i + 1);
    sheet.getCell(2, i + 1).value = label;
  }
  for (let i = 0; i < report.days; i++) {
    const col = 5 + i * 2;
    sheet.mergeCells(2, col, 2, col + 1);
    sheet.getCell(2, col).value = i + 1;
    sheet.getCell(3, col).value = 'In';
    sheet.getCell(3, col + 1).value = 'Out';
  }
  function colorRow(row: ExcelJS.Row, background: string, foreground: string) {
    for (let i = 1; i <= lastColumn; i++) {
      const cell = row.getCell(i);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + background } };
      cell.font = { bold: true, color: { argb: 'FF' + foreground } };
      cell.alignment = { vertical: 'middle', horizontal: i === 1 ? 'left' : 'center' };
    }
  }
  colorRow(sheet.getRow(1), '172554', 'FFFFFF');
  colorRow(sheet.getRow(2), 'E2E8F0', '0F172A');
  colorRow(sheet.getRow(3), 'F1F5F9', '0F172A');
  let course = '';
  let subject = '';
  for (const row of report.rows) {
    if (row.course !== course) {
      course = row.course;
      subject = '';
      colorRow(sheet.addRow([course]), 'B91C1C', 'FFFFFF');
    }
    if (row.subject !== subject) {
      subject = row.subject;
      colorRow(sheet.addRow([subject]), 'FED7AA', '0F172A');
    }
    const book = sheet.addRow([row.name, row.code, row.opening, row.closing,
      ...row.daily.flatMap(day => [day.inward || null, day.outward || null])]);
    for (let i = 1; i <= lastColumn; i++) {
      book.getCell(i).border = { bottom: { style: 'hair', color: { argb: 'FFCBD5E1' } } };
    }
  }
  const notes = workbook.addWorksheet('Notes');
  notes.getColumn(1).width = 100;
  const note = notes.addRow([report.note]);
  note.getCell(1).alignment = { wrapText: true };
  note.height = 45;
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
