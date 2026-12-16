import { Router } from 'express';
import * as orderController from '../controllers/order.controller';
import { authenticate, requireRole } from '../middleware/auth';
import { requireActiveAccess, requirePagePermission } from '../middleware/rbac';
const router = Router();

router.use(authenticate, requireActiveAccess());

router.post('/dispatch-inquiry', requirePagePermission('dispatch_inquiry'), orderController.searchDispatchInquiry);

// Outgoing orders are accessible to both EMPLOYEE and ADMIN
router.get('/outgoing', requireRole('ADMIN', 'EMPLOYEE'), orderController.getOutgoingOrders);

// Barcode sheet — all orders with productCode + bookCodes for print/download (Admin & Employee)
router.get('/barcode-sheet', (req, res, next) => {
  const permissions = ['barcode_sheet_2', 'dispatch_entry', 'outgoing_orders_2'];
  if (typeof req.query.batchId === 'string' && /^[a-f0-9]{24}$/i.test(req.query.batchId)) {
    permissions.push('import_history');
  }
  return requirePagePermission('barcode_sheet', ...permissions)(req, res, next);
}, orderController.getBarcodeSheet);
router.get('/monthly-dispatch-report', requireRole('ADMIN', 'EMPLOYEE'), orderController.getMonthlyDispatchReport);

// No permanent clear-all endpoint. Keep these routes above /:id.
router.get('/recycle-bin', requireRole('ADMIN'), orderController.listRecycledOrders);
router.post('/recycle-bin/:id/restore', requireRole('ADMIN'), orderController.restoreOrder);
router.post('/recycle-bin/move', requireRole('ADMIN'), orderController.deleteOrders);

router.post('/:id/mark-email-sent', requireRole('ADMIN', 'EMPLOYEE'), orderController.markOrderEmailSent);
router.post('/:id/resend-dispatch-email', requirePagePermission('barcode_sheet_2', 'dispatch_inquiry'), orderController.resendDispatchEmail);
router.post('/:id/retry-whatsapp', requireRole('ADMIN', 'EMPLOYEE'), orderController.retryOrderWhatsApp);
router.post('/:id/cancel-dispatch', requireRole('ADMIN', 'EMPLOYEE'), orderController.cancelOrderDispatch);

// Order details and items accessible to both
router.get('/:id', requireRole('ADMIN', 'EMPLOYEE'), orderController.getOrderById);
router.get('/:id/items', requireRole('ADMIN', 'EMPLOYEE'), orderController.getOrderItems);
router.put('/:id', requireRole('ADMIN'), orderController.adminUpdateOrder);

// All orders list requires its assigned page permission
router.get('/', requirePagePermission('all_orders'), orderController.getOrders);

export default router;
