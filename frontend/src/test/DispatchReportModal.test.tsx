import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { DispatchReportModal } from '../components/dispatch/DispatchReportModal';
import api from '../services/api';

vi.mock('../services/api', () => ({ default: { get: vi.fn() } }));
vi.mock('xlsx', async (importOriginal) => ({
  ...await importOriginal<typeof XLSX>(),
  writeFile: vi.fn(),
}));

it('previews the selected month and exports only rows for the selected courier', async () => {
  vi.mocked(api.get).mockImplementation(async (url) => ({
    data: {
      data: url === '/orders/monthly-dispatch-report'
        ? [
            { trackingId: '000123', studentName: 'Test Student', weight: '1.25 kg', courierName: 'Track On' },
            { trackingId: 'DT123456', studentName: 'Other Student', weight: '2 kg', courierName: 'DTDC' },
          ]
        : [],
    },
  }));

  render(<DispatchReportModal isOpen onClose={() => {}} />);
  fireEvent.change(screen.getByLabelText('Report month'), { target: { value: '2026-11' } });
  fireEvent.click(screen.getByRole('button', { name: 'Monthly Report' }));

  expect(await screen.findByText('Test Student')).toBeInTheDocument();
  expect(screen.getByText('Other Student')).toBeInTheDocument();
  expect(XLSX.writeFile).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Monthly courier'), { target: { value: 'Trackon' } });
  expect(screen.getByRole('heading', { name: 'Monthly Dispatch Report — Trackon — 2026-11' })).toBeInTheDocument();
  expect(screen.queryByText('Other Student')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Download Monthly Excel' }));

  await waitFor(() => expect(XLSX.writeFile).toHaveBeenCalledOnce());
  expect(api.get).toHaveBeenCalledWith('/orders/monthly-dispatch-report', expect.objectContaining({ params: { month: '2026-11' } }));
  const [workbook, filename] = vi.mocked(XLSX.writeFile).mock.calls[0];
  expect(filename).toBe('dispatch-report-2026-11-trackon.xlsx');
  expect(XLSX.utils.sheet_to_json(workbook.Sheets['Monthly Report'], { header: 1 })).toEqual([
    ['Monthly Dispatch Report — Trackon — 2026-11'],
    ['Tracking ID', 'Name', 'Weight'],
    ['000123', 'Test Student', '1.25 kg'],
  ]);
});
