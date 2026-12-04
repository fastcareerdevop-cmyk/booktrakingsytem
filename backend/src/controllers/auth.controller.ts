import { canSendEmployeePasswordReset } from '../services/email.service';
import { requestEmployeePasswordReset, resetEmployeePassword as completeEmployeePasswordReset } from '../services/employeePasswordReset.service';
import { z } from 'zod';
import { Request, Response, NextFunction } from 'express';
import { loginSchema, changePasswordSchema } from '../validators/auth.validator';
import * as authService from '../services/auth.service';
import { successResponse, errorResponse } from '../utils/response';
import { AuthenticatedRequest } from '../middleware/auth';

export async function login(req: Request, res: Response, next: NextFunction) {
  try {
    const validated = loginSchema.parse(req.body);
    const result = await authService.loginUser(validated.email, validated.password);
    return successResponse(res, 'Login successful', result);
  } catch (error) {
    next(error);
  }
}

export async function logout(req: Request, res: Response) {
  return successResponse(res, 'Logged out successfully', null);
}

export async function getMe(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return errorResponse(res, 'Unauthorized', 'UNAUTHORIZED', 401);
    }
    const user = await authService.getCurrentUser(req.user.id);
    return successResponse(res, 'Profile retrieved', user);
  } catch (error) {
    next(error);
  }
}

export async function changePassword(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return errorResponse(res, 'Unauthorized', 'UNAUTHORIZED', 401);
    }
    const validated = changePasswordSchema.parse(req.body);
    const result = await authService.changeUserPassword(
      req.user.id,
      validated.currentPassword,
      validated.newPassword
    );
    return successResponse(res, result.message, null);
  } catch (error) {
    next(error);
  }
}

const newAdminPassword = z.string().min(8).refine((value) => Buffer.byteLength(value, 'utf8') <= 72);
const adminPasswordSchema = z.discriminatedUnion('method', [
  z.object({ method: z.literal('PASSWORD'), currentPassword: z.string().min(1), newPassword: newAdminPassword }),
  z.object({ method: z.literal('PIN'), pin: z.string().regex(/^\d{4}$/), newPassword: newAdminPassword }),
]);

export async function updateAdminPassword(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const input = adminPasswordSchema.parse(req.body);
    const result = input.method === 'PIN'
      ? await authService.resetAdminPasswordWithPin(req.user!.id, input.pin, input.newPassword)
      : await authService.changeUserPassword(req.user!.id, input.currentPassword, input.newPassword);
    return successResponse(res, result.message, null);
  } catch (error) {
    next(error);
  }
}

const resetEmailSchema = z.string().trim().toLowerCase().email().max(254);
const employeeResetRequestSchema = z.object({ email: resetEmailSchema });
const employeeResetSchema = employeeResetRequestSchema.extend({
  code: z.string().trim().regex(/^[a-f0-9]{32}$/i, 'Enter the code from your email.'),
  newPassword: z.string().min(8, 'Use at least 8 characters.').refine(
    value => Buffer.byteLength(value, 'utf8') <= 72, 'Password is too long.'
  ),
});

export function forgotEmployeePassword(req: Request, res: Response, next: NextFunction) {
  try {
    const { email } = employeeResetRequestSchema.parse(req.body);
    if (!canSendEmployeePasswordReset()) {
      return errorResponse(res, 'Password reset email is unavailable. Please contact your administrator.', 'RESET_EMAIL_UNAVAILABLE', 503);
    }
    void requestEmployeePasswordReset(email).catch(() => console.error('Employee password reset request failed.'));
    return successResponse(res, 'If this is an eligible employee account, a reset code will be sent to your email.');
  } catch (error) {
    next(error);
  }
}

export async function resetEmployeePassword(req: Request, res: Response, next: NextFunction) {
  try {
    const { email, code, newPassword } = employeeResetSchema.parse(req.body);
    await completeEmployeePasswordReset(email, code, newPassword);
    return successResponse(res, 'Password reset successfully. Sign in with your new password.');
  } catch (error) {
    next(error);
  }
}
