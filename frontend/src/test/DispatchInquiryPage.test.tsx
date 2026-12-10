import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import api from '../services/api';
import { DispatchInquiryPage } from '../pages/common/DispatchInquiryPage';

vi.mock('../services/api', () => ({ default: { post: vi.fn() } }));

it('searches by student email and shows the saved tracking and book details', async () => {
  vi.mocked(api.post).mockResolvedValue({
    data: { data: { total: 1, page: 1, limit: 10, orders: [{
      id: 'test-order',
      studentName: 'Inquiry Student',
      email: 'student@example.test',
      status: 'PENDING',
      trackingId: 'TRACK-123',
      courierTrackingUrl: 'https://example.test/track',
      address: 'Example address',
      items: [{ id: 'test-book', bookCode: 'BK-1', bookName: 'Practice Book', requiredQuantity: 2, dispatchedQuantity: 0 }],
    }] } },
  });

  render(<DispatchInquiryPage />);
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'student@example.test' } });
  fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-12-01' } });
  fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2026-12-10' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(await screen.findByText('TRACK-123')).toBeInTheDocument();
  expect(api.post).toHaveBeenCalledWith('/orders/dispatch-inquiry', {
    email: 'student@example.test', mobile: undefined, name: undefined, trackingId: undefined,
    fromDate: '2026-12-01', toDate: '2026-12-10', page: 1,
  });
  expect(screen.getByText('Example address')).toBeInTheDocument();
  expect(screen.getByText('Practice Book')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'https://example.test/track' })).toHaveAttribute('href', 'https://example.test/track');

  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(screen.queryByText('TRACK-123')).not.toBeInTheDocument();
  expect(screen.getByLabelText('From date')).toHaveValue('');
  expect(screen.getByLabelText('To date')).toHaveValue('');
});

it('submits a tracking ID on its own and clears it with the other filters', async () => {
  vi.mocked(api.post).mockResolvedValue({ data: { data: { orders: [], total: 0, page: 1, limit: 10 } } });
  render(<DispatchInquiryPage />);
  const tracking = screen.getByLabelText('Tracking ID');
  fireEvent.change(tracking, { target: { value: '  track-123  ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(await screen.findByText('No orders match your search.')).toBeInTheDocument();
  expect(api.post).toHaveBeenLastCalledWith('/orders/dispatch-inquiry',
    expect.objectContaining({ trackingId: 'track-123', page: 1 }));
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(tracking).toHaveValue('');
});
