import { Router } from 'express';
import multer from 'multer';
import * as importController from '../controllers/import.controller';
import { authenticate } from '../middleware/auth';
import { requirePagePermission } from '../middleware/rbac';
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
  fileFilter: (req, file, cb) => {
    const allowed = [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'text/csv',
      'application/csv',
    ];
    if (allowed.includes(file.mimetype) || file.originalname.match(/\.(xlsx|xls|csv)$/i)) {
      cb(null, true);
    } else {
      cb(new Error('Only Excel (.xlsx, .xls) and CSV (.csv) files are permitted'));
    }
  },
});

const router = Router();

router.use(authenticate);

router.post('/preview', requirePagePermission('import_excel'), upload.single('file'), importController.previewImport);
router.post('/download-invalid', requirePagePermission('import_excel'), importController.downloadInvalidRows);
router.post('/confirm', requirePagePermission('import_excel'), importController.confirmImport);
router.get('/', requirePagePermission('import_history'), importController.listImports);
router.get('/:id', requirePagePermission('import_history'), importController.getImportById);
router.get('/:id/errors', requirePagePermission('import_history'), importController.getImportErrors);

export default router;
