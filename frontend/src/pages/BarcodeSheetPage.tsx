import { reviewSelection } from './orderSelection';
import { OrderBin } from './OrderBin';
import React, { useRef, useState, useEffect } from 'react';
import * as XLSX from 'xlsx';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Download,
  Printer,
  FileSpreadsheet,
  Search,
  RefreshCw,
  Package,
  BookOpen,
  Tag,
  ScanLine,
  Zap,
  CheckCircle2,
  Clock,
  AlertTriangle,
  User,
  Mail,
  Phone,
  LayoutList,
  Layers,
  ArrowRight,
  Trash2,
  Edit2,
  MessageSquare,
  KeyRound,
  Plus,
  Lock,
  Truck,
} from 'lucide-react';
import { BarcodeDisplay } from '../components/common/BarcodeDisplay';
import { preparePrintBarcode } from '../utils/printBarcode';
import { DispatchBoxModal } from '../components/dispatch/DispatchBoxModal';
import { Modal } from '../components/common/Modal';
import { SecurityPinModal } from '../components/common/SecurityPinModal';
import { Button } from '../components/common/Button';
import { Order } from '../types';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import { DispatchReportModal } from '../components/dispatch/DispatchReportModal';
import { useAuth } from '../context/AuthContext';

interface OrderItem {
  id: string;
  productCode?: string;
  productName?: string;
  bookCode: string;
  bookName: string;
  requiredQuantity: number;
  dispatchedQuantity: number;
  pendingQuantity: number;
  status: string;
}

interface ProductSummary {
  productCode: string;
  productName: string;
}

interface BarcodeOrder {
  id: string;
  orderCode?: string;
  productCode: string;
  products?: ProductSummary[];
  studentName: string;
  mobileNumber: string;
  email: string | null;
  trackingId: string;
  weight?: string;
  courierName?: string;
  courierTrackingUrl?: string;
  totalRequired: number;
  totalDispatched: number;
  status: string;
  items: OrderItem[];
  createdAt?: string;
}

export const BarcodeSheetPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const batchId = searchParams.get('batchId');
  return <StudentBarcodeSheet key={batchId} batchId={batchId} />;
};

// The Recycle Bin endpoint accepts up to 500 IDs per request.
const BULK_DELETE_LIMIT = 500;

