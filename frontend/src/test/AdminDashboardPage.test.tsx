import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import api from '../services/api';
import { AdminDashboardPage } from '../pages/admin/AdminDashboardPage';

vi.mock('../services/api', () => ({ default: { get: vi.fn() } }));

it('renders summary cards while reports load and retries a failed report independently', async () => {
  const summaryUrl = '/dashboard/summary';
  const bookUrl = '/reports/book-summary?limit=5';
  const report = vi.fn()
    .mockRejectedValueOnce(new Error('Request failed'))
    .mockResolvedValueOnce({ data: { success: true, data: [{
      bookCode: 'BK-1', bookName: 'Practice Book', totalRequired: 5, totalDispatched: 1,
    }] } });
  const get = vi.mocked(api.get);
  get.mockImplementation((url) => {
    if (url === bookUrl) return report();
    if (url === summaryUrl) {
      return Promise.resolve({ data: { success: true, data: { totalOrders: 3 } } });
    }
    return new Promise(() => {});
  });

  render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>);
  expect(await screen.findByText('Total Orders')).toBeInTheDocument();
  expect(screen.getByText('Loading dispatch trends...')).toBeInTheDocument();
  expect(await screen.findByText('Could not load book demands.')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Practice Book')).toBeInTheDocument();
  expect(get.mock.calls.filter(([url]) => url === summaryUrl)).toHaveLength(1);
  expect(report).toHaveBeenCalledTimes(2);
});
