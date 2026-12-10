import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { useAuth } from '../context/AuthContext';

vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));

function renderSidebar(role: 'ADMIN' | 'EMPLOYEE', permissions: string[] = []) {
  vi.mocked(useAuth).mockReturnValue({
    user: { name: 'Test User', role, accessStatus: 'ACTIVE', permissions },
    isAdmin: role === 'ADMIN',
    isEmployee: role === 'EMPLOYEE',
    logout: vi.fn(),
  } as unknown as ReturnType<typeof useAuth>);
  const path = role === 'ADMIN' ? '/admin/dashboard' : '/employee/dashboard';
  render(<MemoryRouter initialEntries={[path]}><DashboardLayout /></MemoryRouter>);
  return within(screen.getByRole('navigation', { name: 'Sidebar navigation' }));
}

it('uses the Manage Access categories and keeps admin-only pages under Administration', () => {
  const sidebar = renderSidebar('ADMIN');
  expect(sidebar.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
    'Operations', 'Stock & Inventory', 'Barcodes & Tracking', 'History & Records', 'Administration',
  ]);
  expect(sidebar.queryAllByRole('link')).toHaveLength(0);
  const operations = sidebar.getByRole('button', { name: 'Operations' });
  const stock = sidebar.getByRole('button', { name: 'Stock & Inventory' });
  expect(operations).toHaveAttribute('aria-expanded', 'false');

  fireEvent.click(operations);
  expect(operations).toHaveAttribute('aria-expanded', 'true');
  expect(within(sidebar.getByRole('region', { name: 'Operations' })).getByRole('link', { name: 'Book from Center' })).toBeVisible();
  expect(sidebar.queryByRole('link', { name: 'Damage' })).not.toBeInTheDocument();

  fireEvent.click(stock);
  expect(operations).toHaveAttribute('aria-expanded', 'false');
  expect(sidebar.queryByRole('link', { name: 'Book from Center' })).not.toBeInTheDocument();
  expect(within(sidebar.getByRole('region', { name: 'Stock & Inventory' })).getByRole('link', { name: 'Damage' })).toBeVisible();

  fireEvent.click(stock);
  expect(sidebar.queryAllByRole('link')).toHaveLength(0);
  fireEvent.click(sidebar.getByRole('button', { name: 'Administration' }));
  expect(within(sidebar.getByRole('region', { name: 'Administration' })).getByRole('link', { name: 'Employees' })).toBeVisible();
  fireEvent.click(sidebar.getByRole('button', { name: 'History & Records' }));
  expect(sidebar.getAllByRole('link', { name: 'Dispatch History' })).toHaveLength(1);
});

it('shows employees only categories with granted links, including legacy permission aliases', () => {
  const sidebar = renderSidebar('EMPLOYEE', ['outgoing_orders_2', 'barcode_sheet', 'damage']);
  expect(sidebar.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
    'Operations', 'Stock & Inventory', 'Barcodes & Tracking',
  ]);
  expect(sidebar.queryAllByRole('link')).toHaveLength(0);
  fireEvent.click(sidebar.getByRole('button', { name: 'Operations' }));
  expect(sidebar.getByRole('link', { name: 'Outgoing Sheet' })).toHaveAttribute('href', '/employee/outgoing-orders');
  fireEvent.click(sidebar.getByRole('button', { name: 'Barcodes & Tracking' }));
  expect(sidebar.getByRole('link', { name: 'Student Barcode Sheet' })).toHaveAttribute('href', '/employee/barcode-sheet');
  fireEvent.click(sidebar.getByRole('button', { name: 'Stock & Inventory' }));
  expect(sidebar.getByRole('link', { name: 'Damage' })).toBeVisible();
  expect(sidebar.queryByRole('link', { name: 'Available Stock' })).not.toBeInTheDocument();
});
