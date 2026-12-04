import { createHash, randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import { User } from '../models';
import { sendEmployeePasswordReset } from './email.service';
import { logAudit } from '../utils/audit';

const tokenHash = (code: string) => createHash('sha256').update(code.toLowerCase()).digest('hex');
const eligibleEmployee = { role: 'EMPLOYEE', isActive: true, deletedAt: null, accessStatus: { $ne: 'RESTRICTED' } } as const;

export async function requestEmployeePasswordReset(email: string) {
  const now = new Date();
  const code = randomBytes(16).toString('hex');
  const passwordResetHash = tokenHash(code);
  const employee = await User.findOneAndUpdate(
    {
      ...eligibleEmployee, email,
      $or: [{ passwordResetRequestedAt: null }, { passwordResetRequestedAt: { $lte: new Date(now.getTime() - 60_000) } }],
    },
    { $set: {
      passwordResetHash,
      passwordResetRequestedAt: now,
      passwordResetExpiresAt: new Date(now.getTime() + 15 * 60_000),
    } }
  ).select('email');

  if (!employee) return;
  try {
    await sendEmployeePasswordReset(employee.email, code);
  } catch {
    await User.updateOne({ _id: employee._id, passwordResetHash }, {
      $unset: { passwordResetHash: 1, passwordResetRequestedAt: 1, passwordResetExpiresAt: 1 },
    });
    console.error('Employee password reset email delivery failed.');
  }
}

export async function resetEmployeePassword(email: string, code: string, newPassword: string) {
  const criteria = {
    ...eligibleEmployee, email,
    passwordResetHash: tokenHash(code),
  };
  const employee = await User.findOne({ ...criteria, passwordResetExpiresAt: { $gt: new Date() } }).select('_id');
  const invalidCode = { statusCode: 400, message: 'Reset code is invalid or expired. Request a new code.', code: 'INVALID_RESET_CODE' };
  if (!employee) throw invalidCode;

  const passwordHash = await bcrypt.hash(newPassword, 10);
  const result = await User.updateOne(
    { ...criteria, _id: employee._id, passwordResetExpiresAt: { $gt: new Date() } },
    {
      $set: { passwordHash },
      $unset: { passwordResetHash: 1, passwordResetExpiresAt: 1, passwordResetRequestedAt: 1 },
      $inc: { sessionVersion: 1 },
    }
  );
  if (!result.modifiedCount) throw invalidCode;

  await logAudit({
    actorUserId: employee._id.toString(),
    action: 'EMPLOYEE_PASSWORD_RESET',
    entityType: 'User',
    entityId: employee._id.toString(),
  });
}
