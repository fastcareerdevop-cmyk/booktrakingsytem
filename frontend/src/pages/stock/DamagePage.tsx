import { FormEvent, useEffect, useState } from 'react';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';
import api from '../../services/api';

const sources = {
  PRINTER: 'Printing / Damage from Printer',
  COURIER: 'Damage Received from Courier',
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
  sourceDetail?: string;
  deductedFromMainStock: boolean;
  createdAt: string;
  updatedAt: string;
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
  const [sourceDetail, setSourceDetail] = useState('');
  const [editing, setEditing] = useState<DamageEntry | null>(null);
  const [deleting, setDeleting] = useState<DamageEntry | null>(null);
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

  function resetForm() {
    setEditing(null);
    setBookSelection('');
    setBookCode('');
    setBookName('');
    setQuantity('');
    setSourceDetail('');
    setDeduct(false);
    setConfirming(false);
    setAttempt(undefined);
  }

  function beginEdit(entry: DamageEntry) {
    resetForm();
    setEditing(entry);
    setBookSelection(catalog.some((book) => book.bookCode === entry.bookCode && book.bookName === entry.bookName)
      ? entry.bookCode : manualBook);
    setBookCode(entry.bookCode);
    setBookName(entry.bookName);
    setQuantity(String(entry.quantity));
    setSource(entry.source);
    setSourceDetail(entry.sourceDetail ?? '');
    setDeduct(entry.deductedFromMainStock);
  }

  async function removeEntry() {
    if (!deleting || saving) return;
    setSaving(true);
    try {
      await api.delete('/stock/damage/' + deleting._id, { data: { updatedAt: deleting.updatedAt } });
      if (editing?._id === deleting._id) resetForm();
      setDeleting(null);
      if (entries.length === 1 && page > 1) setPage(page - 1);
      setRevision((value) => value + 1);
      toastSuccess('Damage entry deleted.');
    } catch (error: any) {
      setDeleting(null);
      toastError(error.response?.data?.message || 'Could not delete this entry.');
    } finally {
      setSaving(false);
    }
  }

  async function save(confirmedDeduction: boolean) {
    const entry = {
      bookCode: bookCode.trim().toUpperCase(),
      bookName: bookName.trim(),
      quantity: Number(quantity),
      source,
      sourceDetail: sourceDetail.trim(),
      deductFromMainStock: deduct,
      confirmedDeduction,
    };
    setSaving(true);

    try {
      if (editing) {
        await api.put('/stock/damage/' + editing._id, { ...entry, updatedAt: editing.updatedAt });
      } else {
        const key = JSON.stringify(entry);
        const entryId = attempt?.key === key ? attempt.id : crypto.randomUUID();
        setAttempt({ key, id: entryId });
        await api.post('/stock/damage', { ...entry, entryId });
        setPage(1);
      }
      resetForm();
      setRevision((value) => value + 1);
      toastSuccess(editing ? 'Damage entry updated.' : 'Damage entry saved.');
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
    if (deduct || editing?.deductedFromMainStock) {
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
              <span>Damage</span>
              <select className={inputClass} value={source} onChange={(event) => {
                setSource(event.target.value as Source);
                setDeduct(false);
              }}>
                {Object.entries(sources).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-sm font-medium sm:col-span-2">
              <span>Damage source</span>
              <input className={inputClass} maxLength={250} value={sourceDetail}
                onChange={(event) => setSourceDetail(event.target.value)} />
            </label>
          </div>
          {source !== 'COURIER' && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={deduct} onChange={(event) => setDeduct(event.target.checked)} />
              Do you want to deduct these books from main stock?
            </label>
          )}
          <div className="flex gap-2">
            <Button type="submit" isLoading={saving}>{editing ? 'Update Damage Entry' : 'Save Damage Entry'}</Button>
            {editing && <Button type="button" variant="outline" onClick={resetForm}>Cancel Edit</Button>}
          </div>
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
                  {['Book code', 'Book name', 'Copies', 'Damage', 'Damage source', 'Main stock deduction', 'Date', 'Actions'].map((label) => (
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
                    <td className="px-5 py-3 break-words">{entry.sourceDetail || '—'}</td>
                    <td className="px-5 py-3">{entry.deductedFromMainStock ? 'Yes' : 'No'}</td>
                    <td className="whitespace-nowrap px-5 py-3">{new Date(entry.createdAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</td>
                    <td className="px-5 py-3">
                      <div className="flex gap-2">
                        <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => {
                          beginEdit(entry);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}>Edit</Button>
                        <Button type="button" size="sm" variant="danger" disabled={saving} onClick={() => setDeleting(entry)}>Delete</Button>
                      </div>
                    </td>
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

      <Modal isOpen={deleting !== null} onClose={() => { if (!saving) setDeleting(null); }} title="Delete Damage Entry">
        <p className="text-sm text-slate-700">Delete the damage entry for {deleting?.bookCode}?</p>
        {deleting?.deductedFromMainStock && (
          <p className="mt-2 text-sm text-slate-700">{deleting.quantity} copies will be restored to main stock.</p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" disabled={saving} onClick={() => setDeleting(null)}>Cancel</Button>
          <Button variant="danger" isLoading={saving} onClick={() => void removeEntry()}>Delete Entry</Button>
        </div>
      </Modal>

      <Modal isOpen={confirming} onClose={() => { if (!saving) setConfirming(false); }} title={editing ? "Confirm Main Stock Change" : "Confirm Main Stock Deduction"}>
        <p className="text-sm text-slate-700">{editing?.deductedFromMainStock && (
          <>The existing deduction is {editing.quantity} copies of {editing.bookCode}. </>
        )}
          {deduct
            ? `Confirm a deduction of ${quantity} copies of ${bookCode.trim().toUpperCase()} for this entry?`
            : 'Restore the existing deduction to main stock?'}</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" disabled={saving} onClick={() => setConfirming(false)}>Cancel</Button>
          <Button isLoading={saving} onClick={() => void save(deduct)}>{editing ? 'Confirm and Save' : 'Deduct and Save'}</Button>
        </div>
      </Modal>
    </section>
  );
}
