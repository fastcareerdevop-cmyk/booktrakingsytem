import { useState, type FormEvent } from 'react';
import { Mail, MessageSquare, Search } from 'lucide-react';
import api from '../../services/api';
import type { Order, OrderItem } from '../../types';

type InquiryOrder = Pick<Order, 'id' | 'orderCode' | 'productCode' | 'studentName' | 'mobileNumber' | 'email' |
  'emailSentAt' | 'whatsappSentAt' | 'trackingId' | 'weight' | 'status' | 'createdAt'> & {
  address?: string;
  city?: string;
  dispatchDate?: string;
  courierName?: string;
  courierTrackingUrl?: string;
  items: Pick<OrderItem, 'id' | 'productCode' | 'productName' | 'bookCode' | 'bookName' | 'requiredQuantity' | 'dispatchedQuantity'>[];
};

type Criteria = { mobile?: string; name?: string; email?: string; trackingId?: string; fromDate?: string; toDate?: string };
type Results = { orders: InquiryOrder[]; total: number; page: number; limit: number };

const orderStatuses = {
  PENDING: { label: 'Pending', color: 'bg-yellow-100 text-yellow-900' },
  PARTIALLY_DISPATCHED: { label: 'Partially dispatched', color: 'bg-blue-100 text-blue-800' },
  COMPLETED: { label: 'Completed', color: 'bg-emerald-100 text-emerald-800' },
};
const resendActions = {
  email: { label: 'Resend Email', endpoint: 'resend-dispatch-email', provider: 'Resend', Icon: Mail },
  whatsapp: { label: 'Resend WhatsApp', endpoint: 'retry-whatsapp', provider: 'Teleobi', Icon: MessageSquare },
} as const;
type ResendChannel = keyof typeof resendActions;
type Delivery = { sent: boolean; reason?: string };
const fields = [
  { key: 'mobile', label: 'Mobile number', type: 'tel', maxLength: 30, autoComplete: 'tel' },
  { key: 'name', label: 'Student name', type: 'text', maxLength: 160, autoComplete: 'name' },
  { key: 'email', label: 'Email address', type: 'email', maxLength: 254, autoComplete: 'email' },
  { key: 'trackingId', label: 'Tracking ID', type: 'text', maxLength: 128, autoComplete: 'off' },
] as const;
const initialValues = { mobile: '', name: '', email: '', trackingId: '', fromDate: '', toDate: '' };
const inputClass = 'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500';
const secondaryButton = 'rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-50';

function dateTime(value?: string | null) {
  return value ? new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—';
}

