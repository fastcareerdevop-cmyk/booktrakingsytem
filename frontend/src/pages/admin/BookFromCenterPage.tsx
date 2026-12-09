import { FormEvent, useEffect, useId, useRef, useState } from 'react';
import api from '../../services/api';
import { Modal } from '../../components/common/Modal';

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
  receiptNumber?: string;
  createdAt: string;
}
interface EditableDispatch extends Dispatch {
  email?: string;
  mobile?: string;
  productId?: string;
  quantity: number;
  revision: number;
}
interface History { rows: Dispatch[]; page: number; limit: number; total: number; copies: number }

const dispatchActions = ['Edit', 'View', 'Copy'] as const;
type DispatchAction = typeof dispatchActions[number];

function dispatchDate(date: string) {
  return new Date(date).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
}

const recipients = { STUDENT: 'Student', FACULTY: 'Faculty', OTHER: 'Other' };
const inputClass = 'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900';
const primaryButton = 'rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const secondaryButton = 'rounded-lg border border-slate-300 px-3 py-1.5 text-sm disabled:opacity-50';

function errorMessage(error: unknown, fallback: string) {
  const data = (error as { response?: { data?: { message?: string; details?: { message?: string }[] } } })?.response?.data;
  return data?.details?.[0]?.message || data?.message || fallback;
}

