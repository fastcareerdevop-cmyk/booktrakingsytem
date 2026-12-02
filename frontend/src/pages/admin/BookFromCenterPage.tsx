import { FormEvent, useEffect, useRef, useState } from 'react';
import api from '../../services/api';

type Recipient = '' | 'STUDENT' | 'FACULTY' | 'OTHER';
type ItemType = 'PRODUCT' | 'BOOK';
interface Book { bookCode: string; bookName: string; availableQuantity: number; isActive: boolean }
interface Product { id: string; productCode: string; productName: string; books: string[]; isActive: boolean }
interface IssuedBook { bookCode: string; bookName: string; quantity: number; remainingStock: number }
interface Dispatch {
  _id: string;
  name: string;
  recipientType: Exclude<Recipient, ''>;
  itemType: ItemType;
  code: string;
  books: IssuedBook[];
  remark: string;
  createdAt: string;
}
interface History { rows: Dispatch[]; page: number; limit: number; total: number; copies: number }

const recipients = { STUDENT: 'Student', FACULTY: 'Faculty', OTHER: 'Other' };
const inputClass = 'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 [&:required:invalid]:border-red-500';
const primaryButton = 'rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const secondaryButton = 'rounded-lg border border-slate-300 px-3 py-1.5 text-sm disabled:opacity-50';

function RequiredMark() {
  return <span className="ml-1 font-semibold text-red-600" aria-hidden="true">*</span>;
}

function errorMessage(error: unknown, fallback: string) {
  const data = (error as { response?: { data?: { message?: string; details?: { message?: string }[] } } })?.response?.data;
  return data?.details?.[0]?.message || data?.message || fallback;
}

