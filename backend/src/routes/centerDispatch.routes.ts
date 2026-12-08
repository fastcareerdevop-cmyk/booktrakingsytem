import { Router } from 'express';
import { z } from 'zod';
import { authenticate, AuthenticatedRequest, requireRole } from '../middleware/auth';
import { requirePagePermission } from '../middleware/rbac';
import { centerDispatchInput, centerDispatchUpdateInput, dispatchFromCenter, getCenterDispatch, listCenterDispatches, updateCenterDispatch } from '../services/centerDispatch.service';
import { successResponse } from '../utils/response';

const router = Router();
router.use(authenticate, requirePagePermission('book_from_center'));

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

router.get('/:id', requireRole('ADMIN'), async (req, res, next) => {
  try {
    const id = z.string().min(1).max(128).parse(req.params.id);
    res.set('Cache-Control', 'no-store');
    successResponse(res, 'Center dispatch details', await getCenterDispatch(id));
  } catch (error) {
    next(error);
  }
});

router.put('/:id', requireRole('ADMIN'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const id = z.string().min(1).max(128).parse(req.params.id);
    const dispatch = await updateCenterDispatch(req.user!.id, id, centerDispatchUpdateInput.parse(req.body));
    successResponse(res, 'Center dispatch updated', dispatch);
  } catch (error) {
    next(error);
  }
});

export default router;
