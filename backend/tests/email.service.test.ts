import { describe, expect, it, vi } from 'vitest';
import { sendOrderEmail } from '../src/services/email.service';

const { sendMail, sendViaResend } = vi.hoisted(() => ({
  sendMail: vi.fn(),
  sendViaResend: vi.fn(),
}));

vi.mock('../src/config/env', () => ({
  ENV: {
    EMAIL_ENABLED: true,
    RESEND_API_KEY: 'test-resend-key',
    SMTP_HOST: 'smtp.example.test',
    SMTP_PORT: 587,
    SMTP_USER: 'dispatch@example.test',
    SMTP_PASS: 'test-smtp-password',
    SMTP_FROM: 'Dispatch <dispatch@example.test>',
  },
}));
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail }) } }));
vi.mock('resend', () => ({ Resend: class { emails = { send: sendViaResend }; } }));

describe('Order emails with preferred SMTP transport', () => {
  const student = { name: 'Test Student', email: 'student@example.test', trackingId: 'TRACK-1', orderCode: 'ORDER-1' };
  const items = [{ bookCode: 'BOOK-1', bookName: 'Practice Book', requiredQuantity: 2, dispatchedQuantity: 0 }];

  it('uses Nodemailer for imports with SMTP configured even when Resend is available', async () => {
    sendMail.mockResolvedValueOnce({ accepted: [student.email], messageId: 'smtp-1' });
    await expect(sendOrderEmail(student, items, 'smtp')).resolves.toMatchObject({ sent: true, messageId: 'smtp-1' });
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({
      to: student.email,
      subject: 'We received your order ORDER-1',
      text: expect.stringContaining('Practice Book'),
    }));
    expect(sendViaResend).not.toHaveBeenCalled();
  });

  it('sends the FAST Education dispatch template from the dispatch mailbox', async () => {
    sendMail.mockResolvedValueOnce({ accepted: [student.email], messageId: 'smtp-2' });
    await expect(sendOrderEmail(student, items, 'smtp', {
      dispatchDate: '08-12-26',
      courierName: 'DTDC',
      courierTrackingUrl: 'https://www.dtdc.in/track/test',
      consignment: 'CA Final AFM Exam Oriented Existing Batch',
    })).resolves.toMatchObject({ sent: true });
    const message = sendMail.mock.lastCall?.[0];
    expect(message).toMatchObject({ from: 'FAST Education <dispatch@fast.edu.in>', to: student.email });
    expect(message.text).toContain('Dear Test Student,');
    expect(message.text).toContain('Tracking Number: TRACK-1');
    expect(message.text).toContain('Dispatch Date: 08-12-26');
    expect(message.text).toContain('Couriered Through: DTDC');
    expect(message.text).toContain('Track Your Package at: https://www.dtdc.in/track/test');
    expect(message.text).toContain('CA Final AFM Exam Oriented Existing Batch');
  });

  it('does not report an SMTP rejection as a successful notification', async () => {
    sendMail.mockResolvedValueOnce({ accepted: [] });
    await expect(sendOrderEmail(student, items, 'smtp')).resolves.toMatchObject({ sent: false, reason: 'SMTP_REJECTED' });
  });
});
