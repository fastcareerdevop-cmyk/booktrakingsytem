import { Router } from 'express';
import { z } from 'zod';
import { authenticate, AuthenticatedRequest } from '../middleware/auth';
import { requirePagePermission } from '../middleware/rbac';
import { centerDispatchInput, centerDispatchMobile, centerDispatchUpdateInput, dispatchFromCenter, getCenterDispatch, listCenterDispatches, updateCenterDispatch } from '../services/centerDispatch.service';
import { successResponse } from '../utils/response';

const router = Router();
router.use(authenticate, requirePagePermission('book_from_center'));

const historyQuery = z.object({
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  bookCode: z.string().trim().max(128).optional(),
});
const mobileQuery = z.string().max(30).pipe(centerDispatchMobile);

router.post('/search/mobile', async (req, res, next) => {
  try {
    const { page, bookCode, mobile } = historyQuery.extend({ mobile: mobileQuery }).parse(req.body);
    res.set('Cache-Control', 'no-store');
    successResponse(res, 'Center dispatch history', await listCenterDispatches(page, bookCode, mobile));
  } catch (error) {
    next(error);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const { page, bookCode, mobile } = historyQuery.extend({ mobile: mobileQuery.optional() }).parse(req.query);
    if (mobile) res.set('Cache-Control', 'no-store');
    successResponse(res, 'Center dispatch history', await listCenterDispatches(page, bookCode, mobile));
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

router.get('/:id', async (req, res, next) => {
  try {
    const id = z.string().min(1).max(128).parse(req.params.id);
    res.set('Cache-Control', 'no-store');
    successResponse(res, 'Center dispatch details', await getCenterDispatch(id));
  } catch (error) {
    next(error);
  }
});

router.put('/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const id = z.string().min(1).max(128).parse(req.params.id);
    const dispatch = await updateCenterDispatch(req.user!.id, id, centerDispatchUpdateInput.parse(req.body));
    successResponse(res, 'Center dispatch updated', dispatch);
  } catch (error) {
    next(error);
  }
});

export default router;