function OrderResult({ order }: { order: InquiryOrder }) {
  const [sending, setSending] = useState<ResendChannel>();
  const [feedback, setFeedback] = useState<{ success: boolean; message: string }>();
  const [emailSentAt, setEmailSentAt] = useState(order.emailSentAt);
  const [whatsappSentAt, setWhatsappSentAt] = useState(order.whatsappSentAt);
  const status = orderStatuses[order.status];

  async function resend(channel: ResendChannel) {
    if (sending) return;
    const action = resendActions[channel];
    setSending(channel);
    setFeedback(undefined);
    try {
      const { data } = await api.post<{ data: {
        emailDelivery?: Delivery; whatsappDelivery?: Delivery; emailSentAt?: string | null; whatsappSentAt?: string | null;
      } }>(`/orders/${encodeURIComponent(order.id)}/${action.endpoint}`);
      const result = data.data;
      const delivery = channel === 'email' ? result.emailDelivery : result.whatsappDelivery;
      if (channel === 'email') setEmailSentAt(result.emailSentAt);
      else setWhatsappSentAt(result.whatsappSentAt);
      setFeedback(delivery?.sent
        ? { success: true, message: `${action.provider} accepted the notification.` }
        : { success: false, message: delivery?.reason || 'Notification could not be sent.' });
    } catch (error) {
      const response = (error as { response?: { data?: { message?: string } } }).response;
      setFeedback({ success: false, message: response?.data?.message || 'Notification could not be sent.' });
    } finally {
      setSending(undefined);
    }
  }

  const trackingUrl = order.courierTrackingUrl;
  const details = [
    ['Order code', order.orderCode],
    ['Tracking ID', order.trackingId],
    ['Mobile number', order.mobileNumber],
    ['Email address', order.email],
    ['Courier', order.courierName],
    ['Dispatch date', order.dispatchDate
      ? order.dispatchDate.split('-').reverse().join('-')
      : order.createdAt ? `${new Date(order.createdAt).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' })} (order date)` : '—'],
    ['Weight', order.weight],
    ['City', order.city],
    ['Product code', order.productCode],
    ['Email sent', dateTime(emailSentAt)],
    ['WhatsApp sent', dateTime(whatsappSentAt)],
  ];

  return (
    <article className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
        <h2 className="break-words text-lg font-semibold text-slate-900">{order.studentName}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${status.color}`}>{status.label}</span>
          {(['whatsapp', 'email'] as const).map((channel) => {
            const { Icon, label } = resendActions[channel];
            const recipient = channel === 'email' ? order.email : order.mobileNumber;
            return (
              <button key={channel} type="button" onClick={() => void resend(channel)}
                disabled={!recipient || Boolean(sending)}
                title={recipient ? label : channel === 'email' ? 'No email address saved' : 'No mobile number saved'}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50 ${
                  channel === 'whatsapp' ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-sky-700 hover:bg-sky-800'
                }`}>
                <Icon size={13} aria-hidden="true" />
                {sending === channel ? 'Sending…' : label}
              </button>
            );
          })}
        </div>
      </header>
      {feedback && <p role={feedback.success ? 'status' : 'alert'}
        className={`px-4 pt-2 text-xs ${feedback.success ? 'text-emerald-700' : 'text-red-700'}`}>{feedback.message}</p>}
      <dl className="grid gap-x-4 gap-y-2 px-4 py-3 text-sm sm:grid-cols-2 lg:grid-cols-5">
        {details.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="font-medium text-slate-500">{label}</dt>
            <dd className="mt-0.5 break-words text-slate-900">{value || '—'}</dd>
          </div>
        ))}
        <div className="min-w-0">
          <dt className="font-medium text-slate-500">Tracking link</dt>
          <dd className="mt-0.5 break-all">
            {trackingUrl && /^https?:\/\/[^\s]+$/i.test(trackingUrl)
              ? <a href={trackingUrl} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline">{trackingUrl}</a>
              : trackingUrl || '—'}
          </dd>
        </div>
        <div className="min-w-0 sm:col-span-2">
          <dt className="font-medium text-slate-500">Address</dt>
          <dd className="mt-0.5 whitespace-pre-wrap break-words text-slate-900">{order.address || '—'}</dd>
        </div>
      </dl>
      <div className="border-t border-slate-200 px-4 py-3">
        <h3 className="mb-2 text-sm font-semibold text-slate-900">Books and products</h3>
        {order.items.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-700">
              <thead className="bg-slate-50">
                <tr>
                  {['Product', 'Book', 'Required', 'Dispatched', 'Pending'].map((label) => (
                    <th key={label} scope="col" className="px-3 py-2 font-medium">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {order.items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-3 py-2">{item.productName || '—'}{item.productCode && <div className="text-xs text-slate-500">{item.productCode}</div>}</td>
                    <td className="px-3 py-2">{item.bookName}<div className="text-xs text-slate-500">{item.bookCode}</div></td>
                    <td className="px-3 py-2 tabular-nums">{item.requiredQuantity}</td>
                    <td className="px-3 py-2 tabular-nums">{item.dispatchedQuantity}</td>
                    <td className="px-3 py-2 tabular-nums">{Math.max(0, item.requiredQuantity - item.dispatchedQuantity)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="text-sm text-slate-500">No book items recorded.</p>}
      </div>
    </article>
  );
}

export function DispatchInquiryPage() {
  const [values, setValues] = useState(initialValues);
  const [criteria, setCriteria] = useState<Criteria>({});
  const [results, setResults] = useState<Results>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function search(filters: Criteria, page: number) {
    setLoading(true);
    setError('');
    try {
      const response = await api.post<{ data: Results }>('/orders/dispatch-inquiry', { ...filters, page });
      setResults(response.data.data);
      setCriteria(filters);
    } catch (err) {
      const response = (err as { response?: { data?: { message?: string; details?: { message?: string }[] } } }).response;
      setError(response?.data?.details?.[0]?.message || response?.data?.message || 'Could not search dispatch orders.');
    } finally {
      setLoading(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    const filters = {
      mobile: values.mobile.trim() || undefined,
      name: values.name.trim() || undefined,
      email: values.email.trim() || undefined,
      trackingId: values.trackingId.trim() || undefined,
      fromDate: values.fromDate || undefined,
      toDate: values.toDate || undefined,
    };
    if (!Object.values(filters).some(Boolean)) {
      setError('Enter a student name, mobile number, email address, tracking ID, or date.');
      return;
    }
    if (filters.fromDate && filters.toDate && filters.fromDate > filters.toDate) {
      setError('From date must be on or before To date.');
      return;
    }
    setResults(undefined);
    void search(filters, 1);
  }

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-slate-900">Dispatch Inquiry</h1>
      <form onSubmit={submit} className="rounded-xl border border-slate-200 bg-white p-5">
        <fieldset disabled={loading} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {fields.map(({ key, label, ...props }) => (
              <label key={key} className="text-sm font-medium text-slate-700">
                {label}
                <input {...props} minLength={key === 'name' ? 2 : undefined} className={inputClass} value={values[key]}
                  onChange={(event) => setValues((previous) => ({ ...previous, [key]: event.target.value }))} />
              </label>
            ))}
          </div>
          <div>
            <div className="grid gap-4 sm:grid-cols-3">
              {(['fromDate', 'toDate'] as const).map((key) => (
                <label key={key} className="text-sm font-medium text-slate-700">
                  {key === 'fromDate' ? 'From date' : 'To date'}
                  <input type="date" className={inputClass} value={values[key]}
                    aria-describedby="dispatch-inquiry-date-help"
                    onChange={(event) => setValues((previous) => ({ ...previous, [key]: event.target.value }))} />
                </label>
              ))}
            </div>
            <p id="dispatch-inquiry-date-help" className="mt-2 text-xs text-slate-600">
              Uses dispatch date, or order creation date (IST) when dispatch date is blank.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              <Search size={16} aria-hidden="true" /> Search
            </button>
            <button type="button" className={secondaryButton} onClick={() => {
              setValues(initialValues);
              setCriteria({});
              setResults(undefined);
              setError('');
            }}>Clear</button>
          </div>
        </fieldset>
      </form>

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {loading && <p role="status" className="text-sm text-slate-600">Searching dispatch orders…</p>}
      {!loading && results && (
        results.total === 0
          ? <p role="status" className="text-sm text-slate-600">No orders match your search.</p>
          : <section aria-label="Search results" className="space-y-4">
              <p role="status" className="text-sm text-slate-600">{results.total} matching {results.total === 1 ? 'order' : 'orders'}</p>
              {results.orders.map((order) => <OrderResult key={order.id} order={order} />)}
              {results.total > results.limit && (
                <nav aria-label="Search result pages" className="flex items-center justify-end gap-3 text-sm text-slate-600">
                  <button type="button" className={secondaryButton} disabled={results.page <= 1}
                    onClick={() => void search(criteria, results.page - 1)}>Previous</button>
                  <span>Page {results.page} of {Math.ceil(results.total / results.limit)}</span>
                  <button type="button" className={secondaryButton} disabled={results.page * results.limit >= results.total}
                    onClick={() => void search(criteria, results.page + 1)}>Next</button>
                </nav>
              )}
            </section>
      )}
    </div>
  );
}