interface CodeDropdownProps {
  label: string;
  value: string;
  placeholder: string;
  options: { value: string; label: string }[];
  onSelect: (value: string) => void;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

function CodeDropdown({ label, value, placeholder, options, onSelect, ...errorProps }: CodeDropdownProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = options.find((option) => option.value === value);
  const matches = options.filter((option) => option.label.toLowerCase().includes(query.trim().toLowerCase()));

  function choose(value: string) {
    onSelect(value);
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div className="relative text-sm font-medium"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.preventDefault();
          setOpen(false);
          trigger.current?.focus();
        }
      }}>
      <span id={`${id}-label`}>{label}</span>
      <button ref={trigger} type="button" className={`${inputClass} flex items-center justify-between gap-2 text-left`}
        aria-labelledby={`${id}-label ${id}-value`} aria-expanded={open} aria-controls={open ? `${id}-choices` : undefined}
        {...errorProps} onMouseDown={(event) => { if (open) event.preventDefault(); }}
        onClick={() => {
          setQuery('');
          setOpen(!open);
          if (open) trigger.current?.focus();
        }}>
        <span id={`${id}-value`}>{selected?.label ?? placeholder}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div id={`${id}-choices`} className="absolute z-10 mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 shadow-lg">
          <input autoFocus autoComplete="off" type="search" aria-label={`Search ${label.toLowerCase()}`}
            placeholder="Search by code or name" className={inputClass} value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                if (matches.length === 1) choose(matches[0].value);
              }
            }} />
          <div className="mt-2 max-h-60 overflow-y-auto">
            {matches.map((option) => (
              <button key={option.value} type="button" aria-pressed={option.value === value}
                className="block w-full rounded px-3 py-2 text-left hover:bg-slate-100 focus-visible:bg-slate-100 aria-pressed:bg-slate-100"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(option.value)}>
                {option.label}
              </button>
            ))}
            {!matches.length && <p role="status" className="px-3 py-2 text-slate-600">No matching codes.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

export function BookFromCenterPage() {
  const formRef = useRef<HTMLFormElement>(null);
  const [editing, setEditing] = useState<EditableDispatch>();
  const [viewing, setViewing] = useState<EditableDispatch>();
  const [loadingAction, setLoadingAction] = useState<{ id: string; action: DispatchAction }>();
  const [actionError, setActionError] = useState('');

  const [recipient, setRecipient] = useState<Recipient>('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [remark, setRemark] = useState('');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [itemType, setItemType] = useState<ItemType>('PRODUCT');
  const [code, setCode] = useState('');
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [catalog, setCatalog] = useState<{ books: Book[]; products: Product[] }>();
  const [catalogError, setCatalogError] = useState('');
  const [catalogReload, setCatalogReload] = useState(0);
  const [status, setStatus] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<History>();
  const [historyError, setHistoryError] = useState('');
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyBook, setHistoryBook] = useState('');
  const [mobileSearchInput, setMobileSearchInput] = useState('');
  const [historyMobile, setHistoryMobile] = useState('');
  const [mobileSearchError, setMobileSearchError] = useState('');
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
    const params = { page: historyPage, bookCode: historyBook.trim() || undefined };
    const request = historyMobile
      ? api.post('/center-dispatches/search/mobile', { ...params, mobile: historyMobile }, { signal: controller.signal })
      : api.get('/center-dispatches', { params, signal: controller.signal });
    request.then(({ data }) => {
      if (!controller.signal.aborted) setHistory(data.data);
    })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setHistory(undefined);
          setHistoryError(errorMessage(error, historyMobile ? 'Could not search by mobile number.' : 'Could not load center dispatch history.'));
        }
      }).finally(() => {
        if (!controller.signal.aborted) setHistoryLoading(false);
      });
    return () => controller.abort();
  }, [historyPage, historyBook, historyMobile, historyReload]);

  function searchByMobile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const mobile = mobileSearchInput.trim();
    if (!/^\+?[\d\s()-]+$/.test(mobile) || !/^\d{7,15}$/.test(mobile.replace(/\D/g, ''))) {
      setMobileSearchError('Enter a valid student mobile number.');
      return;
    }
    setMobileSearchError('');
    setHistoryPage(1);
    setHistoryMobile(mobile);
    setHistoryReload((value) => value + 1);
  }

  const formValues = { recipient, name, email, mobile, remark, receiptNumber, itemType, code, productId, quantity };
  const createDraft = useRef<typeof formValues>();

  function loadForm(values: typeof formValues) {
    setRecipient(values.recipient);
    setName(values.name);
    setEmail(values.email);
    setMobile(values.mobile);
    setRemark(values.remark);
    setReceiptNumber(values.receiptNumber);
    setItemType(values.itemType);
    setCode(values.code);
    setProductId(values.productId);
    setQuantity(values.quantity);
    setAttempted(false);
    setFormError('');
    setStatus('');
  }

  async function runDispatchAction(id: string, action: DispatchAction) {
    setLoadingAction({ id, action });
    setActionError('');
    try {
      const { data } = await api.get<{ data: EditableDispatch }>(`/center-dispatches/${encodeURIComponent(id)}`);
      const entry = data.data;
      if (action === 'View') {
        setViewing(entry);
        return;
      }

      const fields = {
        recipient: entry.recipientType,
        name: entry.name,
        email: entry.email ?? '',
        mobile: entry.mobile ?? '',
        remark: entry.remark,
        receiptNumber: entry.receiptNumber ?? '',
        itemType: entry.itemType,
        code: entry.code,
        productId: entry.productId ?? '',
        quantity: String(entry.quantity),
      };
      if (action === 'Copy') {
        closeEdit();
        loadForm(fields);
        const summary = [
          `Date: ${dispatchDate(entry.createdAt)}`,
          `Recipient type: ${recipients[entry.recipientType]}`,
          `Name: ${entry.name}`,
          `Email: ${entry.email || '—'}`,
          `Mobile number: ${entry.mobile || '—'}`,
          `Receipt number: ${entry.receiptNumber || '—'}`,
          `${entry.itemType === 'PRODUCT' ? 'Product bundle' : 'Single book'}: ${entry.code}`,
          `Quantity: ${entry.quantity}`,
          `Remark: ${entry.remark || '—'}`,
          'Books removed:',
          ...entry.books.map((book) =>
            `- ${book.bookName} (${book.bookCode}) · ${book.quantity} removed · ${book.remainingStock} left`),
        ].join('\n');
        try {
          await navigator.clipboard.writeText(summary);
          setStatus('Dispatch details copied to the clipboard and the new dispatch form.');
        } catch {
          setStatus('Dispatch details copied to the new dispatch form.');
          setFormError('Clipboard access failed. You can still view the original dispatch details.');
        }
      } else {
        if (!editing) createDraft.current = formValues;
        loadForm(fields);
        setEditing(entry);
      }
      formRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      formRef.current?.focus({ preventScroll: true });
    } catch (error) {
      setActionError(errorMessage(error, `Could not ${action.toLowerCase()} this dispatch.`));
    } finally {
      setLoadingAction(undefined);
    }
  }

  function closeEdit() {
    if (createDraft.current) loadForm(createDraft.current);
    createDraft.current = undefined;
    setEditing(undefined);
  }

  const cleanCode = code.trim().toUpperCase();
  const activeBooks = catalog?.books.filter((book) => book.isActive) ?? [];
  const activeProducts = catalog?.products.filter((product) => product.isActive && product.books.length) ?? [];
  const matchingProducts = activeProducts.filter((product) => product.productCode === cleanCode);
  const selectedProduct = matchingProducts.find((product) => product.id === productId)
    ?? (matchingProducts.length === 1 ? matchingProducts[0] : undefined);
  const selectedBook = activeBooks.find((book) => book.bookCode === cleanCode);
  const originalItem = editing && editing.code === cleanCode && editing.itemType === itemType &&
    (editing.productId ?? '') === productId ? editing : undefined;
  const ready = Boolean(originalItem || (itemType === 'PRODUCT' ? selectedProduct : selectedBook));
  const bookCodes = originalItem?.books.map(book => book.bookCode)
    ?? (itemType === 'PRODUCT' ? selectedProduct?.books ?? [] : selectedBook ? [selectedBook.bookCode] : []);
  const originalOption = Boolean(originalItem &&
    (itemType === 'PRODUCT' ? !originalItem.productId || !selectedProduct : !selectedBook));
  const selectValue = originalOption ? 'original' : itemType === 'PRODUCT' ? selectedProduct?.id ?? '' : selectedBook?.bookCode ?? '';
  const codeOptions = itemType === 'PRODUCT'
    ? activeProducts.map((product) => ({ value: product.id, label: `${product.productCode} · ${product.productName}` }))
    : activeBooks.map((book) => ({ value: book.bookCode, label: `${book.bookCode} · ${book.bookName}` }));
  if (originalOption) codeOptions.unshift({ value: 'original', label: `${originalItem?.code} · Original dispatch item` });
  const stockByCode = new Map(activeBooks.map((book) => [book.bookCode, book]));
  const contactRequired = recipient !== 'FACULTY';

  const copies = Number(quantity);
  const emailValue = email.trim();
  const mobileValue = mobile.trim();
  const errors = {
    recipient: recipient ? '' : 'Select a recipient type.',
    name: name.trim() ? '' : 'Name is required.',
    email: !emailValue ? (contactRequired ? 'Email is required.' : '')
      : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue) ? '' : 'Enter a valid email address.',
    mobile: !mobileValue ? (contactRequired ? 'Mobile number is required.' : '')
      : /^\+?[\d\s()-]+$/.test(mobileValue) && /^\d{7,15}$/.test(mobileValue.replace(/\D/g, ''))
        ? '' : 'Enter a valid mobile number.',
    remark: remark.trim() ? '' : 'Remark is required.',
    code: ready ? '' : !cleanCode ? `Choose or enter a ${itemType === 'PRODUCT' ? 'product' : 'book'} code.`
      : matchingProducts.length > 1 && itemType === 'PRODUCT' ? 'Choose the exact product from the dropdown.'
        : 'Choose an active code from the catalog.',
    quantity: !quantity.trim() ? 'Quantity is required.'
      : Number.isInteger(copies) && copies >= 1 && copies <= 1000 ? '' : 'Enter a whole quantity from 1 to 1000.',
  };
  const fieldError = (name: keyof typeof errors) => attempted && errors[name] && (
    <span id={`center-error-${name}`} className="mt-1 block text-sm font-normal text-red-700" role="alert">
      {errors[name]}
    </span>
  );
  const fieldErrorProps = (name: keyof typeof errors) => ({
    'aria-invalid': attempted && Boolean(errors[name]) || undefined,
    'aria-describedby': attempted && errors[name] ? `center-error-${name}` : undefined,
  });

  const dispatch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inProgress.current || loadingAction) return;
    setAttempted(true);
    setFormError('');
    setStatus('');
    if (!recipient || Object.values(errors).some(Boolean)) return;
    const fields = {
      recipientType: recipient, name: name.trim(), email: email.trim(), mobile: mobile.trim(),
      remark: remark.trim(), receiptNumber: receiptNumber.trim(), itemType, code: cleanCode, quantity: Number(quantity),
      ...(itemType === 'PRODUCT' ? { productId: originalItem ? originalItem.productId : selectedProduct?.id } : {}),
    };
    inProgress.current = true;
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/center-dispatches/${encodeURIComponent(editing._id)}`, { ...fields, revision: editing.revision });
        closeEdit();
        setStatus('Center dispatch updated.');
        setHistoryReload(value => value + 1);
        setCatalogReload(value => value + 1);
        return;
      }
      const payload = JSON.stringify(fields);
      if (pending.current?.payload !== payload) pending.current = { payload, id: crypto.randomUUID() };
      const { data } = await api.post('/center-dispatches', { ...fields, requestId: pending.current.id });
      const books: IssuedBook[] = data.data.books;
      setStatus(`Dispatched ${books.reduce((sum, book) => sum + book.quantity, 0)} copies from main stock.`);
      pending.current = undefined;
      setAttempted(false);
      setName('');
      setEmail('');
      setMobile('');
      setRemark('');
      setReceiptNumber('');
      setCode('');
      setProductId('');
      setQuantity('1');
      setHistoryPage(1);
      setHistoryBook('');
      setHistoryReload((value) => value + 1);
      setCatalogReload((value) => value + 1);
    } catch (error) {
      setFormError(errorMessage(error, editing
        ? 'Could not update the dispatch. Reopen it to confirm the latest details.'
        : 'Could not confirm dispatch. Retry with the same details to check or complete it.'));
    } finally {
      inProgress.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-slate-900">Book from Center</h1>
      <form ref={formRef} tabIndex={-1} noValidate onSubmit={dispatch} className="scroll-mt-4 rounded-xl border border-slate-200 bg-white p-5">
        {editing && <h2 className="mb-4 text-lg font-semibold text-slate-900">Edit center dispatch</h2>}
        <fieldset disabled={saving || Boolean(loadingAction)} className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Recipient type
            <select className={inputClass} value={recipient} required {...fieldErrorProps('recipient')} onChange={(event) => {
              setRecipient(event.target.value as Recipient);
              setAttempted(false);
            }}>
              <option value="">Select recipient type</option>
              {Object.entries(recipients).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            {fieldError('recipient')}
          </label>
          {recipient && <>
            <label className="text-sm font-medium">
              Name
              <input className={inputClass} required maxLength={160} {...fieldErrorProps('name')} value={name} onChange={(event) => setName(event.target.value)} />
              {fieldError('name')}
            </label>
            <div className="grid gap-4 sm:col-span-2 sm:grid-cols-3">
              <label className="text-sm font-medium">
                Email {contactRequired ? '' : '(optional)'}
                <input className={inputClass} type="email" required={contactRequired} maxLength={254} {...fieldErrorProps('email')} value={email} onChange={(event) => setEmail(event.target.value)} />
                {fieldError('email')}
              </label>
              <label className="text-sm font-medium">
                Mobile number {contactRequired ? '' : '(optional)'}
                <input className={inputClass} type="tel" required={contactRequired} maxLength={30} {...fieldErrorProps('mobile')} value={mobile} onChange={(event) => setMobile(event.target.value)} />
                {fieldError('mobile')}
              </label>
              <label className="text-sm font-medium">
                Receipt Number (optional)
                <input className={inputClass} maxLength={128} value={receiptNumber} onChange={(event) => setReceiptNumber(event.target.value)} />
              </label>
            </div>
            <label className="text-sm font-medium sm:col-span-2">
              Remark
              <textarea className={inputClass} required maxLength={1000} rows={2} {...fieldErrorProps('remark')} value={remark} onChange={(event) => setRemark(event.target.value)} />
              {fieldError('remark')}
            </label>
            <label className="text-sm font-medium">
              Dispatch item
              <select className={inputClass} required value={itemType} onChange={(event) => {
                setItemType(event.target.value as ItemType);
                setCode('');
                setProductId('');
              }}>
                <option value="PRODUCT">Product bundle</option>
                <option value="BOOK">Single book</option>
              </select>
            </label>
            <CodeDropdown
              key={itemType}
              label={itemType === 'PRODUCT' ? 'Product code' : 'Book code'}
              value={selectValue}
              placeholder={itemType === 'PRODUCT' && matchingProducts.length > 1 ? 'Choose the exact product' : 'Select a code'}
              options={codeOptions}
              {...fieldErrorProps('code')}
              onSelect={(value) => {
                if (value === 'original') return;
                const product = itemType === 'PRODUCT' ? activeProducts.find((entry) => entry.id === value) : undefined;
                setCode(itemType === 'PRODUCT' ? product?.productCode ?? '' : value);
                setProductId(product?.id ?? '');
              }}
            />
            <label className="text-sm font-medium">
              Or scan or type {itemType === 'PRODUCT' ? 'product code' : 'book code'}
              <input className={inputClass} required {...fieldErrorProps('code')} maxLength={128} value={code} autoComplete="off"
                onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
                onChange={(event) => { setCode(event.target.value); setProductId(''); }} />
            </label>
            <div className="sm:col-span-2 empty:hidden">{fieldError('code')}</div>
            <label className="text-sm font-medium">
              {itemType === 'PRODUCT' ? 'Number of bundles' : 'Number of copies'}
              <input className={inputClass} type="number" required min={1} max={1000} {...fieldErrorProps('quantity')} value={quantity} onChange={(event) => setQuantity(event.target.value)} />
              {fieldError('quantity')}
            </label>
            {!catalog && !catalogError && <p className="text-sm text-slate-500">Loading codes…</p>}
            {catalogError && <p role="alert" className="text-sm text-rose-700 sm:col-span-2">{catalogError}{' '}
              <button type="button" className="underline" onClick={() => setCatalogReload((value) => value + 1)}>Retry</button>
            </p>}
            {bookCodes.length > 0 && (
              <ul className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm sm:col-span-2" aria-label="Books in this dispatch">
                {bookCodes.map((bookCode) => (
                  <li key={bookCode}>{bookCode} {stockByCode.get(bookCode)?.bookName}{stockByCode.has(bookCode) && ` · ${stockByCode.get(bookCode)?.availableQuantity} in stock`}</li>
                ))}
              </ul>
            )}
          </>}
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button className={primaryButton} type="submit" disabled={saving}>
              {editing ? saving ? 'Updating…' : 'Update dispatch' : saving ? 'Dispatching…' : 'Dispatch books'}
            </button>
            {editing && <button className={secondaryButton} type="button" onClick={closeEdit}>Cancel</button>}
          </div>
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
          <form onSubmit={searchByMobile}>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-sm font-medium">
                Student mobile number
                <input type="tel" autoComplete="off" className={inputClass} maxLength={30}
                  value={mobileSearchInput} aria-invalid={Boolean(mobileSearchError) || undefined}
                  aria-describedby={mobileSearchError ? 'center-mobile-search-error' : undefined}
                  onChange={(event) => { setMobileSearchInput(event.target.value); setMobileSearchError(''); }} />
              </label>
              <button type="submit" className={secondaryButton}>Search</button>
              {(mobileSearchInput || historyMobile) && (
                <button type="button" className={secondaryButton} onClick={() => {
                  setMobileSearchInput('');
                  setMobileSearchError('');
                  setHistoryMobile('');
                  setHistoryPage(1);
                }}>Clear</button>
              )}
            </div>
            {mobileSearchError && <p id="center-mobile-search-error" role="alert" className="mt-1 text-sm text-rose-700">{mobileSearchError}</p>}
          </form>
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
        {actionError && <p role="alert" className="mt-3 text-sm text-rose-700">{actionError}</p>}
        {historyLoading ? <p className="mt-4 text-sm text-slate-500">Loading history…</p> : history && (
          history.rows.length === 0 ? <p className="mt-4 text-sm text-slate-500">{historyMobile ? 'No matching student dispatches for ' + historyMobile + '.' : 'No matching dispatches.'}</p> : (
            <>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-slate-700"><tr>
                    {['Date', 'Recipient', 'Dispatched item', 'Books removed', 'Receipt Number', 'Remark', 'Actions'].map((heading) =>
                      <th key={heading} scope="col" className="px-3 py-2">{heading}</th>
                    )}
                  </tr></thead>
                  <tbody className="divide-y divide-slate-200">
                    {history.rows.map((row) => <tr key={row._id} className="align-top">
                      <td className="whitespace-nowrap px-3 py-2">{dispatchDate(row.createdAt)}</td>
                      <td className="px-3 py-2">{row.name}<div className="text-slate-500">{recipients[row.recipientType]}</div></td>
                      <td className="px-3 py-2">{row.code}<div className="text-slate-500">{row.itemType === 'PRODUCT' ? 'Product bundle' : 'Single book'}</div></td>
                      <td className="px-3 py-2">
                        <ul>{row.books.filter((book) => !historyBook.trim() || book.bookCode === historyBook.trim().toUpperCase()).map((book) =>
                          <li key={book.bookCode}>{book.bookCode} · {book.quantity} removed · {book.remainingStock} left</li>
                        )}</ul>
                      </td>
                      <td className="break-all px-3 py-2">{row.receiptNumber || '—'}</td>
                      <td className="break-words px-3 py-2">{row.remark}</td>
                      <td className="px-3 py-2">
                        <div className="flex gap-2">
                          {dispatchActions.map(action => (
                            <button
                              key={action}
                              type="button"
                              className={secondaryButton}
                              disabled={saving || Boolean(loadingAction)}
                              aria-label={`${action} dispatch for ${row.name}`}
                              onClick={() => void runDispatchAction(row._id, action)}
                            >
                              {loadingAction?.id === row._id && loadingAction.action === action ? 'Loading…' : action}
                            </button>
                          ))}
                        </div>
                      </td>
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
      {viewing && (
        <Modal isOpen onClose={() => setViewing(undefined)} title="Center dispatch details" maxWidth="lg">
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            {[
              ['Date', dispatchDate(viewing.createdAt)],
              ['Recipient type', recipients[viewing.recipientType]],
              ['Name', viewing.name],
              ['Email', viewing.email],
              ['Mobile number', viewing.mobile],
              ['Receipt Number', viewing.receiptNumber],
              [viewing.itemType === 'PRODUCT' ? 'Product bundle' : 'Single book', viewing.code],
              ['Quantity', viewing.quantity],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="font-medium text-slate-700">{label}</dt>
                <dd className="break-words">{value || '—'}</dd>
              </div>
            ))}
            <div className="sm:col-span-2">
              <dt className="font-medium text-slate-700">Books removed</dt>
              <dd>
                <ul className="space-y-1">
                  {viewing.books.map(book => (
                    <li key={book.bookCode}>{book.bookCode} · {book.bookName} · {book.quantity} removed · {book.remainingStock} left</li>
                  ))}
                </ul>
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="font-medium text-slate-700">Remark</dt>
              <dd className="whitespace-pre-wrap break-words">{viewing.remark}</dd>
            </div>
          </dl>
        </Modal>
      )}
    </div>
  );
}
