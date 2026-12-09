import nodemailer from 'nodemailer';
import { Resend } from 'resend';
import { ENV } from '../config/env';
import { dispatchEmailText, type DispatchEmailDetails } from './dispatchEmail.template';

// ─── Resend HTTP REST API client (Port 443 — bypasses all Render SMTP port blocks) ───
const resendClient = ENV.RESEND_API_KEY ? new Resend(ENV.RESEND_API_KEY) : null;

// ─── Nodemailer SMTP transport ───────────────────────────────────────────────────
const hasSmtpConfig = Boolean(ENV.SMTP_HOST && ENV.SMTP_USER && ENV.SMTP_PASS);
function createSmtpTransport() {
  if (!hasSmtpConfig) return null;
  return nodemailer.createTransport({
    host: ENV.SMTP_HOST,
    port: ENV.SMTP_PORT,
    secure: ENV.SMTP_PORT === 465,
    pool: true,
    maxConnections: 3,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
    auth: {
      user: ENV.SMTP_USER,
      pass: ENV.SMTP_PASS,
    },
  });
}

const smtpTransporter = createSmtpTransport();

export async function verifyEmailTransport() {
  if (!ENV.EMAIL_ENABLED) {
    console.info('[EMAIL] Sending is disabled (EMAIL_ENABLED is not true).');
    return;
  }

  if (resendClient) {
    console.info('[EMAIL] Resend HTTP API configured and active (HTTPS port 443).');
  }

  if (smtpTransporter) {
    try {
      await smtpTransporter.verify();
      console.info(`[EMAIL] SMTP transport verified for ${ENV.SMTP_USER}.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[EMAIL] SMTP transport check failed: ${message}`);
    }
  } else if (!resendClient) {
    console.warn('[EMAIL] No transport configured. Set RESEND_API_KEY or SMTP_HOST+SMTP_USER+SMTP_PASS.');
  }
}

