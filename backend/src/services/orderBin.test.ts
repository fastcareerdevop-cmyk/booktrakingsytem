import { describe, expect, it, vi } from 'vitest';
import { Order } from '../models';
import { logAudit } from '../utils/audit';
import { deleteOrders, restoreOrder } from './order.service';

vi.mock('../utils/audit', () => ({ logAudit: vi.fn() }));
vi.mock('../models', () => ({
  Order: { find: vi.fn(), updateMany: vi.fn(), collection: { updateOne: vi.fn() } },
}));

describe('order recycle bin', () => {
  const id = '0123456789abcdef01234567';

  it('marks selected orders once and leaves history intact', async () => {
    vi.mocked(Order.find).mockReturnValue({ select: async () => [{ _id: id }] } as any);
    vi.mocked(Order.updateMany).mockResolvedValue({ modifiedCount: 1 } as any);
    expect(await deleteOrders('admin', [id, id])).toMatchObject({ ordersRemoved: 1 });
    expect(Order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ deletedAt: null }),
      { $set: { deletedAt: expect.any(Date), deletedBy: 'admin' } }
    );
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'ORDERS_MOVED_TO_BIN' }));
  });

  it('restores only archived rows and rejects a repeated restore', async () => {
    vi.mocked(Order.collection.updateOne)
      .mockResolvedValueOnce({ modifiedCount: 1 } as any)
      .mockResolvedValueOnce({ modifiedCount: 0 } as any);
    await expect(restoreOrder('admin', id)).resolves.toEqual({ restored: 1 });
    expect(Order.collection.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ deletedAt: { $type: 'date' } }),
      expect.objectContaining({ $unset: { deletedAt: '', deletedBy: '' } })
    );
    await expect(restoreOrder('admin', id)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('rejects empty selection and malformed restore IDs', async () => {
    await expect(deleteOrders('admin', [])).rejects.toMatchObject({ statusCode: 400 });
    await expect(restoreOrder('admin', 'bad')).rejects.toMatchObject({ statusCode: 400 });
  });
});
