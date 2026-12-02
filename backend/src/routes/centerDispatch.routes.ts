import { Router } from 'express';
import { z } from 'zod';
import { authenticate, AuthenticatedRequest, requireRole } from '../middleware/auth';
import { requireActiveAccess } from '../middleware/rbac';
import { centerDispatchInput, dispatchFromCenter, listCenterDispatches } from '../services/centerDispatch.service';
import { successResponse } from '../utils/response';

const router = Router();
router.use(authenticate, requireActiveAccess(), requireRole('ADMIN'));

router.get('/', async (req, res, next) => {
  try {
    const { page, bookCode } = z.object({
      page: z.coerce.number().int().min(1).max(1000000).default(1),
      bookCode: z.string().trim().max(128).optional(),
    }).parse(req.query);
    successResponse(res, 'Center dispatch history', await listCenterDispatches(page, bookCode));
  } catch (error) {
    next(error);
  }
});

router.post('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const dispatch = await dispatchFromCenter(req.user!.id, centerDispatchInput.parse(req.body));
    successResponse(res, 'Books dispatched from center', { id: dispatch.id, books: dispatch.books }, 201);
  } catch (error) {
    next(error);
  }
});

export default router;
