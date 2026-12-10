import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ImportHistoryPage } from '../pages/admin/ImportHistoryPage';
import { BarcodeSheetPage2 } from '../pages/BarcodeSheetPage2';
import api from '../services/api';

vi.mock('../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ isAdmin: true }) }));
vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn() }),
}));
vi.mock('../components/common/BarcodeDisplay', () => ({
  BarcodeDisplay: ({ value }: { value: string }) => <svg aria-label={value} viewBox="0 0 100 45"><g><rect x="0" width="2" height="30" /></g></svg>,
}));
vi.mock('xlsx', async (importOriginal) => ({
  ...await importOriginal<typeof XLSX>(),
  writeFile: vi.fn(),
}));

it('uses IST time boundaries and preserves the selected sheet serials in Excel and print', async () => {
  const createdTimes = [
    '2026-12-04T04:29:59.999Z',
    '2026-12-04T04:30:00.000Z',
    '2026-12-04T05:30:59.999Z',
    '2026-12-04T05:31:00.000Z',
  ];
  vi.mocked(api.get).mockResolvedValue({
    data: { data: createdTimes.map((createdAt, index) => ({
      id: String(index),
      orderCode: `04122600${index + 1}`,
      studentName: `Student ${index + 1}`,
      status: 'PENDING',
      items: [],
      createdAt,
    })) },
  });

  render(<MemoryRouter><BarcodeSheetPage2 /></MemoryRouter>);
  expect(await screen.findByRole("heading", { name: 'Student 1' })).toBeInTheDocument();
  const change = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  change('Start date', '2026-12-04');
  change('Time from (IST)', '10:00');
  change('Time to (IST)', '11:00');
  expect(screen.queryByRole("heading", { name: 'Student 1' })).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: 'Student 2' })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: 'Student 3' })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: 'Student 4' })).not.toBeInTheDocument();

  change('Serial from', '3');
  change('Serial to', '3');
  expect(screen.queryByRole("heading", { name: 'Student 2' })).not.toBeInTheDocument();
  expect(screen.getByText('#3')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Export Excel (.xlsx)' }));
  const [workbook] = vi.mocked(XLSX.writeFile).mock.calls[0];
  expect(XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]])).toEqual([
    expect.objectContaining({ 'S.No': 3, 'Student Code (Barcode)': '041226003' }),
  ]);

  const write = vi.fn();
  const open = vi.spyOn(window, 'open').mockReturnValue({
    document: { write, close: vi.fn() },
    focus: vi.fn(),
  } as unknown as Window);
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Print / PDF Sheet' }));
    const [html] = write.mock.calls[0];
    expect(html).toContain('#3 Student 3');
    expect(html).toContain('<svg');
    expect(html).not.toContain('Student 2');
  } finally {
    open.mockRestore();
  }

  change('Serial to', '2');
  expect(screen.getByRole('alert')).toHaveTextContent('ending serial number');
  expect(screen.getByRole('button', { name: 'Export Excel (.xlsx)' })).toBeDisabled();
  fireEvent.click(screen.getByTitle('Reset'));
  expect(await screen.findByRole("heading", { name: 'Student 1' })).toBeInTheDocument();
});


it('opens the selected upload and uses the same card and table print layouts', async () => {
  const batch = {
    id: '507f1f77bcf86cd799439011',
    originalFileName: 'Selected upload.xlsx',
    status: 'COMPLETED',
    uploadedAt: '2026-12-04T04:30:00.000Z',
    totalRows: 1,
    validRows: 1,
    invalidRows: 0,
    importedRows: 1,
  };
  vi.mocked(api.get).mockResolvedValueOnce({
    data: { success: true, data: { batches: [batch], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 } } },
  }).mockResolvedValueOnce({
    data: { data: [{
      id: 'batch-student',
      orderCode: '041226001',
      studentName: 'Batch student',
      status: 'PENDING',
      items: [],
    }] },
  });

  render(
    <MemoryRouter initialEntries={['/admin/import-history']}>
      <Routes>
        <Route path="/admin/import-history" element={<ImportHistoryPage />} />
        <Route path="/admin/barcode-sheet-2" element={<BarcodeSheetPage2 />} />
      </Routes>
    </MemoryRouter>
  );
  fireEvent.click(await screen.findByRole('link', { name: 'Download Barcodes' }));
  expect(await screen.findByRole('heading', { name: 'Batch student' })).toBeInTheDocument();
  expect(api.get).toHaveBeenLastCalledWith('/orders/barcode-sheet', { params: { batchId: batch.id } });

  const write = vi.fn();
  const open = vi.spyOn(window, 'open').mockReturnValue({
    document: { write, close: vi.fn() },
    focus: vi.fn(),
  } as unknown as Window);
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Print / PDF Sheet' }));
    expect(write.mock.calls[0][0]).toContain('#1 Batch student');
    expect(write.mock.calls[0][0]).toContain('viewBox="-20 0 140 45"');
    expect(write.mock.calls[0][0]).toContain('width="1.7"');

    fireEvent.click(screen.getByRole('button', { name: /Table Sheet/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Print / PDF Sheet' }));
    expect(write.mock.calls[1][0]).toContain('<table');
    expect(write.mock.calls[1][0]).toContain('Batch student');
    expect(write.mock.calls[1][0]).toContain('viewBox="-20 0 140 45"');
    expect(write.mock.calls[1][0]).toContain('width="1.7"');
  } finally {
    open.mockRestore();
  }
});

it('resends email for a completed card and disables resend when the student has no email', async () => {
  vi.mocked(api.get).mockResolvedValue({
    data: { data: [
      { id: 'email-order', studentName: 'Email Student', email: 'student@example.test', status: 'COMPLETED', items: [] },
      { id: 'no-email-order', studentName: 'No Email Student', email: null, status: 'COMPLETED', items: [] },
    ] },
  });
  vi.mocked(api.post).mockResolvedValue({ data: { data: { emailDelivery: { sent: true } } } });
  render(<MemoryRouter><BarcodeSheetPage2 /></MemoryRouter>);
  const resend = await screen.findByRole('button', { name: 'Resend email to Email Student' });
  expect(screen.getByRole('button', { name: 'Resend email to No Email Student' })).toBeDisabled();
  fireEvent.click(resend);
  expect(resend).toBeDisabled();
  expect(api.post).toHaveBeenCalledWith('/orders/email-order/resend-dispatch-email');
  await waitFor(() => expect(resend).toBeEnabled());
});
