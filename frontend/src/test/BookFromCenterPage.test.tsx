import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import api from '../services/api';
import { BookFromCenterPage } from '../pages/admin/BookFromCenterPage';

vi.mock('../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

it('submits mobile search, retries the same number, and copies complete dispatch details', async () => {
  const dispatch = {
    _id: 'dispatch-1',
    name: 'Test Student',
    recipientType: 'STUDENT',
    itemType: 'BOOK',
    code: 'BOOK-1',
    books: [{ bookCode: 'BOOK-1', bookName: 'Audit Practice', quantity: 2, remainingStock: 8 }],
    remark: 'Picked up at center',
    receiptNumber: 'RECEIPT-1',
    createdAt: '2026-12-09T12:00:00Z',
    email: 'student@example.com',
    mobile: '9876543210',
    quantity: 2,
  };
  const history = { rows: [], total: 0, copies: 0, page: 1, limit: 25 };
  vi.mocked(api.get).mockImplementation(async (url) => ({ data: { data:
    url.includes('barcode-catalog')
      ? { products: [], books: [{ bookCode: 'BOOK-1', bookName: 'Audit Practice', isActive: true, availableQuantity: 8 }] }
      : url.endsWith(dispatch._id) ? dispatch : history,
  } }));
  vi.mocked(api.post).mockResolvedValue({ data: { data: { ...history, rows: [dispatch], total: 1, copies: 2 } } });
  const writeText = vi.fn().mockResolvedValue(undefined);
  const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const scrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });

  try {
    render(<BookFromCenterPage />);
    const mobile = screen.getByLabelText('Student mobile number');
    fireEvent.change(mobile, { target: { value: dispatch.mobile } });
    const search = screen.getByRole('button', { name: 'Search' });
    fireEvent.click(search);
    await screen.findByText(dispatch.name);
    expect(api.post).toHaveBeenCalledWith('/center-dispatches/search/mobile',
      { page: 1, bookCode: undefined, mobile: dispatch.mobile }, expect.objectContaining({ signal: expect.anything() }));

    fireEvent.click(search);
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    fireEvent.click(await screen.findByRole('button', { name: 'Copy dispatch for Test Student' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Audit Practice (BOOK-1)')));
    expect(writeText.mock.calls[0][0]).toContain('Receipt number: RECEIPT-1');
    expect(screen.getByLabelText('Name')).toHaveValue(dispatch.name);
    expect(screen.getByLabelText('Number of copies')).toHaveValue(2);
    expect(screen.getByLabelText('Or scan or type book code')).toHaveValue(dispatch.code);
  } finally {
    if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
    else Reflect.deleteProperty(navigator, 'clipboard');
    if (scrollIntoView) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', scrollIntoView);
    else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  }
});
