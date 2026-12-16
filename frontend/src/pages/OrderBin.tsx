import { useRef, useState } from 'react';
import api from '../services/api';

type Entry = {
  _id: string;
  orderCode: string;
  studentName: string;
  trackingId: string;
  deletedAt: string;
};

export function OrderBin({ onRestore }: { onRestore?: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [orders, setOrders] = useState<Entry[]>([]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function openBin() {
    setBusy(true);
    setOrders([]);
    setSearch('');
    setMessage('');
    dialog.current?.showModal();
    try {
      const res = await api.get('/orders/recycle-bin');
      setOrders(res.data.data);
    } catch {
      setMessage('Could not load orders. Close and reopen the bin to retry.');
    } finally {
      setBusy(false);
    }
  }

  async function restore(order: Entry) {
    if (!window.confirm('Restore order ' + order.orderCode + ' for ' + order.studentName + '?')) return;
    setBusy(true);
    try {
      await api.post('/orders/recycle-bin/' + order._id + '/restore');
      setOrders(prev => prev.filter(row => row._id !== order._id));
      setMessage('Restored ' + order.orderCode);
      onRestore?.();
    } catch {
      setMessage('Could not confirm restore. Reopen the bin to check the latest status.');
    } finally {
      setBusy(false);
    }
  }

  const term = search.trim().toLowerCase();
  const matches = orders.filter(row =>
    [row.orderCode, row.studentName, row.trackingId].join(' ').toLowerCase().includes(term)
  );

  return (
    <>
      <button type="button" disabled={busy} onClick={openBin}
        className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100">
        Recycle Bin
      </button>
      <dialog ref={dialog} aria-label="Order Recycle Bin"
        className="m-auto w-[94vw] max-w-3xl rounded-xl p-5 text-sm text-slate-800 shadow-xl backdrop:bg-slate-900/50">
        <div className="flex justify-between items-center">
          <h2 className="text-lg font-bold">Recycle Bin ({orders.length})</h2>
          <button type="button" className="p-2 font-semibold" onClick={() => dialog.current?.close()}>Close</button>
        </div>
        <p>Restore keeps the original order and dispatch history. Stock stays unchanged.</p>
        <input type="search" aria-label="Search deleted orders" placeholder="Student, order code or tracking ID"
          className="my-3 w-full rounded-lg border p-2" value={search} onChange={e => setSearch(e.target.value)} />
        <p role="status" className="text-blue-800">{busy ? 'Working…' : message}</p>
        {!busy && !message && !matches.length && <p>{term ? 'No matches' : 'Recycle Bin is empty'}</p>}
        <ul className="max-h-[55vh] overflow-y-auto divide-y">
          {matches.map(order => (
            <li key={order._id} className="flex items-center justify-between gap-3 py-3">
              <div className="break-all">
                <strong>{order.orderCode} · {order.studentName}</strong>
                <p>Tracking ID {order.trackingId}</p>
                <p className="text-xs text-slate-600">Moved {new Date(order.deletedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</p>
              </div>
              <button type="button" disabled={busy} onClick={() => restore(order)}
                className="rounded-lg bg-emerald-700 px-3 py-2 font-bold text-white disabled:opacity-50">Restore</button>
            </li>
          ))}
        </ul>
      </dialog>
    </>
  );
}
