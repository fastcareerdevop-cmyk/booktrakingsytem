import JsBarcode from 'jsbarcode';
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';

export interface StudentBarcodeRow {
  orderCode: string;
  studentName: string;
  trackingId: string;
}

export async function exportStudentBarcodes(rows: StudentBarcodeRow[], fileName: string) {
  const doc = new jsPDF();
  doc.setProperties({ title: 'Student Barcodes' });

  const barcodes = rows.map(({ orderCode }) => {
    const encoded: { encodings?: { data: string }[] } = {};
    JsBarcode(encoded, orderCode, { format: 'CODE128' });
    const bars = encoded.encodings?.map((part) => part.data).join('');
    if (!bars) throw new Error('Unable to encode student barcode');
    return bars;
  });

  autoTable(doc, {
    head: [['Student', 'Tracking ID', 'Student Barcode']],
    body: rows.map(({ studentName, trackingId, orderCode }) => [studentName, trackingId, orderCode]),
    styles: { valign: 'bottom', cellPadding: 3, overflow: 'linebreak' },
    columnStyles: { 2: { cellWidth: 85, halign: 'center', minCellHeight: 25 } },
    rowPageBreak: 'avoid',
    didDrawCell: ({ section, column, row, cell }) => {
      if (section !== 'body' || column.index !== 2) return;
      const bars = barcodes[row.index];
      const moduleWidth = Math.min(0.45, (cell.width - 8) / bars.length);
      const left = cell.x + (cell.width - bars.length * moduleWidth) / 2;
      doc.setFillColor(0, 0, 0);
      for (const run of bars.matchAll(/1+/g)) {
        doc.rect(left + run.index * moduleWidth, cell.y + 3, run[0].length * moduleWidth, 12, 'F');
      }
    },
  });

  doc.save(fileName);
}
