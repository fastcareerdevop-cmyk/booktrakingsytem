import { Router } from 'express';
import * as auditController from '../controllers/audit.controller';
import { authenticate } from '../middleware/auth';
import { requirePagePermission } from '../middleware/rbac';
const router = Router();

router.use(authenticate, requirePagePermission('audit_logs'));

router.get('/', auditController.getAuditLogs);

export default router;
