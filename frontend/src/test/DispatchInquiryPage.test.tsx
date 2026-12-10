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
      mobileNumber: '9876543210',
      createdAt: '2026-10-29T18:30:00Z',
      status: 'COMPLETED',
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

  expect(screen.getByText('Completed')).toHaveClass('bg-emerald-100');
  expect(screen.getByText('30/10/2026 (order date)')).toBeInTheDocument();
  for (const label of ['Excel file', 'Excel upload date', 'Order created', 'Last updated']) {
    expect(screen.queryByText(label)).not.toBeInTheDocument();
  }

  vi.mocked(api.post).mockResolvedValueOnce({
    data: { data: { emailDelivery: { sent: true }, emailSentAt: '2026-12-10T12:00:00Z' } },
  }).mockResolvedValueOnce({
    data: { data: { whatsappDelivery: { sent: true }, whatsappSentAt: '2026-12-10T12:10:00Z' } },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Resend Email' }));
  expect(await screen.findByText('Resend accepted the notification.')).toBeInTheDocument();
  expect(api.post).toHaveBeenLastCalledWith('/orders/test-order/resend-dispatch-email');
  fireEvent.click(screen.getByRole('button', { name: 'Resend WhatsApp' }));
  expect(await screen.findByText('Teleobi accepted the notification.')).toBeInTheDocument();
  expect(api.post).toHaveBeenLastCalledWith('/orders/test-order/retry-whatsapp');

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
