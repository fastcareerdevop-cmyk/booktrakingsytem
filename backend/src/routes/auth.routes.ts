import { Router } from 'express';
import * as authController from '../controllers/auth.controller';
import { authenticate, requireRole } from '../middleware/auth';
import { adminPasswordRateLimiter, authRateLimiter, employeePasswordResetRateLimiter } from '../middleware/rateLimiter';

const router = Router();

router.post('/login', authRateLimiter, authController.login);
router.post('/employee/forgot-password', employeePasswordResetRateLimiter, authController.forgotEmployeePassword);
router.post('/employee/reset-password', employeePasswordResetRateLimiter, authController.resetEmployeePassword);
router.post('/logout', authController.logout);
router.get('/me', authenticate, authController.getMe);
router.post('/change-password', authenticate, authController.changePassword);
router.post('/admin/password', authenticate, requireRole('ADMIN'), adminPasswordRateLimiter, authController.updateAdminPassword);

export default router;
