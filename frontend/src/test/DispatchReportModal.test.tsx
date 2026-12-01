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

it('exports only the three requested columns for the selected month even when the daily report is empty', async () => {
  vi.mocked(api.get).mockImplementation(async (url) => ({
    data: {
      data: url === '/orders/monthly-dispatch-report'
        ? [{ trackingId: '000123', studentName: 'Test Student', weight: '1.25 kg' }]
        : [],
    },
  }));

  render(<DispatchReportModal isOpen onClose={() => {}} />);
  fireEvent.change(screen.getByLabelText('Report month'), { target: { value: '2026-11' } });
  fireEvent.click(screen.getByRole('button', { name: 'Monthly Report' }));

  await waitFor(() => expect(XLSX.writeFile).toHaveBeenCalledOnce());
  expect(api.get).toHaveBeenCalledWith('/orders/monthly-dispatch-report', { params: { month: '2026-11' } });
  const [workbook, filename] = vi.mocked(XLSX.writeFile).mock.calls[0];
  expect(filename).toBe('dispatch-report-2026-11.xlsx');
  expect(XLSX.utils.sheet_to_json(workbook.Sheets['Monthly Report'], { header: 1 })).toEqual([
    ['Tracking ID', 'Name', 'Weight'],
    ['000123', 'Test Student', '1.25 kg'],
  ]);
});