export async function sendOrderEmail(
  student: {
    name: string;
    email: string | null;
    trackingId: string;
    orderCode?: string;
  },
  items: Array<{ bookCode: string; bookName: string; requiredQuantity: number; dispatchedQuantity: number }>,
  preferredTransport: 'resend' | 'smtp' = 'resend',
  dispatch?: DispatchEmailDetails,
) {
  if (!student.email) {
    return { sent: false, reason: 'NO_EMAIL' };
  }

  if (!ENV.EMAIL_ENABLED || (!resendClient && !smtpTransporter)) {
    console.warn('[EMAIL] Not sent: EMAIL_ENABLED is false or no transport (Resend/SMTP) configured.');
    return { sent: false, fallback: true, reason: 'NOT_CONFIGURED' };
  }

  if (dispatch) {
    if (!smtpTransporter) return { sent: false, reason: 'SMTP_NOT_CONFIGURED' };
    const info = await smtpTransporter.sendMail({
      from: 'FAST Education <dispatch@fast.edu.in>',
      to: student.email,
      subject: `Your FAST Education books have been dispatched - ${student.trackingId}`,
      text: dispatchEmailText(student.name, student.trackingId, dispatch),
    });
    if (!info.accepted.length) return { sent: false, reason: 'SMTP_REJECTED' };
    return { sent: true, messageId: info.messageId, fallback: false };
  }

  const itemRows = items
    .map(
      (item) => `
        <tr>
          <td style="padding:8px 12px; border:1px solid #e5e7eb;">${item.bookCode}</td>
          <td style="padding:8px 12px; border:1px solid #e5e7eb;">${item.bookName}</td>
          <td style="padding:8px 12px; border:1px solid #e5e7eb; text-align:center;">${item.requiredQuantity}</td>
          <td style="padding:8px 12px; border:1px solid #e5e7eb; text-align:center;">${item.dispatchedQuantity}</td>
        </tr>`
    )
    .join('');

  const subject = `We received your order ${student.orderCode || student.trackingId}`;
  const html = `
    <div style="font-family:Arial,sans-serif; color:#111827; line-height:1.6;">
      <h2 style="margin-bottom:12px;">Hello ${student.name},</h2>
      <p>We have received your order and it is being processed. We will notify you when it has been dispatched.</p>
      <p><strong>Tracking ID:</strong> ${student.trackingId}</p>
      <p><strong>Order Code:</strong> ${student.orderCode || 'N/A'}</p>
      <table style="border-collapse:collapse; width:100%; margin-top:16px;">
        <thead>
          <tr>
            <th style="padding:8px 12px; border:1px solid #e5e7eb; background:#f3f4f6; text-align:left;">Book Code</th>
            <th style="padding:8px 12px; border:1px solid #e5e7eb; background:#f3f4f6; text-align:left;">Book Name</th>
            <th style="padding:8px 12px; border:1px solid #e5e7eb; background:#f3f4f6; text-align:center;">Required</th>
            <th style="padding:8px 12px; border:1px solid #e5e7eb; background:#f3f4f6; text-align:center;">Dispatched so far</th>
          </tr>
        </thead>
        <tbody>${itemRows}</tbody>
      </table>
      <p style="margin-top:18px;">Thank you.</p>
    </div>
  `;
  const text = `Hello ${student.name},\n\nWe have received your order ${student.orderCode || student.trackingId} and it is being processed.\nTracking ID: ${student.trackingId}\n\nItems:\n${items
    .map((item) => `${item.bookCode} - ${item.bookName} (${item.requiredQuantity} required, ${item.dispatchedQuantity} dispatched)`)
    .join('\n')}`;

  if (resendClient && (preferredTransport === 'resend' || !smtpTransporter)) {
    const from = ENV.SMTP_FROM && !ENV.SMTP_FROM.includes('fastdispatch.in') && !ENV.SMTP_FROM.includes('AAPKI')
      ? ENV.SMTP_FROM
      : 'FAST DISPATCH PRO <onboarding@resend.dev>';

    try {
      const response = await resendClient.emails.send({
        from,
        to: student.email,
        subject,
        html,
        text,
      });

      if (response.error) {
        console.error(`[EMAIL] Resend API rejected message for ${student.email}:`, response.error);
        return { sent: false, reason: response.error.message || 'RESEND_REJECTED' };
      }

      console.info(`[EMAIL] Resend API sent email to ${student.email} (id: ${response.data?.id})`);
      return { sent: true, messageId: response.data?.id, fallback: false };
    } catch (err: any) {
      console.error(`[EMAIL] Resend exception for ${student.email}:`, err);
      return { sent: false, reason: err.message || 'RESEND_EXCEPTION' };
    }
  }

  if (smtpTransporter) {
    const fromAddress = ENV.SMTP_FROM || ENV.SMTP_USER || 'noreply@fastdispatch.in';
    const info = await smtpTransporter.sendMail({
      from: fromAddress,
      to: student.email,
      subject,
      html,
      text,
    });
    if (!info.accepted.length) return { sent: false, reason: 'SMTP_REJECTED' };
    return { sent: true, messageId: info.messageId, fallback: false };
  }

  return { sent: false, reason: 'NO_ACTIVE_TRANSPORT' };
}

export function canSendEmployeePasswordReset() {
  return ENV.EMAIL_ENABLED && Boolean(resendClient || smtpTransporter);
}

export async function sendEmployeePasswordReset(email: string, code: string) {
  const subject = 'Reset your FAST Dispatch employee password';
  const text = `Enter this reset code on the FAST Dispatch login page: ${code}

The code is valid for 15 minutes and can be used once. If you did not request a password reset, ignore this message.`;

  if (resendClient) {
    const result = await resendClient.emails.send({
      from: ENV.SMTP_FROM || 'FAST DISPATCH PRO <onboarding@resend.dev>', to: email, subject, text,
    });
    if (result.error) throw new Error('Reset email was not accepted by Resend.');
    return;
  }
  if (smtpTransporter) {
    const result = await smtpTransporter.sendMail({ from: ENV.SMTP_FROM || ENV.SMTP_USER, to: email, subject, text });
    if (result.accepted.length) return;
  }
  throw new Error('Reset email delivery is unavailable.');
}