export function BookFromCenterPage() {
  const [recipient, setRecipient] = useState<Recipient>('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [remark, setRemark] = useState('');
  const [itemType, setItemType] = useState<ItemType>('PRODUCT');
  const [code, setCode] = useState('');
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [catalog, setCatalog] = useState<{ books: Book[]; products: Product[] }>();
  const [catalogError, setCatalogError] = useState('');
  const [catalogReload, setCatalogReload] = useState(0);
  const [status, setStatus] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<History>();
  const [historyError, setHistoryError] = useState('');
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyBook, setHistoryBook] = useState('');
  const [historyReload, setHistoryReload] = useState(0);
  const pending = useRef<{ payload: string; id: string }>();
  const inProgress = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    setCatalogError('');
    api.get('/stock/barcode-catalog', { signal: controller.signal })
      .then(({ data }) => setCatalog(data.data))
      .catch((error) => {
        if (!controller.signal.aborted) setCatalogError(errorMessage(error, 'Could not load the book and product catalog.'));
      });
    return () => controller.abort();
  }, [catalogReload]);

  useEffect(() => {
    const controller = new AbortController();
    setHistoryError('');
    setHistoryLoading(true);
    api.get('/center-dispatches', {
      params: { page: historyPage, bookCode: historyBook.trim() || undefined },
      signal: controller.signal,
    }).then(({ data }) => setHistory(data.data))
      .catch((error) => {
        if (!controller.signal.aborted) {
          setHistory(undefined);
          setHistoryError(errorMessage(error, 'Could not load center dispatch history.'));
        }
      }).finally(() => {
        if (!controller.signal.aborted) setHistoryLoading(false);
      });
    return () => controller.abort();
  }, [historyPage, historyBook, historyReload]);

  const cleanCode = code.trim().toUpperCase();
  const activeBooks = catalog?.books.filter((book) => book.isActive) ?? [];
  const activeProducts = catalog?.products.filter((product) => product.isActive && product.books.length) ?? [];
  const matchingProducts = activeProducts.filter((product) => product.productCode === cleanCode);
  const selectedProduct = matchingProducts.find((product) => product.id === productId)
    ?? (matchingProducts.length === 1 ? matchingProducts[0] : undefined);
  const selectedBook = activeBooks.find((book) => book.bookCode === cleanCode);
  const ready = itemType === 'PRODUCT' ? Boolean(selectedProduct) : Boolean(selectedBook);
  const bookCodes = itemType === 'PRODUCT' ? selectedProduct?.books ?? [] : selectedBook ? [selectedBook.bookCode] : [];
  const stockByCode = new Map(activeBooks.map((book) => [book.bookCode, book]));
  const contactRequired = recipient !== 'FACULTY';

  const dispatch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inProgress.current || !ready || !recipient || !name.trim() || !remark.trim()) return;
    const fields = {
      recipientType: recipient, name: name.trim(), email: email.trim(), mobile: mobile.trim(),
      remark: remark.trim(), itemType, code: cleanCode, quantity: Number(quantity),
      ...(itemType === 'PRODUCT' ? { productId: selectedProduct?.id } : {}),
    };
    const payload = JSON.stringify(fields);
    if (pending.current?.payload !== payload) pending.current = { payload, id: crypto.randomUUID() };
    inProgress.current = true;
    setSaving(true);
    setFormError('');
    setStatus('');
    try {
      const { data } = await api.post('/center-dispatches', { ...fields, requestId: pending.current.id });
      const books: IssuedBook[] = data.data.books;
      setStatus(`Dispatched ${books.reduce((sum, book) => sum + book.quantity, 0)} copies from main stock.`);
      pending.current = undefined;
      setName('');
      setEmail('');
      setMobile('');
      setRemark('');
      setCode('');
      setProductId('');
      setQuantity('1');
      setHistoryPage(1);
      setHistoryBook('');
      setHistoryReload((value) => value + 1);
      setCatalogReload((value) => value + 1);
    } catch (error) {
      setFormError(errorMessage(error, 'Could not confirm dispatch. Retry with the same details to check or complete it.'));
    } finally {
      inProgress.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-slate-900">Book from Center</h1>
      <form onSubmit={dispatch} className="rounded-xl border border-slate-200 bg-white p-5">
        <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Recipient type<RequiredMark />
            <select className={inputClass} value={recipient} required onChange={(event) => setRecipient(event.target.value as Recipient)}>
              <option value="">Select recipient type</option>
              {Object.entries(recipients).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          {recipient && <>
            <label className="text-sm font-medium">
              Name<RequiredMark />
              <input className={inputClass} required maxLength={160} value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <label className="text-sm font-medium">
              Email {contactRequired ? <RequiredMark /> : '(optional)'}
              <input className={inputClass} type="email" required={contactRequired} maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
            <label className="text-sm font-medium">
              Mobile number {contactRequired ? <RequiredMark /> : '(optional)'}
              <input className={inputClass} type="tel" required={contactRequired} maxLength={30} value={mobile} onChange={(event) => setMobile(event.target.value)} />
            </label>
            <label className="text-sm font-medium sm:col-span-2">
              Remark<RequiredMark />
              <textarea className={inputClass} required maxLength={1000} rows={2} value={remark} onChange={(event) => setRemark(event.target.value)} />
            </label>
            <label className="text-sm font-medium">
              Dispatch item<RequiredMark />
              <select className={inputClass} required value={itemType} onChange={(event) => {
                setItemType(event.target.value as ItemType);
                setCode('');
                setProductId('');
              }}>
                <option value="PRODUCT">Product bundle</option>
                <option value="BOOK">Single book</option>
              </select>
            </label>
            <label className="text-sm font-medium">
              {itemType === 'PRODUCT' ? 'Product code' : 'Book code'}<RequiredMark />
              <select className={inputClass} required value={itemType === 'PRODUCT' ? selectedProduct?.id ?? '' : selectedBook?.bookCode ?? ''}
                onChange={(event) => {
                  const value = event.target.value;
                  const product = itemType === 'PRODUCT' ? activeProducts.find((entry) => entry.id === value) : undefined;
                  setCode(itemType === 'PRODUCT' ? product?.productCode ?? '' : value);
                  setProductId(product?.id ?? '');
                }}>
                <option value="">{matchingProducts.length > 1 ? 'Choose the exact product' : 'Select a code'}</option>
                {itemType === 'PRODUCT'
                  ? activeProducts.map((product) => <option key={product.id} value={product.id}>{product.productCode} · {product.productName}</option>)
                  : activeBooks.map((book) => <option key={book.bookCode} value={book.bookCode}>{book.bookCode} · {book.bookName}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium">
              Or scan or type {itemType === 'PRODUCT' ? 'product code' : 'book code'}
              <input className={inputClass} required maxLength={128} value={code} autoComplete="off"
                onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
                onChange={(event) => { setCode(event.target.value); setProductId(''); }} />
            </label>
            {itemType === 'PRODUCT' && matchingProducts.length > 1 && !selectedProduct && (
              <p className="text-sm text-amber-800 sm:col-span-2">Multiple products use this code. Select the exact product from the dropdown.</p>
            )}
            <label className="text-sm font-medium">
              {itemType === 'PRODUCT' ? 'Number of bundles' : 'Number of copies'}<RequiredMark />
              <input className={inputClass} type="number" required min={1} max={1000} value={quantity} onChange={(event) => setQuantity(event.target.value)} />
            </label>
            {catalog && cleanCode && (itemType === 'BOOK' ? !selectedBook : !matchingProducts.length) &&
              <p className="text-sm text-rose-700 sm:col-span-2">Code unavailable. Choose an active code from the catalog.</p>}
            {!catalog && !catalogError && <p className="text-sm text-slate-500">Loading codes…</p>}
            {catalogError && <p role="alert" className="text-sm text-rose-700 sm:col-span-2">{catalogError}{' '}
              <button type="button" className="underline" onClick={() => setCatalogReload((value) => value + 1)}>Retry</button>
            </p>}
            {bookCodes.length > 0 && (
              <ul className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm sm:col-span-2" aria-label="Books in this dispatch">
                {bookCodes.map((bookCode) => (
                  <li key={bookCode}>{bookCode} {stockByCode.get(bookCode)?.bookName} · {stockByCode.get(bookCode)?.availableQuantity ?? 0} in stock</li>
                ))}
              </ul>
            )}
            <div className="sm:col-span-2">
              <button className={primaryButton} type="submit" disabled={!ready || saving || !name.trim() || !remark.trim()}>
                {saving ? 'Dispatching…' : 'Dispatch books'}
              </button>
            </div>
          </>}
        </fieldset>
        {formError && <p role="alert" className="mt-3 text-sm text-rose-700">{formError}</p>}
        {status && <p role="status" className="mt-3 text-sm text-emerald-700">{status}</p>}
      </form>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Center dispatch history</h2>
            {history && !historyLoading && <p className="text-sm text-slate-600">{history.copies} copies removed from stock</p>}
          </div>
          <label className="text-sm font-medium">
            Filter by book code
            <input className={inputClass} list="center-history-books" value={historyBook} maxLength={128}
              onChange={(event) => { setHistoryPage(1); setHistoryBook(event.target.value); }} />
          </label>
          <datalist id="center-history-books">
            {catalog?.books.map((book) => <option key={book.bookCode} value={book.bookCode}>{book.bookName}</option>)}
          </datalist>
        </div>
        {historyError && <p role="alert" className="mt-3 text-sm text-rose-700">{historyError}{' '}
          <button type="button" className="underline" onClick={() => setHistoryReload((value) => value + 1)}>Retry</button>
        </p>}
        {historyLoading ? <p className="mt-4 text-sm text-slate-500">Loading history…</p> : history && (
          history.rows.length === 0 ? <p className="mt-4 text-sm text-slate-500">No matching dispatches.</p> : (
            <>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-slate-700"><tr>
                    {['Date', 'Recipient', 'Dispatched item', 'Books removed', 'Remark'].map((heading) =>
                      <th key={heading} scope="col" className="px-3 py-2">{heading}</th>
                    )}
                  </tr></thead>
                  <tbody className="divide-y divide-slate-200">
                    {history.rows.map((row) => <tr key={row._id} className="align-top">
                      <td className="whitespace-nowrap px-3 py-2">{new Date(row.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</td>
                      <td className="px-3 py-2">{row.name}<div className="text-slate-500">{recipients[row.recipientType]}</div></td>
                      <td className="px-3 py-2">{row.code}<div className="text-slate-500">{row.itemType === 'PRODUCT' ? 'Product bundle' : 'Single book'}</div></td>
                      <td className="px-3 py-2">
                        <ul>{row.books.filter((book) => !historyBook.trim() || book.bookCode === historyBook.trim().toUpperCase()).map((book) =>
                          <li key={book.bookCode}>{book.bookCode} · {book.quantity} removed · {book.remainingStock} left</li>
                        )}</ul>
                      </td>
                      <td className="break-words px-3 py-2">{row.remark}</td>
                    </tr>)}
                  </tbody>
                </table>
              </div>
              <div className="mt-4 flex items-center justify-end gap-3 text-sm">
                <button type="button" className={secondaryButton} disabled={historyPage <= 1}
                  onClick={() => setHistoryPage((page) => page - 1)}>Previous</button>
                <span>Page {history.page} of {Math.ceil(history.total / history.limit)}</span>
                <button type="button" className={secondaryButton} disabled={history.page * history.limit >= history.total}
                  onClick={() => setHistoryPage((page) => page + 1)}>Next</button>
              </div>
            </>
          )
        )}
      </section>
    </div>
  );
}
