import { useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { useToast } from '../../context/ToastContext';
import api from '../../services/api';

interface MonthlyStockData {
  month: string;
  days: number;
  note: string;
  rows: {
    code: string;
    name: string;
    course: string;
    subject: string;
    opening: number;
    closing: number;
    daily: { inward: number; outward: number }[];
  }[];
}

async function saveMonthlyStockPdf(report: MonthlyStockData) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const pdf = new jsPDF({ orientation: 'landscape', format: 'a4' });
  const columnsPerPage = 7;

  for (let first = 0; first < report.days; first += columnsPerPage) {
    if (first > 0) pdf.addPage();
    const count = Math.min(columnsPerPage, report.days - first);
    const days = Array.from({ length: count }, (_, i) => first + i + 1);
    const body: NonNullable<Parameters<typeof autoTable>[1]['body']> = [];
    let course = '';
    let subject = '';

    for (const row of report.rows) {
      if (row.course !== course) {
        course = row.course;
        subject = '';
        body.push([{ content: course, colSpan: 4 + count * 2, styles: { fillColor: [185, 28, 28], textColor: 255, fontStyle: 'bold' } }]);
      }
      if (row.subject !== subject) {
        subject = row.subject;
        body.push([{ content: subject, colSpan: 4 + count * 2, styles: { fillColor: [254, 215, 170], fontStyle: 'bold' } }]);
      }
      body.push([row.name, row.code, row.opening, row.closing, ...row.daily.slice(first, first + count)
        .flatMap(day => [day.inward || '', day.outward || ''])]);
    }

    autoTable(pdf, {
      startY: 28,
      margin: { top: 28, left: 10, right: 10, bottom: 13 },
      head: [
        [...['Book Name', 'Code', 'Op. Bal', 'Cl. Bal'].map(content => ({ content, rowSpan: 2 })),
          ...days.map(day => ({ content: String(day), colSpan: 2, styles: { halign: 'center' as const } }))],
        days.flatMap(() => ['In', 'Out']),
      ],
      body,
      theme: 'grid',
      styles: { fontSize: 7, cellPadding: 1.5, halign: 'center' },
      headStyles: { fillColor: [30, 41, 59] },
      columnStyles: { 0: { cellWidth: 45, halign: 'left' }, 1: { cellWidth: 23 } },
      didDrawPage: () => {
        pdf.setFontSize(12);
        pdf.text(`Monthly Warehouse Stock - ${report.month} (IST) | Days ${days[0]}-${days[days.length - 1]}`, 10, 10);
        pdf.setFontSize(8);
        pdf.text(pdf.splitTextToSize(report.note, 275), 10, 16);
      },
    });
  }
  pdf.save(`Monthly_Stock_${report.month}.pdf`);
}

export function MonthlyStockReport() {
  const currentMonth = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' })
    .format(new Date()).slice(0, 7);
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(currentMonth);
  const [format, setFormat] = useState<'xlsx' | 'pdf' | null>(null);
  const { error } = useToast();

  async function download(kind: 'xlsx' | 'pdf') {
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month) || month > currentMonth || format) {
      if (!format) error('Select a valid month.');
      return;
    }
    setFormat(kind);
    try {
      const params = { month, format: kind };
      if (kind === 'xlsx') {
        const { data } = await api.get<Blob>('/stock/export/monthly', { params, responseType: 'blob' });
        const url = URL.createObjectURL(data);
        const link = document.createElement('a');
        link.href = url;
        link.download = `Monthly_Stock_${month}.xlsx`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        const { data } = await api.get<{ data: MonthlyStockData }>('/stock/export/monthly', { params });
        await saveMonthlyStockPdf(data.data);
      }
    } catch {
      error('Could not download the monthly stock report. Please try again.');
    } finally {
      setFormat(null);
    }
  }

  return (
    <>
      <Button type="button" variant="secondary" onClick={() => setOpen(true)} className="text-xs font-semibold" icon={<Download size={14} />}>
        Monthly Stock Report
      </Button>
      <Modal isOpen={open} onClose={() => { if (!format) setOpen(false); }} title="Monthly Stock Report">
        <p className="mb-4 text-sm text-slate-600">Download daily In/Out, opening balance and closing balance grouped by course and subject.</p>
        <label htmlFor="stock-report-month" className="mb-1 block text-sm font-medium text-slate-700">Month (IST)</label>
        <input id="stock-report-month" type="month" value={month} max={currentMonth} min="2000-01" onChange={event => setMonth(event.target.value)}
          disabled={Boolean(format)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={() => download('xlsx')} disabled={Boolean(format)} isLoading={format === 'xlsx'}>Download Excel</Button>
          <Button onClick={() => download('pdf')} disabled={Boolean(format)} isLoading={format === 'pdf'}>Download PDF</Button>
        </div>
      </Modal>
    </>
  );
}