const StudentBarcodeSheet: React.FC<{ batchId: string | null }> = ({ batchId }) => {
  const { success, error, warning } = useToast();
  const { isAdmin, user } = useAuth();
  const canResendEmail = isAdmin || user?.permissions?.includes('barcode_sheet_2');
  const [isDispatchReportOpen, setIsDispatchReportOpen] = useState(false);
  const [orders, setOrders] = useState<(BarcodeOrder & { serialNumber: number })[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'COMPLETED'>('ALL');
  const [startDateFilter, setStartDateFilter] = useState('');
  const [endDateFilter, setEndDateFilter] = useState('');
  const [startTimeFilter, setStartTimeFilter] = useState('');
  const [endTimeFilter, setEndTimeFilter] = useState('');
  const [startSerialFilter, setStartSerialFilter] = useState('');
  const [endSerialFilter, setEndSerialFilter] = useState('');
  const [productCodeFilter, setProductCodeFilter] = useState('');
  const [courierFilter, setCourierFilter] = useState<string>('ALL');
  const [viewMode, setViewMode] = useState<'TABLE' | 'CARDS'>('CARDS');
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set());
  const reviewDialog = useRef<HTMLDialogElement>(null);
  const [review, setReview] = useState<BarcodeOrder[]>([]);
  const [confirmation, setConfirmation] = useState('');
  const [isDeletingOrders, setIsDeletingOrders] = useState(false);

  // Fast Barcode Scanner state
  const [fastScanInput, setFastScanInput] = useState('');
  const [highlightedOrderId, setHighlightedOrderId] = useState<string | null>(null);
  const fastScanRef = useRef<HTMLInputElement>(null);

  // Dispatch Box Modal state
  const [activeDispatchOrder, setActiveDispatchOrder] = useState<Order | null>(null);
  const [isDispatchModalOpen, setIsDispatchModalOpen] = useState(false);

  // Edit Order with PIN Modal states
  const [editingBarcodeOrder, setEditingBarcodeOrder] = useState<BarcodeOrder | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isPinModalOpen, setIsPinModalOpen] = useState(false);
  const [editFormData, setEditFormData] = useState<{
    studentName: string;
    mobileNumber: string;
    email: string;
    trackingId: string;
    courierName: string;
    weight: string;
    productCode: string;
    items: {
      _id?: string;
      bookCode: string;
      bookName: string;
      requiredQuantity: number;
      dispatchedQuantity: number;
    }[];
  }>({
    studentName: '',
    mobileNumber: '',
    email: '',
    trackingId: '',
    courierName: '',
    weight: '',
    productCode: '',
    items: [],
  });

  const [sendingEmailId, setSendingEmailId] = useState<string | null>(null);
  const emailInFlight = useRef(false);

  // WhatsApp Modal states
  const [whatsAppModalOrder, setWhatsAppModalOrder] = useState<BarcodeOrder | null>(null);
  const [sendingWhatsAppId, setSendingWhatsAppId] = useState<string | null>(null);

  // ─── Manual Dispatch (PIN Protected) ──────────────────────────────────────
  const ADMIN_PIN = '1245';
  const [isManualDispatchPinOpen, setIsManualDispatchPinOpen] = useState(false);
  const [isManualDispatching, setIsManualDispatching] = useState(false);

  const handleManualDispatchClick = () => {
    if (selectedOrderIds.size === 0) {
      warning('Please select at least one order to dispatch manually.');
      return;
    }
    setIsManualDispatchPinOpen(true);
  };

  const handleManualDispatchConfirmed = async (pin: string) => {
    setIsManualDispatchPinOpen(false);
    setIsManualDispatching(true);
    const ids = Array.from(selectedOrderIds);
    let dispatched = 0;
    let failed = 0;

    for (const orderId of ids) {
      try {
        await api.post('/dispatch/verify', {
          orderId,
          action: 'QUICK_DISPATCH_ALL',
          pin,
          isManual: true,
        });
        dispatched++;
      } catch (err: any) {
        failed++;
        console.error(`Failed to dispatch order ${orderId}:`, err);
      }
    }

    setIsManualDispatching(false);
    if (dispatched > 0) success(`✅ ${dispatched} order(s) manually dispatched!`);
    if (failed > 0) error(`❌ ${failed} order(s) failed to dispatch.`);
    setSelectedOrderIds(new Set());
    await fetchOrders(search);
  };

  const printTableRef = useRef<HTMLDivElement>(null);
  const printCardsRef = useRef<HTMLDivElement>(null);

  const fetchOrders = async (searchTerm = '') => {
    setLoading(true);
    try {
      const params: Record<string, string> = {};
      if (batchId) params.batchId = batchId;
      if (searchTerm) params.search = searchTerm;
      const res = await api.get('/orders/barcode-sheet', { params });
      setSelectedOrderIds(new Set());
      setOrders((res.data.data || []).map((order: BarcodeOrder, index: number) => ({
        ...order,
        serialNumber: index + 1,
      })));
    } catch (err) {
      console.error('Failed to fetch barcode sheet', err);
      error('Barcode sheet data load karne me samasya aayi');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders();
    // Auto-focus fast scanner
    fastScanRef.current?.focus();
  }, []);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchInput !== search) {
      setStartSerialFilter('');
      setEndSerialFilter('');
    }
    setSearch(searchInput);
    setSelectedOrderIds(new Set());
    fetchOrders(searchInput);
  };

  const toggleOrderSelection = (orderId: string) => {
    setSelectedOrderIds((current) => {
      const updated = new Set(current);
      if (updated.has(orderId)) updated.delete(orderId);
      else updated.add(orderId);
      return updated;
    });
  };

  const toggleAllVisibleOrders = () => {
    const visibleIds = filteredOrders.map((order) => order.id);
    setSelectedOrderIds(allVisibleOrdersSelected ? new Set() : new Set(visibleIds));
  };

  const reviewMove = (singleId?: string) => {
    if (!isAdmin || loading || isDeletingOrders || isManualDispatching) return;
    const rows = reviewSelection(filteredOrders, selectedOrderIds, singleId);
    if (!rows.length) {
      setSelectedOrderIds(new Set());
      error('Selection changed. Select the orders again.');
      return;
    }
    setReview(rows);
    setConfirmation('');
    reviewDialog.current?.showModal();
  };

  const moveReviewedOrders = async () => {
    if (!isAdmin || loading || isDeletingOrders || isManualDispatching || !review.length) return;
    if (review.length > 1 && confirmation !== String(review.length)) return;
    reviewDialog.current?.close();
    const orderIds = review.map(order => order.id);
    const current = reviewSelection(filteredOrders, new Set(orderIds));
    if (current.length !== review.length || current.some((row, i) => row !== review[i])) {
      error('Orders changed. Review your selection again.');
      return;
    }
    setIsDeletingOrders(true);
    let processed = 0;
    let deleted = 0;
    try {
      for (let start = 0; start < orderIds.length; start += BULK_DELETE_LIMIT) {
        const batch = orderIds.slice(start, start + BULK_DELETE_LIMIT);
        const res = await api.post('/orders/recycle-bin/move', { orderIds: batch, confirmedCount: batch.length });
        if (res.data.data.ordersRemoved !== batch.length) {
          throw new Error('Selection changed during update');
        }
        processed += batch.length;
        deleted += res.data.data.ordersRemoved;
        setSelectedOrderIds((current) => {
          const remaining = new Set(current);
          batch.forEach((id) => remaining.delete(id));
          return remaining;
        });
      }
      success(`${deleted} order(s) moved to Recycle Bin.`);
    } catch (err: any) {
      const message = err.response?.data?.message || 'Selected orders delete nahi ho paye';
      error(processed ? `${deleted} order(s) moved to Recycle Bin before an error. ${message}` : message);
    } finally {
      await fetchOrders(search);
      setIsDeletingOrders(false);
    }
  };


  // Fast Barcode Scan Trigger (Gun scanner or manual typing)
  const handleFastBarcodeScan = (e: React.FormEvent) => {
    e.preventDefault();
    const query = fastScanInput.trim().toUpperCase();
    if (!query) return;

    // Search by trackingId, orderCode, student name or book code
    const matched = orders.find(
      (o) =>
        (o.trackingId && o.trackingId.toUpperCase() === query) ||
        (o.orderCode && o.orderCode.toUpperCase() === query) ||
        (o.mobileNumber && o.mobileNumber.includes(query)) ||
        o.items.some((i) => i.bookCode.toUpperCase() === query)
    );

    if (matched) {
      setHighlightedOrderId(matched.id);
      success(`Order matched: ${matched.studentName} (${matched.trackingId})`);
      openDispatchForOrder(matched);
      setFastScanInput('');
    } else {
      error(`Koi order nahi mila for barcode "${query}"`);
    }
  };

  // Open DispatchBoxModal for a specific student order
  const openDispatchForOrder = async (barcodeOrder: BarcodeOrder) => {
    try {
      const res = await api.get(`/orders/${barcodeOrder.id}`);
      if (res.data.success && res.data.data) {
        setActiveDispatchOrder(res.data.data);
        setIsDispatchModalOpen(true);
      }
    } catch (err: any) {
      error('Order details load nahi ho paye');
    }
  };

  // ─── Edit Order Handlers (PIN Protected) ──────────────────────────────────
  const handleOpenEditModal = (order: BarcodeOrder) => {
    setEditingBarcodeOrder(order);
    setEditFormData({
      studentName: order.studentName || '',
      mobileNumber: order.mobileNumber || '',
      email: order.email || '',
      trackingId: order.trackingId || '',
      courierName: order.courierName || '',
      weight: order.weight || '',
      productCode: order.productCode || '',
      items: (order.items || []).map((it) => ({
        _id: it.id,
        bookCode: it.bookCode || '',
        bookName: it.bookName || '',
        requiredQuantity: it.requiredQuantity || 1,
        dispatchedQuantity: it.dispatchedQuantity || 0,
      })),
    });
    setIsEditModalOpen(true);
  };

  const handleEditItemChange = (index: number, field: string, value: any) => {
    setEditFormData((prev) => {
      const newItems = [...prev.items];
      newItems[index] = { ...newItems[index], [field]: value };
      return { ...prev, items: newItems };
    });
  };

  const handleAddEditItem = () => {
    setEditFormData((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        { bookCode: '', bookName: '', requiredQuantity: 1, dispatchedQuantity: 0 },
      ],
    }));
  };

  const handleRemoveEditItem = (index: number) => {
    if (editFormData.items.length <= 1) {
      alert('An order must contain at least one book item.');
      return;
    }
    setEditFormData((prev) => ({
      ...prev,
      items: prev.items.filter((_, idx) => idx !== index),
    }));
  };

  const handleRequestSaveEdit = () => {
    if (!editFormData.studentName.trim()) {
      alert('Student Name is required.');
      return;
    }
    if (editFormData.items.length === 0) {
      alert('Order must have at least one book item.');
      return;
    }
    if (editFormData.items.some((it) => !it.bookCode.trim() || !it.bookName.trim())) {
      alert('All books must have a Book Code and Book Title.');
      return;
    }

    setIsPinModalOpen(true);
  };

  const handleAuthorizeAndSaveEdit = async (pin: string) => {
    if (!editingBarcodeOrder) return;
    setIsSavingEdit(true);
    try {
      const res = await api.put(`/orders/${editingBarcodeOrder.id}`, {
        pin,
        studentName: editFormData.studentName,
        mobileNumber: editFormData.mobileNumber,
        email: editFormData.email,
        trackingId: editFormData.trackingId,
        courierName: editFormData.courierName,
        weight: editFormData.weight,
        productCode: editFormData.productCode,
        items: editFormData.items,
      });

      if (res.data.success) {
        setIsEditModalOpen(false);
        setEditingBarcodeOrder(null);
        success(`Order for ${editFormData.studentName} successfully updated with PIN!`);
        await fetchOrders(search);
      }
    } catch (err: any) {
      error(err.response?.data?.message || 'Order update failed. Check PIN and try again.');
      throw err;
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleResendDispatchEmail = async (order: BarcodeOrder) => {
    if (emailInFlight.current || !order.email) return;
    emailInFlight.current = true;
    setSendingEmailId(order.id);
    try {
      const { data } = await api.post<{ data: { emailDelivery: { sent: boolean; reason?: string } } }>(
        `/orders/${order.id}/resend-dispatch-email`,
      );
      if (data.data.emailDelivery.sent) {
        success(`Resend accepted the dispatch email for ${order.studentName}.`);
      } else {
        warning(data.data.emailDelivery.reason || 'Dispatch email was not sent.');
      }
    } catch (err: any) {
      error(err.response?.data?.message || 'Could not resend the dispatch email.');
    } finally {
      emailInFlight.current = false;
      setSendingEmailId(null);
    }
  };

  // ─── WhatsApp Dispatch Messaging Handlers ────────────────────────────────
  const handleSendAutomatedWhatsApp = async (order: BarcodeOrder) => {
    if (!order.mobileNumber) {
      warning('Student ka mobile number uplabdh nahi hai.');
      return;
    }
    setSendingWhatsAppId(order.id);
    try {
      const res = await api.post(`/orders/${order.id}/retry-whatsapp`);
      if (res.data.success) {
        const { whatsappDelivery } = res.data.data || {};
        if (whatsappDelivery?.sent) {
          success(`WhatsApp notification sent to ${order.studentName} (${order.mobileNumber}) via Teleobi!`);
          setWhatsAppModalOrder(null);
        } else {
          warning(`Teleobi webhook: ${whatsappDelivery?.reason || 'Not delivered'}. WhatsApp Web option use karein.`);
        }
      }
    } catch (err: any) {
      error(err.response?.data?.message || 'WhatsApp notification send nahi ho paya.');
    } finally {
      setSendingWhatsAppId(null);
    }
  };

  const handleOpenDirectWhatsApp = (order: BarcodeOrder) => {
    if (!order.mobileNumber) {
      warning('Student ka mobile number uplabdh nahi hai.');
      return;
    }
    const cleanMobile = order.mobileNumber.replace(/\D/g, '');
    const phoneWithCountry = cleanMobile.length === 10 ? `91${cleanMobile}` : cleanMobile;
    const books = order.items.map((i) => i.bookCode).filter(Boolean).join(', ');
    const trackingLink = order.courierTrackingUrl || 'https://www.dtdc.in/';
    const text = encodeURIComponent(
      `नमस्ते ${order.studentName},\n\nआपका FAST स्टडी मटेरियल ऑर्डर डिस्पैच हो गया है!\n\n📦 Order Code: ${order.orderCode || '-'}\n🚚 Courier: ${order.courierName || 'Courier'}\n🔢 Tracking ID: ${order.trackingId || '-'}\n🔗 Tracking Link: ${trackingLink}\n📚 Books: ${books}\n\nधन्यवाद!\nFAST Careers`
    );
    window.open(`https://wa.me/${phoneWithCountry}?text=${text}`, '_blank');
    setWhatsAppModalOrder(null);
  };

  // Export Orders to Real Excel File (.xlsx)
  const handleExportExcel = () => {
    if (filteredOrders.length === 0) {
      warning('Download karne ke liye koi orders nahi hain.');
      return;
    }

    try {
      const exportData = filteredOrders.map((order) => {
        const courseName = order.products?.map((p) => p.productName).join(' / ') || 'Course';
        const productCode = order.products?.map((p) => p.productCode).join(', ') || order.productCode;
        const booksList = order.items.map((i) => i.bookCode).join(', ');
        const pendingCount = Math.max(0, order.totalRequired - order.totalDispatched);

        return {
          'S.No': order.serialNumber,
          'Student Code (Barcode)': order.orderCode || '-',
          'Tracking ID': order.trackingId || '-',
          'Courier': getResolvedCourier(order),
          'Weight': order.weight || '-',
          'Student Name': order.studentName || '-',
          'Mobile Number': order.mobileNumber || '-',
          'Email': order.email || '-',
          'Course Name': courseName,
          'Product Code (P_Code)': productCode,
          'Books to Dispatch (p_Books)': booksList,
          'Total Books Required': order.totalRequired,
          'Dispatched Books': order.totalDispatched,
          'Pending Books': pendingCount,
          'Status':
            order.status === 'COMPLETED'
              ? 'COMPLETED (Dispatched)'
              : pendingCount === order.totalRequired
              ? 'PENDING'
              : 'PARTIALLY DISPATCHED',
          'Order Date': order.createdAt ? new Date(order.createdAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }) : '-',
        };
      });

      const worksheet = XLSX.utils.json_to_sheet(exportData);

      // Auto-fit column widths
      worksheet['!cols'] = [
        { wch: 6 },  // S.No
        { wch: 24 }, // Student Code (Barcode)
        { wch: 24 }, // Tracking ID
        { wch: 18 }, // Courier
        { wch: 12 }, // Weight
        { wch: 22 }, // Student Name
        { wch: 15 }, // Mobile
        { wch: 26 }, // Email
        { wch: 28 }, // Course
        { wch: 16 }, // Product Code
        { wch: 32 }, // Books
        { wch: 14 }, // Total Books
        { wch: 14 }, // Dispatched
        { wch: 14 }, // Pending
        { wch: 18 }, // Status
        { wch: 14 }, // Date
      ];

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Student Dispatch Barcodes');

      const dateStr = new Date().toISOString().split('T')[0];
      XLSX.writeFile(workbook, `Student_Dispatch_Barcode_Sheet_${dateStr}.xlsx`);
      success(`${filteredOrders.length} छात्रों का Excel फाइल सफलतापूर्वक डाउनलोड हो गया है!`);
    } catch (err: any) {
      console.error('Excel Export Error:', err);
      error('Excel download me samasya aayi: ' + (err?.message || 'Unknown error'));
    }
  };

  const handlePrintCards = () => {
    const printContent = printCardsRef.current;
    if (!printContent) {
      warning('Print karne ke liye student cards available nahi hain.');
      return;
    }

    const escapeHtml = (value: string) =>
      value.replace(/[&<>"']/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character] || character);
    const cardElements = Array.from(printContent.children);
    const printedAt = new Date().toLocaleString('en-IN');
    const columnsPerPage = 4;
    const cardsPerColumn = 10;
    const cardsPerPage = columnsPerPage * cardsPerColumn;
    const cardsHtml = filteredOrders.map((order, index) => {
      const barcode = cardElements[index]?.querySelector('svg')?.cloneNode(true) as SVGSVGElement | undefined;
      if (barcode) {
        barcode.querySelector('text')?.remove();
        preparePrintBarcode(barcode);
      }
      const barcodeSvg = barcode?.outerHTML || '';
      const productNames = (order.products || [])
        .map((product) => product.productName)
        .filter((name) => name && name !== 'Product' && name !== 'Default Product');
      const courseName = productNames.join(' / ') ||
        (order.productCode ? 'Course' : 'Books');
      const productCode = (order.products || [])
        .map((product) => product.productCode)
        .filter(Boolean)
        .join(', ') || order.productCode || '-';
      const bookCodes = order.items.map((item) => item.bookCode).filter(Boolean).map(escapeHtml).join(',<wbr>') || '-';

      return `
        <article class="student-card">
          <div class="top-row">
            <div class="barcode-col">
              <div class="barcode">${barcodeSvg}</div>
              <p class="student-code">${escapeHtml(order.orderCode || '-')}</p>
            </div>
            <div class="fit-box">
              <div class="student fit-content">
                <h2>#${order.serialNumber} ${escapeHtml(order.studentName)}</h2>
                <p>Tracking ID: <strong>${escapeHtml(order.trackingId || '-')}</strong>${order.courierName ? ` | <strong>${escapeHtml(order.courierName)}</strong>` : ''}${order.weight ? ` | wt ${escapeHtml(order.weight)}` : ''}</p>
                <p class="course"><span>Product:</span> ${escapeHtml(courseName)}</p>
                <p class="product-code"><span>Product Code:</span> <strong>${escapeHtml(productCode)}</strong></p>
              </div>
            </div>
          </div>
          <div class="book-code-box fit-box">
            <div class="barcode-book-codes fit-content">
              <span class="lbl">Book Code:</span>
              <span class="code-val">${bookCodes}</span>
            </div>
          </div>
        </article>
      `;
    });
    const pagesHtml = Array.from({ length: Math.ceil(cardsHtml.length / cardsPerPage) }, (_, index) => {
      const start = index * cardsPerPage;
      return `
        <section class="print-page">
          <div class="sheet-header">
            <span>Student Barcode Sheet</span>
            <span class="sheet-meta">
              Total Orders: ${filteredOrders.length} | Status: ${statusFilter} | Printed: ${escapeHtml(printedAt)}
            </span>
          </div>
          <main class="cards">${cardsHtml.slice(start, start + cardsPerPage).join('')}</main>
        </section>
      `;
    }).join('');

    const win = window.open('', '_blank', 'width=1200,height=850');
    if (!win) {
      error('Popup window block ho gayi hai. Kripya browser me popups allow karein.');
      return;
    }

    win.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Student Dispatch Barcode Cards - ${new Date().toLocaleDateString('en-IN')}</title>
          <style>
            @page { size: A4 landscape; margin: 0 5mm 5mm; }
            * { box-sizing: border-box; }
            body {
              margin: 0;
              padding: 0;
              color: #0f172a;
              font-family: Arial, sans-serif;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            .toolbar {
              display: flex;
              justify-content: space-between;
              align-items: center;
              margin-bottom: 12px;
              padding: 10px 14px;
              color: #fff;
              background: #0f172a;
              border-radius: 6px;
              font-size: 12px;
            }
            .toolbar button {
              border: 0;
              border-radius: 5px;
              padding: 7px 12px;
              margin-left: 6px;
              color: white;
              background: #2563eb;
              font-weight: 700;
              cursor: pointer;
            }
            .toolbar .close { background: #475569; }
            .sheet-header {
              display: flex;
              align-items: baseline;
              gap: 8px;
              border-bottom: 1px solid #cbd5e1;
              padding-bottom: 2px;
              margin-bottom: 2px;
              font-size: 12px;
              font-weight: normal;
              line-height: 1.15;
            }
            .sheet-meta { color: #64748b; }
            .print-page {
              width: 287mm;
              height: 204mm;
              overflow: hidden;
              break-inside: avoid;
              display: flex;
              flex-direction: column;
              break-after: page;
            }
            .print-page:last-child { break-after: auto; }
            .cards {
              flex: 1;
              min-height: 0;
              display: grid;
              grid-template-columns: repeat(${columnsPerPage}, minmax(0, 1fr));
              grid-template-rows: repeat(${cardsPerColumn}, minmax(0, 1fr));
              grid-auto-flow: column;
              gap: 2px 4px;
            }
            .student-card {
              min-width: 0;
              min-height: 0;
              display: grid;
              grid-template-rows: minmax(0, 1fr) 20px;
              padding: 2px 4px;
              border: 1px solid #cbd5e1;
              border-radius: 4px;
            }
            .fit-box { min-width: 0; min-height: 0; overflow: hidden; }
            .top-row {
              display: grid;
              grid-template-columns: minmax(0, 34%) minmax(0, 1fr);
              grid-template-rows: minmax(0, 1fr);
              gap: 4px;
            }
            .barcode-col {
              min-width: 0;
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
            }
            .barcode { width: 100%; display: flex; justify-content: center; }
            .barcode svg { display: block; width: 100%; height: 28px; }
            .student-code { margin: 0; font: normal 11px/1.05 monospace; text-align: center; overflow-wrap: anywhere; }
            .barcode-book-codes {
              width: 100%;
              margin-top: 1px;
              padding-top: 1px;
              border-top: 1px dashed #cbd5e1;
              font-size: 10px;
              line-height: 1.1;
              color: #1e1b4b;
              text-align: center;
              word-break: break-word;
              overflow-wrap: anywhere;
            }
            .barcode-book-codes .lbl {
              font-weight: 700;
              color: #475569;
              display: inline-block;
              margin-right: 2px;
              font-family: Arial, sans-serif;
            }
            .barcode-book-codes .code-val {
              color: #4338ca;
              font-family: monospace;
              font-weight: 700;
            }
            .student { position: relative; min-width: 0; overflow-wrap: anywhere; }
            .student h2 { min-width: 0; margin: 0 0 1px; font-size: 14px; font-weight: 700; line-height: 1; }
            .student p { margin: 0; color: #64748b; font-size: 11px; line-height: 1.05; }
            .student p strong { color: #334155; font-family: monospace; }
            .student .course { color: #334155; font-size: 13px; font-weight: 700; line-height: 1.05; }
            .student .product-code { color: #4338ca; font-family: monospace; font-size: 11px; line-height: 1.05; overflow-wrap: anywhere; }
            .student .product-code span { color: #64748b; font-family: Arial, sans-serif; font-weight: 700; }
            .student .product-code strong { color: inherit; font-size: 16.5px; }
            @media print {
              body { padding: 0; }
              .toolbar { display: none; }
              .student-card { border-color: #94a3b8; }
            }
          </style>
        </head>
        <body>
          <div class="toolbar">
            <strong>Student Dispatch Barcode Cards</strong>
            <span>
              ${filteredOrders.length} students
              <button onclick="window.print()">Print / Save PDF</button>
              <button class="close" onclick="window.close()">Close</button>
            </span>
          </div>
          ${pagesHtml}
          <script>
            const overflowing = Array.from(document.querySelectorAll('.fit-content'))
              .map((content) => ({
                content,
                height: content.parentElement.getBoundingClientRect().height,
                min: 0,
                max: 1,
              }))
              .filter(({ content, height }) => content.getBoundingClientRect().height > height);
            // Resize only overflowing text. Measure in batches to avoid laying out each card separately.
            for (let step = 0; step < 8; step++) {
              for (const box of overflowing) box.content.style.zoom = (box.min + box.max) / 2;
              for (const box of overflowing) {
                const zoom = Number(box.content.style.zoom);
                if (box.content.getBoundingClientRect().height <= box.height) box.min = zoom;
                else box.max = zoom;
              }
            }
            for (const box of overflowing) box.content.style.zoom = box.min;
            setTimeout(() => window.print(), 500);
          </script>
        </body>
      </html>
    `);
    win.document.close();
    win.focus();
  };

  // Print Complete Tabular Sheet / Save as PDF
  const handlePrintTable = () => {
    const printContent = printTableRef.current;
    if (!printContent) {
      warning('Print karne ke liye sheet available nahi hai.');
      return;
    }

    const clone = printContent.cloneNode(true) as HTMLElement;
    clone.querySelectorAll<SVGSVGElement>('.barcode-cell svg').forEach(preparePrintBarcode);
    // Remove action column from printable copy
    const actions = clone.querySelectorAll('.action-header, .action-cell');
    actions.forEach((el) => el.remove());

    const win = window.open('', '_blank', 'width=1200,height=850');
    if (!win) {
      error('Popup window block ho gayi hai. Kripya browser me popups allow karein.');
      return;
    }

    win.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Student Barcode Sheet - ${new Date().toLocaleDateString('en-IN')}</title>
          <style>
            @page {
              size: A4 landscape;
              margin: 6mm 6mm;
            }
            * { box-sizing: border-box; }
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
              background: #f8fafc;
              margin: 0;
              padding: 12px;
              color: #0f172a;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }

            /* On-screen control bar (auto-hidden in print / PDF) */
            .no-print {
              display: flex;
              justify-content: space-between;
              align-items: center;
              background: #0f172a;
              color: white;
              padding: 12px 18px;
              border-radius: 8px;
              margin-bottom: 14px;
              box-shadow: 0 4px 6px -1px rgba(0,0,0,0.15);
            }
            .toolbar-left {
              display: flex;
              align-items: center;
              gap: 12px;
              flex-wrap: wrap;
            }
            .toolbar-title {
              font-size: 15px;
              font-weight: 800;
              color: #38bdf8;
            }
            .toolbar-tip {
              font-size: 12px;
              color: #e2e8f0;
              background: rgba(255,255,255,0.1);
              padding: 4px 10px;
              border-radius: 6px;
            }
            .toolbar-tip strong {
              color: #fde047;
            }
            .toolbar-actions {
              display: flex;
              gap: 10px;
            }
            .btn-print {
              background: #2563eb;
              color: white;
              border: none;
              padding: 8px 18px;
              border-radius: 6px;
              font-weight: 700;
              font-size: 13px;
              cursor: pointer;
              transition: background 0.15s;
            }
            .btn-print:hover { background: #1d4ed8; }
            .btn-close {
              background: #475569;
              color: white;
              border: none;
              padding: 8px 14px;
              border-radius: 6px;
              font-size: 12px;
              font-weight: 600;
              cursor: pointer;
            }
            .btn-close:hover { background: #334155; }

            /* Sheet Container */
            .sheet-wrapper {
              background: white;
              padding: 12px;
              border-radius: 6px;
              border: 1px solid #cbd5e1;
            }

            /* Sheet Header */
            .sheet-header {
              display: flex;
              justify-content: space-between;
              align-items: center;
              border-bottom: 2px solid #0f172a;
              padding-bottom: 8px;
              margin-bottom: 10px;
            }
            .title {
              font-size: 16px;
              font-weight: 800;
              text-transform: uppercase;
              color: #0f172a;
              letter-spacing: 0.5px;
            }
            .meta {
              font-size: 11px;
              color: #475569;
              font-weight: 600;
              margin-top: 2px;
            }
            .brand {
              text-align: right;
              font-weight: 800;
              font-size: 13px;
              color: #1e3a8a;
            }

            /* Table layout */
            table {
              width: 100%;
              border-collapse: collapse;
              font-size: 11.5px;
            }
            th {
              background: #0f172a !important;
              color: white !important;
              padding: 8px 8px;
              text-align: left;
              font-size: 10.5px;
              text-transform: uppercase;
              letter-spacing: 0.5px;
              border: 1.5px solid #0f172a;
            }
            td {
              padding: 6px 8px;
              border: 1px solid #94a3b8;
              vertical-align: middle;
            }
            tr:nth-child(even) {
              background-color: #f8fafc;
            }

            /* Printed barcode and quiet zones */
            .barcode-cell {
              text-align: center;
              width: 240px !important;
              min-width: 220px !important;
              padding: 5px 6px !important;
            }
            .barcode-cell svg {
              width: 225px !important;
              max-width: 235px !important;
              height: 56px !important;
              display: block;
              margin: 0 auto;
            }

            .tracking-cell {
              font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
              font-weight: 800;
              font-size: 13px;
              white-space: nowrap;
            }
            .name-cell {
              font-weight: 800;
              font-size: 13px;
              color: #0f172a;
              white-space: nowrap;
            }
            .course-cell {
              font-size: 11.5px;
              font-weight: 600;
              color: #1e293b;
              max-width: 230px;
            }
            .pcode-cell {
              font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
              font-weight: 800;
              font-size: 13px;
              color: #1d4ed8;
              white-space: nowrap;
            }
            .books-cell {
              font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
              font-size: 11px;
              font-weight: 700;
              color: #0f172a;
            }
              display: inline-block;
              padding: 2px 6px;
              font-size: 8.5px;
              font-weight: bold;
              border-radius: 4px;
            }
            .badge-pending {
              background: #fef3c7;
              color: #92400e;
              border: 1px solid #fde68a;
            }
            .badge-complete {
              background: #dcfce7;
              color: #166534;
              border: 1px solid #bbf7d0;
            }

            @media print {
              .no-print {
                display: none !important;
              }
              .no-print-cell {
                display: none !important;
              }
              body {
                background: white !important;
                padding: 0 !important;
              }
              .sheet-wrapper {
                border: none !important;
                padding: 0 !important;
              }
              tr {
                page-break-inside: avoid;
              }
              thead {
                display: table-header-group;
              }
            }
          </style>
        </head>
        <body>
          <div class="no-print">
            <div class="toolbar-left">
              <span class="toolbar-title">📄 Student Dispatch Sheet (Print & PDF)</span>
              <span class="toolbar-tip">
                💡 <strong>Kisi aur ko bhejne / Download karne ke liye:</strong> 'Destination' me <strong>"Save as PDF"</strong> chunein.
              </span>
            </div>
            <div class="toolbar-actions">
              <button onclick="window.print()" class="btn-print">🖨️ Print / Save as PDF</button>
              <button onclick="window.close()" class="btn-close">✕ Close</button>
            </div>
          </div>

          <div class="sheet-wrapper">
            <div class="sheet-header">
              <div>
                <div class="title">📦 Student Barcode Sheet (छात्र बारकोड शीट)</div>
                <div class="meta">
                  Total Orders: ${filteredOrders.length} | Status: ${statusFilter} | Printed on: ${new Date().toLocaleString('en-IN')}
                </div>
              </div>
              <div class="brand">
                <div>BookDispatch Logistics</div>
                <div style="font-size: 9.5px; font-weight: normal; color: #64748b;">Fast Scan & Packing Desk</div>
              </div>
            </div>
            ${clone.innerHTML}
          </div>
          <script>
            setTimeout(() => {
              window.print();
            }, 500);
          </script>
        </body>
      </html>
    `);
    win.document.close();
    win.focus();
  };

  // Print Single Student Dispatch Slip / Save as PDF
  const handlePrintSingleSlip = (order: BarcodeOrder) => {
    const courseName = order.products?.map((p) => p.productName).join(', ') || 'Course';
    const productCode = order.products?.map((p) => p.productCode).join(', ') || order.productCode;
    const booksList = order.items.map((i) => i.bookCode).join(', ');

    const win = window.open('', '_blank', 'width=750,height=550');
    if (!win) return;
    win.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Dispatch Slip - ${order.studentName}</title>
          <style>
            @page { margin: 10mm; }
            * { box-sizing: border-box; }
            body {
              font-family: Arial, sans-serif;
              padding: 15px;
              margin: 0;
              background: #f8fafc;
              color: #0f172a;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            .no-print {
              display: flex;
              justify-content: space-between;
              align-items: center;
              background: #0f172a;
              color: white;
              padding: 10px 14px;
              border-radius: 6px;
              margin-bottom: 12px;
              font-size: 12px;
            }
            .btn-print {
              background: #dc2626;
              color: white;
              border: none;
              padding: 6px 14px;
              border-radius: 5px;
              font-weight: bold;
              cursor: pointer;
            }
            .btn-close {
              background: #475569;
              color: white;
              border: none;
              padding: 6px 10px;
              border-radius: 5px;
              cursor: pointer;
              margin-left: 8px;
            }
            .slip {
              border: 2px dashed #0f172a;
              padding: 16px;
              border-radius: 8px;
              max-width: 550px;
              margin: auto;
              background: white;
            }
            .slip-header {
              border-bottom: 2px solid #0f172a;
              padding-bottom: 8px;
              margin-bottom: 10px;
              display: flex;
              justify-content: space-between;
            }
            .title { font-size: 16px; font-weight: bold; }
            .row { display: flex; margin-bottom: 6px; font-size: 12px; }
            .label { width: 120px; font-weight: bold; color: #475569; }
            .val { flex: 1; font-weight: 600; color: #0f172a; }
            .books-box {
              margin-top: 10px;
              padding: 8px;
              background: #fef2f2;
              border: 1px solid #fecaca;
              border-radius: 6px;
              font-family: monospace;
              font-size: 12px;
              font-weight: bold;
            }
            @media print {
              .no-print { display: none !important; }
              .no-print-cell { display: none !important; }
              body { background: white !important; padding: 0 !important; }
            }
          </style>
        </head>
        <body>
          <div class="no-print">
            <span>💡 <strong>Save as PDF:</strong> Print dialog me 'Destination' me <strong>"Save as PDF"</strong> chunein.</span>
            <div>
              <button onclick="window.print()" class="btn-print">🖨️ Print / Save PDF</button>
              <button onclick="window.close()" class="btn-close">✕ Close</button>
            </div>
          </div>
          <div class="slip">
            <div class="slip-header">
              <span class="title">📦 Student Dispatch Slip</span>
              <span style="font-family: monospace; font-weight: bold;">Student Code: ${order.orderCode || '-'}</span>
            </div>
            <div class="row"><span class="label">Tracking ID:</span><span class="val" style="font-family: monospace;">${order.trackingId || '-'}</span></div>
            <div class="row"><span class="label">Courier:</span><span class="val" style="font-weight: bold; color: #0284c7;">${order.courierName || '-'}</span></div>
            <div class="row"><span class="label">Weight:</span><span class="val" style="font-weight: bold;">${order.weight || '-'}</span></div>
            <div class="row"><span class="label">Student Name:</span><span class="val" style="font-size: 14px;">${order.studentName}</span></div>
            <div class="row"><span class="label">Mobile / Phone:</span><span class="val">${order.mobileNumber || '-'}</span></div>
            <div class="row"><span class="label">Email:</span><span class="val">${order.email || '-'}</span></div>
            <div class="row"><span class="label">Course:</span><span class="val">${courseName}</span></div>
            <div class="row"><span class="label">Product Code:</span><span class="val" style="font-family: monospace; color: #b91c1c;">${productCode}</span></div>
            <div class="books-box">
              <span style="display: block; font-size: 10px; color: #991b1b; margin-bottom: 2px;">BOOKS TO PACK (P_Books):</span>
              ${booksList} (${order.totalRequired} Copies)
            </div>
          </div>
          <script>
            setTimeout(() => {
              window.print();
            }, 400);
          </script>
        </body>
      </html>
    `);
    win.document.close();
    win.focus();
  };

  const productCodeOptions = Array.from(
    new Set(orders.flatMap((order) => (order.products || []).map((product) => product.productCode)))
  ).filter(Boolean);

  // Helper to determine courier from explicit field or tracking number pattern
  const getResolvedCourier = (order: BarcodeOrder): string => {
    const c = (order.courierName || '').trim();
    if (c) return c;
    const track = (order.trackingId || '').trim().toUpperCase();
    if (/^50\d+/.test(track)) return 'Trackon';
    if (/IN$/.test(track)) return 'India Post';
    if (/^[DZBK]\d+/i.test(track) || /^D\d+/i.test(track)) return 'DTDC';
    return 'DTDC';
  };

  const courierOptions = React.useMemo(() => {
    // Always provide the primary couriers (DTDC, Trackon, India Post, Delhivery)
    // plus any additional courier parsed from Excel
    const set = new Set<string>(['DTDC', 'Trackon', 'India Post', 'Delhivery']);
    orders.forEach((order) => {
      const c = getResolvedCourier(order);
      if (c) set.add(c);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [orders]);

  // If only one date is entered, it can serve as the date for both time inputs.
  const hasTimeFilter = Boolean(startTimeFilter || endTimeFilter);
  const startDate = startDateFilter || (hasTimeFilter ? endDateFilter : '');
  const endDate = endDateFilter || (hasTimeFilter ? startDateFilter : '');
  const startAt = startDate ? Date.parse(`${startDate}T${startTimeFilter || '00:00'}:00+05:30`) : -Infinity;
  const endBefore = endDate ? Date.parse(`${endDate}T${endTimeFilter || '23:59'}:00+05:30`) + 60_000 : Infinity;
  const startSerial = startSerialFilter ? Number(startSerialFilter) : 1;
  const endSerial = endSerialFilter ? Number(endSerialFilter) : Infinity;
  const invalidSerial =
    (Boolean(startSerialFilter) && (!Number.isSafeInteger(startSerial) || startSerial < 1)) ||
    (Boolean(endSerialFilter) && (!Number.isSafeInteger(endSerial) || endSerial < 1));
  const filterError =
    hasTimeFilter && !startDate && !endDate
      ? 'Select an order date to filter by time.'
      : startAt >= endBefore
      ? 'The end date and time must be on or after the start date and time.'
      : invalidSerial
      ? 'Enter positive whole numbers for the serial range.'
      : startSerial > endSerial
      ? 'The ending serial number must be on or after the starting serial number.'
      : '';

  const matchingOrders = filterError ? [] : orders.filter((order) => {
    if (order.serialNumber < startSerial || order.serialNumber > endSerial) return false;
    if (productCodeFilter && !(order.products || []).some((product) => product.productCode === productCodeFilter)) {
      return false;
    }
    if (courierFilter !== 'ALL' && getResolvedCourier(order).toUpperCase() !== courierFilter.toUpperCase()) {
      return false;
    }
    if (startDate || endDate) {
      const createdAt = Date.parse(order.createdAt || '');
      return createdAt >= startAt && createdAt < endBefore;
    }
    return true;
  });
  const filteredOrders = matchingOrders.filter((order) => {
    if (statusFilter === 'PENDING') return order.status !== 'COMPLETED';
    if (statusFilter === 'COMPLETED') return order.status === 'COMPLETED';
    return true;
  });
  const allVisibleOrdersSelected = filteredOrders.length > 0 && filteredOrders.every((order) => selectedOrderIds.has(order.id));
  const pendingOrdersCount = matchingOrders.filter((order) => order.status !== 'COMPLETED').length;
  const completedOrdersCount = matchingOrders.length - pendingOrdersCount;

  return (
    <div className="space-y-5">
      {isAdmin && (
        <dialog ref={reviewDialog} aria-label="Confirm selected orders"
          className="m-auto w-[94vw] max-w-xl rounded-xl p-5 text-slate-900 shadow-xl backdrop:bg-black/50">
          <h2 className="text-lg font-bold">Move {review.length} order(s) to Recycle Bin?</h2>
          <p className="my-2 text-sm">Only these orders will move. Stock and dispatch history stay unchanged.</p>
          <ol className="max-h-[45vh] overflow-y-auto divide-y border-y text-sm">
            {review.map(row => (
              <li key={row.id} className="py-2 break-words">
                <strong>{row.orderCode}</strong> · {row.studentName} · Tracking {row.trackingId}
              </li>
            ))}
          </ol>
          {review.length > 1 && (
            <label className="block py-3 text-sm">
              Type {review.length} to confirm the number of orders
              <input className="ml-2 w-24 rounded border p-2" inputMode="numeric"
                value={confirmation} onChange={e => setConfirmation(e.target.value)} />
            </label>
          )}
          <div className="mt-3 flex justify-end gap-4">
            <button type="button" onClick={() => reviewDialog.current?.close()}>Cancel</button>
            <button type="button" className="rounded bg-rose-700 p-2 text-white disabled:opacity-40"
              disabled={loading || isDeletingOrders || (review.length > 1 && confirmation !== String(review.length))}
              onClick={moveReviewedOrders}>Move {review.length} to Bin</button>
          </div>
        </dialog>
      )}
      {/* ─── Header ───────────────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <ScanLine size={24} className="text-red-600" />
              <span>Student Barcode Sheet (छात्र बारकोड व फास्ट स्कैन)</span>
            </h1>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-red-100 text-red-800 border border-red-200">
              Live Dispatch Desk
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {batchId
              ? 'Barcodes for the selected upload. Choose Card View or Table Sheet, then Print / PDF Sheet.'
              : 'Excel अपलोड के बाद हर छात्र का बारकोड, नाम, ईमेल, कोर्स और प्रोडक्ट कोड देखें और तुरंत बारकोड स्कैन करके ऑर्डर डिस्पैच करें।'}
          </p>
          {isAdmin && <OrderBin onRestore={() => fetchOrders(search)} />}
          {batchId && (
            <Link to={isAdmin ? '/admin/import-history' : '/employee/import-history'} className="mt-1 inline-block text-xs font-semibold text-red-700 hover:underline">
              Back to Import History
            </Link>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* View Mode Toggle */}
          <div className="flex items-center bg-slate-200/80 p-0.5 rounded-lg text-xs font-semibold">
            <button
              onClick={() => setViewMode('TABLE')}
              className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 transition-all cursor-pointer ${
                viewMode === 'TABLE' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Horizontal Table Strip View (जैसा फोटो में है)"
            >
              <LayoutList size={14} />
              <span>Table Sheet (फोटो व्यू)</span>
            </button>
            <button
              onClick={() => setViewMode('CARDS')}
              className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 transition-all cursor-pointer ${
                viewMode === 'CARDS' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
              title="3-Tier Barcode Cards View"
            >
              <Layers size={14} />
              <span>Card View</span>
            </button>
          </div>

          {/* Export Excel (.xlsx) Button */}
          <button
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            disabled={loading || filteredOrders.length === 0}
            title="Download matching orders as Excel (.xlsx)"
          >
            <FileSpreadsheet size={14} />
            <span>Export Excel (.xlsx)</span>
          </button>

          {/* Print / Download PDF Button */}
          <button
            onClick={viewMode === 'CARDS' ? handlePrintCards : handlePrintTable}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            disabled={loading || filteredOrders.length === 0}
            title="Print matching student barcodes or save as PDF"
          >
            <Printer size={14} />
            <span>Print / PDF Sheet</span>
          </button>
          <button
            type="button"
            onClick={() => setIsDispatchReportOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold"
          >
            <FileSpreadsheet size={14} />
            Dispatch Report (रिपोर्ट)
          </button>

          {/* ─── Manual Order Dispatch Button (PIN Protected) ─── */}
          {isAdmin && (
            <button
              onClick={handleManualDispatchClick}
              disabled={selectedOrderIds.size === 0 || isManualDispatching}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer ${
                selectedOrderIds.size > 0 && !isManualDispatching
                  ? 'bg-blue-600 hover:bg-blue-700 text-white'
                  : 'bg-gray-300 text-gray-500 cursor-not-allowed'
              }`}
              title="Select orders and dispatch them manually with admin PIN verification"
            >
              {isManualDispatching ? (
                <>
                  <RefreshCw size={14} className="animate-spin" />
                  <span>Dispatching...</span>
                </>
              ) : (
                <>
                  <Truck size={14} />
                  <span>Manual Dispatch</span>
                  {selectedOrderIds.size > 0 && (
                    <span className="bg-white text-blue-700 text-[10px] font-bold px-1.5 py-0.5 rounded-full ml-0.5">
                      {selectedOrderIds.size}
                    </span>
                  )}
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* ─── ULTRA-FAST LIVE BARCODE SCANNER BOX ───────────────────────────────── */}
      <div className="p-4 rounded-xl bg-gradient-to-r from-red-700 via-rose-800 to-slate-900 text-white shadow-md space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-3 w-3 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
            </span>
            <span className="text-xs font-bold uppercase tracking-wider text-red-200 flex items-center gap-1">
              <Zap size={14} className="text-amber-400" />
              <span>Live Fast Barcode Scanner (बारकोड स्कैनर गन तैयार है)</span>
            </span>
          </div>
          <span className="text-[11px] text-red-200/80">
            Student Barcode (08102026-1) या Book Code स्कैन करें
          </span>
        </div>

        <form onSubmit={handleFastBarcodeScan} className="flex gap-2">
          <div className="relative flex-1">
            <ScanLine size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              ref={fastScanRef}
              type="text"
              value={fastScanInput}
              onChange={(e) => setFastScanInput(e.target.value)}
              placeholder="⚡ Barcode Gun se yahan scan karein (e.g. 08102026-1 / AFMEO-002 / AFON-002)..."
              className="w-full pl-11 pr-4 py-2.5 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 text-sm font-bold font-mono focus:outline-none focus:ring-4 focus:ring-red-400 shadow-inner"
              autoFocus
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black rounded-lg text-xs tracking-wider uppercase flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Zap size={15} />
            <span>Scan & Open</span>
          </button>
        </form>
      </div>



      {/* ─── Search & Status Filters ─────────────────────────────────────────── */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            onClick={() => {
              setStatusFilter('ALL');
              setSelectedOrderIds(new Set());
            }}
            className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
              statusFilter === 'ALL' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            All Orders ({matchingOrders.length})
          </button>
          <button
            onClick={() => {
              setStatusFilter('PENDING');
              setSelectedOrderIds(new Set());
            }}
            className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer flex items-center gap-1 ${
              statusFilter === 'PENDING' ? 'bg-amber-600 text-white' : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
            }`}
          >
            <Clock size={13} />
            <span>Pending ({pendingOrdersCount})</span>
          </button>
          <button
            onClick={() => {
              setStatusFilter('COMPLETED');
              setSelectedOrderIds(new Set());
            }}
            className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer flex items-center gap-1 ${
              statusFilter === 'COMPLETED'
                ? 'bg-emerald-600 text-white'
                : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
            }`}
          >
            <CheckCircle2 size={13} />
            <span>Completed ({completedOrdersCount})</span>
          </button>
        </div>

        <form onSubmit={handleSearch} className="flex flex-wrap items-center justify-end gap-2">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Student, email, tracking, book..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 w-56 focus:outline-none focus:ring-2 focus:ring-red-500"
            />
          </div>
          <select
            value={productCodeFilter}
            onChange={(e) => {
              setProductCodeFilter(e.target.value);
              setSelectedOrderIds(new Set());
            }}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white max-w-44 focus:outline-none focus:ring-2 focus:ring-red-500"
            aria-label="Filter by course or product"
          >
            <option value="">All courses</option>
            {productCodeOptions.map((productCode) => {
              const productName = orders
                .flatMap((order) => order.products || [])
                .find((product) => product.productCode === productCode)?.productName;
              return (
                <option key={productCode} value={productCode}>
                  {productName ? `${productName} (${productCode})` : productCode}
                </option>
              );
            })}
          </select>
          <select
            value={courierFilter}
            onChange={(e) => {
              setCourierFilter(e.target.value);
              setSelectedOrderIds(new Set());
            }}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white max-w-44 focus:outline-none focus:ring-2 focus:ring-red-500 font-medium text-slate-800"
            aria-label="Filter by courier"
          >
            <option value="ALL">All Couriers (सभी कूरियर)</option>
            {courierOptions.map((courier) => (
              <option key={courier} value={courier}>
                🚚 {courier}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-500">
            Order date from
            <input
              type="date"
              value={startDateFilter}
              max={endDateFilter || undefined}
              onChange={(e) => {
                setStartDateFilter(e.target.value);
                setSelectedOrderIds(new Set());
              }}
              className="px-2 py-1.5 text-xs rounded-lg border border-slate-300 text-slate-700 focus:outline-none focus:ring-2 focus:ring-red-500"
              aria-label="Start date"
            />
          </label>
          <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-500">
            Order date to
            <input
              type="date"
              value={endDateFilter}
              min={startDateFilter || undefined}
              onChange={(e) => {
                setEndDateFilter(e.target.value);
                setSelectedOrderIds(new Set());
              }}
              className="px-2 py-1.5 text-xs rounded-lg border border-slate-300 text-slate-700 focus:outline-none focus:ring-2 focus:ring-red-500"
              aria-label="End date"
            />
          </label>
          {([
            ['Time from (IST)', 'time', startTimeFilter, setStartTimeFilter],
            ['Time to (IST)', 'time', endTimeFilter, setEndTimeFilter],
            ['Serial from', 'number', startSerialFilter, setStartSerialFilter],
            ['Serial to', 'number', endSerialFilter, setEndSerialFilter],
          ] as const).map(([label, type, value, setValue]) => (
            <label key={label} className="flex items-center gap-1 text-[10px] font-semibold text-slate-500">
              {label}
              <input
                type={type}
                min={type === 'number' ? 1 : undefined}
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  setSelectedOrderIds(new Set());
                }}
                className={`px-2 py-1.5 text-xs rounded-lg border border-slate-300 text-slate-700 focus:outline-none focus:ring-2 focus:ring-red-500 ${type === 'number' ? 'w-20' : ''}`}
              />
            </label>
          ))}
          <button
            type="submit"
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            Search
          </button>
          <button
            type="button"
            onClick={() => {
              setSearchInput('');
              setSearch('');
              setStartDateFilter('');
              setEndDateFilter('');
              setStartTimeFilter('');
              setEndTimeFilter('');
              setStartSerialFilter('');
              setEndSerialFilter('');
              setProductCodeFilter('');
              setCourierFilter('ALL');
              setStatusFilter('ALL');
              setSelectedOrderIds(new Set());
              fetchOrders('');
            }}
            className="p-1.5 border border-slate-300 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
            title="Reset"
          >
            <RefreshCw size={14} />
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={toggleAllVisibleOrders}
              disabled={loading || filteredOrders.length === 0 || isDeletingOrders || isManualDispatching}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {allVisibleOrdersSelected ? 'Deselect All' : `Select All Filtered (${filteredOrders.length})`}
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={() => reviewMove()}
              disabled={loading || selectedOrderIds.size === 0 || isDeletingOrders || isManualDispatching}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"
              title="Move selected orders to Recycle Bin"
            >
              <Trash2 size={13} />
              {isDeletingOrders ? 'Moving...' : `Move to Bin (${selectedOrderIds.size})`}
            </button>
          )}
        </form>
      </div>

      {/* ─── MAIN CONTENT: TABLE OR CARDS ───────────────────────────────────── */}
      {filterError ? (
        <p role="alert" className="text-sm text-rose-700">{filterError}</p>
      ) : loading ? (
        <div className="py-20 text-center">
          <div className="w-8 h-8 border-4 border-red-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
          <p className="text-xs text-slate-500">Student Barcode Sheet load ho rahi hai...</p>
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="py-16 text-center bg-white rounded-xl border border-slate-200 p-8 space-y-3">
          <Package size={36} className="mx-auto text-slate-300" />
          <p className="text-sm font-semibold text-slate-700">Koi dispatch order nahi mila</p>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            Dispatch karne ke liye pehle "Upload Excel" page se naye orders ki file upload karein.
          </p>
        </div>
      ) : (
        <>
          {/* ═════════════════════════════════════════════════════════════════════
             1. TABULAR STRIP VIEW (IDENTICAL TO USER'S UPLOADED PHOTO!)
          ═══════════════════════════════════════════════════════════════════════ */}
          <div
            ref={printTableRef}
            className={`bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs ${
              viewMode === 'TABLE' ? 'block' : 'hidden'
            }`}
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-900 text-white uppercase text-[11px] tracking-wider font-bold">
                    {isAdmin && (
                      <th className="no-print py-3 px-2 text-center">
                        <input
                          type="checkbox"
                          checked={allVisibleOrdersSelected}
                          disabled={isDeletingOrders}
                          onChange={toggleAllVisibleOrders}
                          aria-label="Select all visible orders"
                        />
                      </th>
                    )}
                    <th className="py-3 px-3 whitespace-nowrap">S.No</th>
                    <th className="py-3 px-3 text-center w-64">Bar Code (बारकोड)</th>
                    <th className="py-3 px-3 whitespace-nowrap">Student Code</th>
                    <th className="py-3 px-3 whitespace-nowrap">Tracking ID</th>
                    <th className="py-3 px-3 whitespace-nowrap">Courier</th>
                    <th className="py-3 px-3 whitespace-nowrap">Weight</th>
                    <th className="py-3 px-3 whitespace-nowrap">Student Name</th>
                    <th className="py-3 px-3">Course (कोर्स)</th>
                    <th className="py-3 px-3 whitespace-nowrap">P_Code</th>
                    <th className="py-3 px-3">Books to Dispatch (p_Books)</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap action-header">Fast Action</th>
                  </tr>
                </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOrders.map((order) => {
                  const courseName = order.products?.map((p) => p.productName).join(' / ') || 'Course';
                  const productCode = order.products?.map((p) => p.productCode).join(', ') || order.productCode;
                  const booksString = order.items.map((item) => `${item.bookCode} — ${item.bookName}`).join(', ');
                  const isCompleted = order.status === 'COMPLETED';
                  const isHighlighted = highlightedOrderId === order.id;

                  return (
                    <tr
                      key={order.id}
                      className={`transition-colors ${
                        isHighlighted
                          ? 'bg-amber-100/90 ring-2 ring-amber-400'
                          : isCompleted
                          ? 'bg-emerald-50/40 hover:bg-emerald-50/70'
                          : 'hover:bg-red-50/40'
                      }`}
                    >
                      {isAdmin && (
                        <td className="no-print py-2.5 px-2 text-center">
                          <input
                            type="checkbox"
                            checked={selectedOrderIds.has(order.id)}
                            disabled={isDeletingOrders}
                            onChange={() => toggleOrderSelection(order.id)}
                            aria-label={`Select order for ${order.studentName}`}
                          />
                        </td>
                      )}
                      <td className="py-2.5 px-3">{order.serialNumber}</td>
                      {/* 1. Barcode Column (Code128 Graphic - Extra Large & Scannable) */}
                      <td className="py-2.5 px-3 text-center barcode-cell bg-white/60">
                        <div className="inline-block bg-white p-1.5 rounded border border-slate-200 shadow-2xs">
                          <BarcodeDisplay
                            value={order.orderCode || ''}
                            height={52}
                            width={1.85}
                            fontSize={11}
                          />
                        </div>
                      </td>

                      {/* 2. Student Code */}
                      <td className="py-2.5 px-3 tracking-cell whitespace-nowrap">
                        <span className="font-mono font-bold text-slate-800 bg-slate-100 px-2.5 py-1 rounded border border-slate-200 text-sm">
                          {order.orderCode || '-'}
                        </span>
                      </td>

                      {/* 3. Tracking ID from Excel */}
                      <td className="py-2.5 px-3 tracking-cell whitespace-nowrap">
                        <span className="font-mono font-bold text-slate-800 bg-slate-100 px-2.5 py-1 rounded border border-slate-200 text-sm">
                          {order.trackingId || '-'}
                        </span>
                      </td>

                      {/* Courier */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="font-bold text-sky-800 bg-sky-50 px-2 py-0.5 rounded border border-sky-200 text-xs inline-flex items-center gap-1">
                          🚚 {getResolvedCourier(order)}
                        </span>
                      </td>

                      {/* Weight */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="font-mono font-bold text-slate-700 bg-slate-50 px-2 py-0.5 rounded border border-slate-200 text-xs">
                          {order.weight || '-'}
                        </span>
                      </td>

                      {/* 4. Student Name */}
                      <td className="py-2.5 px-3 name-cell whitespace-nowrap">
                        <div className="font-bold text-slate-900 text-sm">{order.studentName}</div>
                      </td>

                      {/* 4. Course */}
                      <td className="py-2.5 px-3 course-cell font-semibold text-slate-800 max-w-sm">
                        {courseName}
                      </td>

                      {/* 5. Product Code */}
                      <td className="py-2.5 px-3 pcode-cell whitespace-nowrap font-mono font-bold text-red-700 bg-red-50/50 text-sm">
                        {productCode}
                      </td>

                      {/* 6. Required Books (p_Books) */}
                      <td className="py-2.5 px-3 books-cell">
                        <div className="font-mono text-xs font-bold text-slate-900 max-w-sm">
                          {booksString}
                        </div>
                        <div className="text-[10.5px] text-slate-500 font-sans mt-0.5">
                          Total {order.totalRequired} books ({order.totalDispatched} dispatched)
                        </div>
                      </td>

                      {/* 9. Actions */}
                      <td className="py-2.5 px-3 text-right whitespace-nowrap action-cell">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setWhatsAppModalOrder(order)}
                            className="w-7 h-7 flex items-center justify-center bg-emerald-600 hover:bg-emerald-700 text-white rounded shadow-2xs transition-colors cursor-pointer shrink-0"
                            title="WhatsApp message bhejein / dobara bhejein"
                            aria-label="Send WhatsApp"
                          >
                            <MessageSquare size={13} />
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(order)}
                              className="w-7 h-7 flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-700 rounded border border-slate-300 shadow-2xs transition-colors cursor-pointer shrink-0"
                              title="Edit student & order details (PIN Protected)"
                              aria-label="Edit student & order details"
                            >
                              <Edit2 size={13} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openDispatchForOrder(order)}
                            className="h-7 inline-flex items-center gap-1 text-xs font-bold px-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded shadow-2xs transition-colors cursor-pointer"
                            title="Scan & verify books for this student"
                          >
                            <Zap size={12} />
                            <span>Dispatch</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePrintSingleSlip(order)}
                            className="w-7 h-7 flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded border border-slate-200 transition-colors cursor-pointer shrink-0"
                            title="Print Parcel Slip for this student"
                            aria-label={`Print ${order.studentName} barcode`}
                          >
                            <Printer size={13} />
                          </button>
                          {isAdmin && (
                            <button
                              onClick={() => order.id && reviewMove(order.id)}
                              disabled={isDeletingOrders}
                              className="no-print p-1 text-rose-600 hover:text-white hover:bg-rose-600 rounded border border-rose-200 transition-colors disabled:opacity-50"
                              title="Move to Recycle Bin"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* ═════════════════════════════════════════════════════════════════════
           2. DETAILED 3-TIER CARD VIEW
        ═══════════════════════════════════════════════════════════════════════ */}
        <div
          ref={printCardsRef}
          className={
            viewMode === 'CARDS'
              ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 items-start'
              : 'hidden'
          }
        >
          {filteredOrders.map((order) => {
            const orderProductNames = (order.products || [])
              .map((product) => product.productName)
              .filter((name) => name && name !== 'Product' && name !== 'Default Product');
            const courseName = orderProductNames.join(' / ') ||
              (order.productCode ? 'Course' : 'Books');
            const productCode = order.products?.map((p) => p.productCode).filter(Boolean).join(', ') || order.productCode || '';

            const bookNames = [...new Set(order.items.map((item) => item.bookName?.trim()).filter(Boolean))];

            return (
              <div
                key={order.id}
                className={`border rounded-xl p-3 bg-white shadow-2xs flex flex-col gap-1.5 ${
                  highlightedOrderId === order.id ? 'border-amber-400 ring-2 ring-amber-300' : 'border-slate-200'
                }`}
              >
                <div className="grid grid-cols-[minmax(0,42%)_minmax(0,1fr)] items-start gap-2.5">
                  <div className="barcode min-w-0 max-w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-50/70 p-1.5 flex flex-col items-center">
                    <BarcodeDisplay value={order.orderCode || ''} height={45} width={1.5} fontSize={10} />
                    <div className="w-full mt-1.5 pt-1.5 border-t border-dashed border-slate-300 text-center">
                      <span className="text-[9px] font-semibold text-slate-500 mr-1">Book Code:</span>
                      <span className="text-[9px] font-mono font-bold text-indigo-700 break-words">
                        {order.items.map((item) => item.bookCode).filter(Boolean).join(', ') || '-'}
                      </span>
                    </div>
                  </div>
                  <div className="student relative min-w-0">
                    <div className="pr-6">
                      <h3 className="min-w-0 font-bold text-slate-900 text-xs leading-tight break-words" title={order.studentName}>
                        {order.studentName}
                      </h3>
                    </div>
                    <div className="absolute right-0 top-0 flex flex-col items-center gap-1">
                      {isAdmin && (
                        <label className="no-print flex items-center" title="Select order">
                          <input
                            type="checkbox"
                            checked={selectedOrderIds.has(order.id)}
                            disabled={isDeletingOrders}
                            onChange={() => toggleOrderSelection(order.id)}
                            aria-label={`Select order for ${order.studentName}`}
                          />
                        </label>
                      )}
                      <span className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                        #{order.serialNumber}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 mt-1 break-words flex flex-wrap items-center gap-1.5">
                      <span>Tracking ID: <strong className="font-mono text-red-700">{order.trackingId || '-'}</strong></span>
                      <span className="font-bold text-sky-800 bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200 inline-flex items-center gap-0.5 text-[9.5px]">
                        🚚 {getResolvedCourier(order)}
                      </span>
                      {order.weight && (
                        <span className="font-mono font-bold text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 text-[9.5px]">
                          ⚖️ {order.weight}
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5 break-all">
                      Student Code: <strong className="font-mono text-slate-700">{order.orderCode || '-'}</strong>
                    </p>
                    <p className="mt-1 text-[10px] font-semibold leading-tight text-slate-800 break-words" title={courseName}>
                      <span className="text-slate-500">Product:</span> {courseName}
                    </p>
                    <p className="text-[9px] font-mono leading-tight text-indigo-700 break-words mt-0.5">
                      <span className="font-sans font-semibold text-slate-500">Product Code:</span> {productCode || '-'}
                    </p>
                  </div>
                </div>

                {bookNames.length > 0 && (
                  <p className="text-[10px] leading-tight text-slate-700 break-words print:hidden">
                    <span className="font-semibold text-slate-500">Book Name:</span> {bookNames.join(', ')}
                  </p>
                )}

                <div className="no-print flex items-center justify-between gap-1.5 border-t border-slate-100 pt-2 flex-wrap">
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    order.status === 'COMPLETED'
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-amber-100 text-amber-800'
                  }`}>
                    {order.status === 'COMPLETED' ? 'Completed' : 'Pending'}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setWhatsAppModalOrder(order)}
                      className="w-7 h-7 flex items-center justify-center bg-emerald-600 hover:bg-emerald-700 text-white rounded cursor-pointer shadow-2xs transition-colors shrink-0"
                      title="WhatsApp message bhejein / dobara bhejein"
                      aria-label="Send WhatsApp"
                    >
                      <MessageSquare size={13} />
                    </button>
                    {canResendEmail && (
                      <button
                        type="button"
                        onClick={() => void handleResendDispatchEmail(order)}
                        disabled={!order.email || sendingEmailId !== null}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-sky-600 text-white transition-colors hover:bg-sky-700 disabled:opacity-50"
                        title={order.email ? 'Resend dispatch email' : 'No student email address'}
                        aria-label={`Resend email to ${order.studentName}`}
                        aria-busy={sendingEmailId === order.id}
                      >
                        {sendingEmailId === order.id ? <RefreshCw size={13} className="animate-spin" /> : <Mail size={13} />}
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => handleOpenEditModal(order)}
                        className="w-7 h-7 flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-700 rounded border border-slate-300 cursor-pointer shadow-2xs transition-colors shrink-0"
                        title="Edit student/order details (PIN Protected)"
                        aria-label="Edit student/order details"
                      >
                        <Edit2 size={13} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openDispatchForOrder(order)}
                      className="h-7 inline-flex items-center gap-1 text-[11px] font-bold px-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded cursor-pointer shadow-2xs transition-colors"
                      title="Scan & verify books for this student"
                    >
                      <Zap size={12} />
                      <span>Dispatch</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrintSingleSlip(order)}
                      className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 rounded border border-slate-200 cursor-pointer transition-colors shrink-0"
                      title={`Print ${order.studentName} barcode slip`}
                      aria-label={`Print ${order.studentName} barcode`}
                    >
                      <Printer size={13} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </>
    )}

      {/* ─── DISPATCH BOX SCANNER MODAL ─────────────────────────────────────── */}
      <DispatchBoxModal
        isOpen={isDispatchModalOpen}
        onClose={() => {
          setIsDispatchModalOpen(false);
          setActiveDispatchOrder(null);
          // Refocus fast scanner
          setTimeout(() => fastScanRef.current?.focus(), 200);
        }}
        order={activeDispatchOrder}
        onOrderUpdated={(updated) => {
          setActiveDispatchOrder(updated);
          // Refresh list to update counts
          fetchOrders(search);
        }}
      />

      {/* ─── ADMIN EDIT ORDER MODAL (PIN PROTECTED) ─────────────────────────── */}
      <Modal
        isOpen={isEditModalOpen}
        onClose={() => {
          if (!isSavingEdit) {
            setIsEditModalOpen(false);
            setEditingBarcodeOrder(null);
          }
        }}
        title="Edit Student Order Details"
        subtitle={editingBarcodeOrder ? `Order Code: ${editingBarcodeOrder.orderCode || editingBarcodeOrder.id} • Requires 4-digit Security PIN to save` : ''}
        maxWidth="4xl"
      >
        {editingBarcodeOrder && (
          <div className="space-y-5 p-1">
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-start gap-2.5 text-xs text-amber-800">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">Security PIN Protected:</span> Any edits to student info, courier tracking ID, courier partner, or book quantities require entering your 4-digit Security PIN and will be recorded in the Audit Log.
              </div>
            </div>

            {/* Basic Student & Order Fields */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Student Full Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={editFormData.studentName}
                  onChange={(e) => setEditFormData({ ...editFormData, studentName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 bg-white"
                  placeholder="e.g. Rahul Sharma"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Mobile Number
                </label>
                <input
                  type="text"
                  value={editFormData.mobileNumber}
                  onChange={(e) => setEditFormData({ ...editFormData, mobileNumber: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 bg-white"
                  placeholder="e.g. 9876543210"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  value={editFormData.email}
                  onChange={(e) => setEditFormData({ ...editFormData, email: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 bg-white"
                  placeholder="e.g. student@example.com"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Courier Tracking ID (AWB)
                </label>
                <input
                  type="text"
                  value={editFormData.trackingId}
                  onChange={(e) => setEditFormData({ ...editFormData, trackingId: e.target.value.toUpperCase() })}
                  className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 bg-white"
                  placeholder="e.g. TRACK12345"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Courier Partner Name (कूरियर)
                </label>
                <input
                  type="text"
                  value={editFormData.courierName}
                  onChange={(e) => setEditFormData({ ...editFormData, courierName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 bg-white"
                  placeholder="e.g. DTDC, Trackon, India Post, Delhivery"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Weight (वजन)
                </label>
                <input
                  type="text"
                  value={editFormData.weight || ''}
                  onChange={(e) => setEditFormData({ ...editFormData, weight: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-semibold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 bg-white"
                  placeholder="e.g. 1.5 kg, 500g"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Product Code (Combo / Course)
                </label>
                <input
                  type="text"
                  value={editFormData.productCode}
                  onChange={(e) => setEditFormData({ ...editFormData, productCode: e.target.value.toUpperCase() })}
                  className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 bg-white"
                  placeholder="e.g. PROD-CA-FINAL"
                />
              </div>
            </div>

            {/* Book Items Section */}
            <div className="border-t border-slate-200 pt-4">
              <div className="flex items-center justify-between mb-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-red-600" />
                  <span>Order Books / Items ({editFormData.items.length})</span>
                </h4>
                <div className="flex items-center gap-2">
                  {editFormData.items.some((it) => (it.dispatchedQuantity || 0) > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditFormData((prev) => ({
                          ...prev,
                          items: prev.items.map((it) => ({ ...it, dispatchedQuantity: 0 })),
                        }));
                      }}
                      className="px-2.5 py-1 text-xs font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg cursor-pointer transition-colors"
                      title="Reset all book dispatched counts to 0 so the order can be scanned fresh"
                    >
                      ↺ Reset Status to Pending (0 Dispatched)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleAddEditItem}
                    className="px-2.5 py-1 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg flex items-center gap-1 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Book</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {editFormData.items.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center gap-3"
                  >
                    <div className="w-36">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase">Book Code</label>
                      <input
                        type="text"
                        value={item.bookCode}
                        onChange={(e) => handleEditItemChange(idx, 'bookCode', e.target.value.toUpperCase())}
                        placeholder="e.g. BK-01"
                        className="w-full px-2 py-1 text-xs font-mono font-bold uppercase border border-slate-300 rounded bg-white focus:outline-none focus:ring-1 focus:ring-red-500"
                        required
                      />
                    </div>

                    <div className="flex-1 min-w-[180px]">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase">Book Title / Name</label>
                      <input
                        type="text"
                        value={item.bookName}
                        onChange={(e) => handleEditItemChange(idx, 'bookName', e.target.value)}
                        placeholder="e.g. Advanced Auditing Vol 1"
                        className="w-full px-2 py-1 text-xs border border-slate-300 rounded bg-white focus:outline-none focus:ring-1 focus:ring-red-500"
                        required
                      />
                    </div>

                    <div className="w-20">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase">Req Qty</label>
                      <input
                        type="number"
                        min="1"
                        value={item.requiredQuantity}
                        onChange={(e) => handleEditItemChange(idx, 'requiredQuantity', Math.max(1, parseInt(e.target.value) || 1))}
                        className="w-full px-2 py-1 text-xs font-semibold text-center border border-slate-300 rounded bg-white focus:outline-none focus:ring-1 focus:ring-red-500"
                      />
                    </div>

                    <div className="w-20">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase">Disp Qty</label>
                      <input
                        type="number"
                        min="0"
                        value={item.dispatchedQuantity || 0}
                        onChange={(e) => handleEditItemChange(idx, 'dispatchedQuantity', Math.max(0, parseInt(e.target.value) || 0))}
                        className={`w-full px-2 py-1 text-xs font-semibold text-center border rounded bg-white focus:outline-none focus:ring-1 ${
                          (item.dispatchedQuantity || 0) >= item.requiredQuantity
                            ? 'border-emerald-300 text-emerald-700 font-bold bg-emerald-50/50'
                            : 'border-slate-300 text-slate-700'
                        }`}
                        title="Dispatched quantity. Change to 0 to mark Pending again."
                      />
                    </div>

                    <div className="pt-3">
                      <button
                        type="button"
                        onClick={() => handleRemoveEditItem(idx)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        title="Remove this book"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Modal Actions */}
            <div className="border-t border-slate-200 pt-4 flex items-center justify-end gap-3">
              <Button
                variant="secondary"
                onClick={() => {
                  setIsEditModalOpen(false);
                  setEditingBarcodeOrder(null);
                }}
                disabled={isSavingEdit}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={handleRequestSaveEdit}
                isLoading={isSavingEdit}
                icon={<KeyRound className="w-4 h-4" />}
              >
                {isSavingEdit ? 'Saving...' : 'Authorize & Save Changes'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* ─── Security PIN Verification Modal ─── */}
      <SecurityPinModal
        isOpen={isPinModalOpen}
        onClose={() => setIsPinModalOpen(false)}
        title="Authorize Order Modification"
        description={`Enter the 4-digit Admin Security PIN to confirm edits for ${editingBarcodeOrder?.studentName || 'Student'} (${editingBarcodeOrder?.trackingId || editingBarcodeOrder?.orderCode || 'Order'}).`}
        actionLabel="Verify PIN & Save Order"
        onSuccess={handleAuthorizeAndSaveEdit}
      />

      {/* ─── WHATSAPP DISPATCH MODAL ────────────────────────────────────────── */}
      <Modal
        isOpen={Boolean(whatsAppModalOrder)}
        onClose={() => setWhatsAppModalOrder(null)}
        title="Send WhatsApp Dispatch Message"
        subtitle={whatsAppModalOrder ? `${whatsAppModalOrder.studentName} • ${whatsAppModalOrder.mobileNumber || 'No Phone'}` : ''}
        maxWidth="lg"
      >
        {whatsAppModalOrder && (
          <div className="space-y-4 p-1">
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-emerald-950 flex items-center gap-1.5">
                  <MessageSquare size={16} className="text-emerald-600" />
                  <span>Student Dispatch Details</span>
                </span>
                <span className="font-mono font-bold text-slate-700 bg-white px-2 py-0.5 rounded border border-emerald-200">
                  {whatsAppModalOrder.orderCode || '-'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-slate-700 pt-1">
                <div>
                  <span className="text-slate-500 font-semibold block text-[10px]">STUDENT:</span>
                  <span className="font-bold text-slate-900">{whatsAppModalOrder.studentName}</span>
                </div>
                <div>
                  <span className="text-slate-500 font-semibold block text-[10px]">PHONE:</span>
                  <span className="font-mono font-bold text-emerald-800">{whatsAppModalOrder.mobileNumber || 'Not available'}</span>
                </div>
                <div>
                  <span className="text-slate-500 font-semibold block text-[10px]">TRACKING ID:</span>
                  <span className="font-mono font-bold text-red-700">{whatsAppModalOrder.trackingId || '-'}</span>
                </div>
                <div>
                  <span className="text-slate-500 font-semibold block text-[10px]">COURIER:</span>
                  <span className="font-bold text-sky-800">{whatsAppModalOrder.courierName || 'Courier'}</span>
                </div>
              </div>
            </div>

            {/* Message Preview Box */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-1">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Message Preview:</span>
              <p className="font-sans text-slate-800 text-[11.5px] leading-relaxed whitespace-pre-line bg-white p-2.5 rounded-lg border border-slate-200">
                {`नमस्ते ${whatsAppModalOrder.studentName},\n\nआपका FAST स्टडी मटेरियल ऑर्डर डिस्पैच हो गया है!\n\n📦 Order Code: ${whatsAppModalOrder.orderCode || '-'}\n🚚 Courier: ${whatsAppModalOrder.courierName || 'Courier'}\n🔢 Tracking ID: ${whatsAppModalOrder.trackingId || '-'}\n🔗 Tracking Link: ${whatsAppModalOrder.courierTrackingUrl || 'https://www.dtdc.in/'}\n📚 Books: ${whatsAppModalOrder.items.map((i) => i.bookCode).filter(Boolean).join(', ')}\n\nधन्यवाद!\nFAST Careers`}
              </p>
            </div>

            {/* Two WhatsApp Sending Options */}
            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={() => handleSendAutomatedWhatsApp(whatsAppModalOrder)}
                disabled={sendingWhatsAppId === whatsAppModalOrder.id || !whatsAppModalOrder.mobileNumber}
                className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer disabled:opacity-50"
              >
                <Zap size={15} />
                <span>{sendingWhatsAppId === whatsAppModalOrder.id ? 'Sending via Teleobi...' : '1. Send via Automated Webhook (Teleobi)'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenDirectWhatsApp(whatsAppModalOrder)}
                disabled={!whatsAppModalOrder.mobileNumber}
                className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer disabled:opacity-50"
              >
                <MessageSquare size={15} />
                <span>2. Open WhatsApp Web / App (Direct Chat)</span>
              </button>
            </div>

            <div className="border-t border-slate-200 pt-3 flex justify-end">
              <Button variant="secondary" size="sm" onClick={() => setWhatsAppModalOrder(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* ─── Manual Dispatch Admin PIN Modal ─── */}
      <SecurityPinModal
        isOpen={isManualDispatchPinOpen}
        onClose={() => setIsManualDispatchPinOpen(false)}
        onSuccess={handleManualDispatchConfirmed}
        title="Manual Dispatch Verification"
        description={`Enter admin PIN to manually dispatch ${selectedOrderIds.size} selected order(s). All pending books in these orders will be marked as dispatched.`}
      />
      <DispatchReportModal isOpen={isDispatchReportOpen} onClose={() => setIsDispatchReportOpen(false)} />
    </div>
  );
};

export default BarcodeSheetPage;
