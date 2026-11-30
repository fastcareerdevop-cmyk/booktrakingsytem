import { FormEvent, useEffect, useState } from 'react';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';
import api from '../../services/api';

const sources = {
  PRINTER: 'Printing / Damage from Printer',
  COURIER: 'Damage from Courier',
  OTHER: 'Other Damage',
};
type Source = keyof typeof sources;

interface CatalogBook {
  bookCode: string;
  bookName: string;
}

interface AvailableStockPage {
  data: {
    books: CatalogBook[];
    pagination: { totalPages: number };
  };
}

interface DamageEntry extends CatalogBook {
  _id: string;
  quantity: number;
  source: Source;
  deductedFromMainStock: boolean;
  createdAt: string;
}

const manualBook = '__manual__';
const inputClass = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm';

export function DamagePage() {
  const { error: toastError, success: toastSuccess } = useToast();
  const [catalog, setCatalog] = useState<CatalogBook[]>([]);
  const [catalogStatus, setCatalogStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [bookSelection, setBookSelection] = useState('');
  const [bookCode, setBookCode] = useState('');
  const [bookName, setBookName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [source, setSource] = useState<Source>('PRINTER');
  const [deduct, setDeduct] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState<{ key: string; id: string }>();
  const [entries, setEntries] = useState<DamageEntry[]>([]);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [revision, setRevision] = useState(0);
  const [historyStatus, setHistoryStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    const controller = new AbortController();
    async function loadCatalog() {
      try {
        const books: CatalogBook[] = [];
        let page = 1;
        let totalPages = 1;
        do {
          const { data } = await api.get<AvailableStockPage>('/stock/available', {
            params: { page, limit: 100, sortBy: 'bookCode', sortOrder: 'asc' },
            signal: controller.signal,
          });
          books.push(...data.data.books);
          totalPages = data.data.pagination.totalPages;
          page += 1;
        } while (page <= totalPages);

        if (controller.signal.aborted) return;
        setCatalog(books);
        setCatalogStatus('ready');
      } catch {
        if (!controller.signal.aborted) setCatalogStatus('error');
      }
    }
    void loadCatalog();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setHistoryStatus('loading');
    api.get('/stock/damage', { params: { page }, signal: controller.signal })
      .then(({ data }) => {
        setEntries(data.data.entries);
        setPageCount(Math.max(1, Math.ceil(data.data.total / data.data.pageSize)));
        setHistoryStatus('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) setHistoryStatus('error');
      });
    return () => controller.abort();
  }, [page, revision]);

  function selectBook(code: string) {
    const book = catalog.find((item) => item.bookCode === code);
    setBookSelection(code);
    setBookCode(book?.bookCode ?? '');
    setBookName(book?.bookName ?? '');
  }

  async function save(confirmedDeduction: boolean) {
    const entry = {
      bookCode: bookCode.trim().toUpperCase(),
      bookName: bookName.trim(),
      quantity: Number(quantity),
      source,
      deductFromMainStock: deduct,
      confirmedDeduction,
    };
    const key = JSON.stringify(entry);
    const entryId = attempt?.key === key ? attempt.id : crypto.randomUUID();
    setAttempt({ key, id: entryId });
    setSaving(true);

    try {
      await api.post('/stock/damage', { ...entry, entryId });
      setBookSelection('');
      setBookCode('');
      setBookName('');
      setQuantity('');
      setDeduct(false);
      setConfirming(false);
      setAttempt(undefined);
      setPage(1);
      setRevision((value) => value + 1);
      toastSuccess('Damage entry saved.');
    } catch (error: any) {
      setConfirming(false);
      toastError(error.response?.data?.message || 'Could not save this entry. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!bookCode.trim() || !bookName.trim()) {
      toastError('Enter the book code and book name.');
      return;
    }
    if (deduct) {
      setConfirming(true);
    } else {
      void save(false);
    }
  }

  return (
    <section className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-slate-900">Damage</h1>
        <p className="text-sm text-slate-600">Record and track damaged book stock.</p>
      </header>

      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <fieldset disabled={saving} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1 text-sm font-medium">
              <span>Book code</span>
              <select className={inputClass} required value={bookSelection} onChange={(event) => selectBook(event.target.value)}>
                <option value="">Select book code</option>
                {catalog.map((book) => (
                  <option key={book.bookCode} value={book.bookCode}>{book.bookCode}</option>
                ))}
                <option value={manualBook}>Enter an unlisted book</option>
              </select>
            </label>
            <label className="space-y-1 text-sm font-medium">
              <span>Book name</span>
              <select className={inputClass} required value={bookSelection} onChange={(event) => selectBook(event.target.value)}>
                <option value="">Select book name</option>
                {[...catalog]
                  .sort((a, b) => a.bookName.localeCompare(b.bookName) || a.bookCode.localeCompare(b.bookCode))
                  .map((book) => (
                    <option key={book.bookCode} value={book.bookCode}>{book.bookName} ({book.bookCode})</option>
                  ))}
                <option value={manualBook}>Enter an unlisted book</option>
              </select>
            </label>
            {catalogStatus !== 'ready' && (
              <p className="text-sm text-slate-600 sm:col-span-2" role="status">
                {catalogStatus === 'loading' ? 'Loading books…' : 'Could not load the book catalog. You can enter the book manually.'}
              </p>
            )}
            {bookSelection === manualBook && (
              <>
                <label className="space-y-1 text-sm font-medium">
                  <span>Enter book code</span>
                  <input className={inputClass} required maxLength={100} value={bookCode} onChange={(event) => setBookCode(event.target.value)} />
                </label>
                <label className="space-y-1 text-sm font-medium">
                  <span>Enter book name</span>
                  <input className={inputClass} required maxLength={250} value={bookName} onChange={(event) => setBookName(event.target.value)} />
                </label>
              </>
            )}
            <label className="space-y-1 text-sm font-medium">
              <span>Damaged copies</span>
              <input className={inputClass} type="number" min={1} max={Number.MAX_SAFE_INTEGER} step={1} required value={quantity} onChange={(event) => setQuantity(event.target.value)} />
            </label>
            <label className="space-y-1 text-sm font-medium">
              <span>Damage source</span>
              <select className={inputClass} value={source} onChange={(event) => {
                setSource(event.target.value as Source);
                setDeduct(false);
              }}>
                {Object.entries(sources).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
          {source !== 'COURIER' && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={deduct} onChange={(event) => setDeduct(event.target.checked)} />
              Do you want to deduct these books from main stock?
            </label>
          )}
          <Button type="submit" isLoading={saving}>Save Damage Entry</Button>
        </fieldset>
      </form>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <h2 className="border-b border-slate-200 px-5 py-4 text-base font-semibold">Damage Stock Entries</h2>
        {historyStatus === 'loading' && <p className="p-5 text-sm text-slate-600" role="status">Loading damage entries…</p>}
        {historyStatus === 'error' && (
          <div className="flex items-center gap-3 p-5 text-sm">
            <p role="alert">Could not load damage entries.</p>
            <Button variant="outline" onClick={() => setRevision((value) => value + 1)}>Retry</Button>
          </div>
        )}
        {historyStatus === 'ready' && entries.length === 0 && <p className="p-5 text-sm text-slate-600">No damaged books recorded yet.</p>}
        {historyStatus === 'ready' && entries.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  {['Book code', 'Book name', 'Copies', 'Source', 'Main stock deduction', 'Date'].map((label) => (
                    <th key={label} scope="col" className="whitespace-nowrap px-5 py-3 font-medium">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {entries.map((entry) => (
                  <tr key={entry._id}>
                    <td className="px-5 py-3 font-medium">{entry.bookCode}</td>
                    <td className="px-5 py-3">{entry.bookName}</td>
                    <td className="px-5 py-3">{entry.quantity}</td>
                    <td className="px-5 py-3">{sources[entry.source]}</td>
                    <td className="px-5 py-3">{entry.deductedFromMainStock ? 'Yes' : 'No'}</td>
                    <td className="whitespace-nowrap px-5 py-3">{new Date(entry.createdAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pageCount > 1 && (
          <nav aria-label="Damage entries pages" className="flex items-center justify-end gap-3 border-t border-slate-100 p-4 text-sm">
            <Button variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
            <span>Page {page} of {pageCount}</span>
            <Button variant="outline" disabled={page === pageCount} onClick={() => setPage(page + 1)}>Next</Button>
          </nav>
        )}
      </div>

      <Modal isOpen={confirming} onClose={() => { if (!saving) setConfirming(false); }} title="Confirm Main Stock Deduction">
        <p className="text-sm text-slate-700">Are you sure you want to deduct {quantity} copies of {bookCode.trim().toUpperCase()} from main stock?</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" disabled={saving} onClick={() => setConfirming(false)}>Cancel</Button>
          <Button isLoading={saving} onClick={() => void save(true)}>Deduct and Save</Button>
        </div>
      </Modal>
    </section>
  );
}
