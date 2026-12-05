import { Router } from 'express';
import * as reportController from '../controllers/report.controller';
import { authenticate } from '../middleware/auth';
import { requirePagePermission } from '../middleware/rbac';
const router = Router();

router.use(authenticate);

router.get('/summary', requirePagePermission('reports'), reportController.getSummary);
router.get('/book-summary', requirePagePermission('book_summary'), reportController.getBookSummary);
router.get('/employees', requirePagePermission('reports'), reportController.getEmployeeSummary);
router.get('/export', (req, res, next) => {
  const permission = req.query.type === 'book-summary' ? 'book_summary'
    : req.query.type === 'failed-attempts' ? 'tracking'
    : req.query.type === 'dispatches' || req.query.type === undefined ? 'dispatch_history' : 'reports';
  return requirePagePermission('reports', permission)(req, res, next);
}, reportController.exportReport);

export default router;
