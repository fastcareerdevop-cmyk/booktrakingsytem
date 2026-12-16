import { describe, expect, it, vi } from 'vitest';
import { dispatchEmailHtml } from '../src/services/dispatchEmail.template';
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

describe('Dispatch emails via Resend', () => {
  const student = { name: 'Test Student', email: 'student@example.test', trackingId: 'TRACK-1', orderCode: 'ORDER-1' };
  const items = [{ bookCode: 'BOOK-1', bookName: 'Practice Book', requiredQuantity: 2, dispatchedQuantity: 0 }];

  it('sends the FAST Education dispatch template from the dispatch mailbox', async () => {
    sendViaResend.mockResolvedValueOnce({ data: { id: 'resend-1' }, error: null });
    await expect(sendOrderEmail(student, items, {
      dispatchDate: '08-12-26',
      courierName: 'DTDC',
      courierTrackingUrl: 'https://www.dtdc.in/track/test',
      consignment: 'CA Final AFM Exam Oriented Existing Batch',
    })).resolves.toMatchObject({ sent: true, messageId: 'resend-1' });
    expect(sendMail).not.toHaveBeenCalled();
    const message = sendViaResend.mock.lastCall?.[0];
    expect(message).toMatchObject({
      from: 'FAST Education <dispatch@fast.edu.in>',
      to: student.email,
      subject: 'Fwd: Tracking Details from FAST Education- Do Not Reply',
    });
    expect(message.text).toContain('Dear Test Student,');
    expect(message.text).toContain('Tracking Number: TRACK-1');
    expect(message.text).toContain('Dispatch Date: 08-12-26');
    expect(message.text).toContain('Couriered Through: DTDC');
    expect(message.text).toContain('Track Your Package at: https://www.dtdc.in/track/test');
    expect(message.text).toContain('CA Final AFM Exam Oriented Existing Batch');
    expect(message.html).toContain('<strong>Dispatch Details:</strong>');
    expect(message.html).toContain('href="https://www.dtdc.in/track/test"');
    expect(message.html).toContain('Dispatch Team');
    expect(message.html).toContain('cid:fast-round-logo');
    expect(message.html).toContain('cid:fast-logo');
    expect(message.html).toContain('/dispatch-email/whatsapp.png');
    expect(message.html).not.toContain('Doubt Solving');
    expect(message.html).not.toContain('elearn.fast.edu.in');
    expect(message.attachments).toEqual(expect.arrayContaining([
      expect.objectContaining({ filename: 'fast_round_logo.png', contentId: 'fast-round-logo' }),
      expect.objectContaining({ filename: 'fast_logo.png', contentId: 'fast-logo' }),
    ]));
  });

  it('escapes Excel values and only links HTTP or HTTPS tracking URLs', () => {
    const html = dispatchEmailHtml('<Student>', 'ID&1', {
      consignment: '<Course>', dispatchDate: '08-12-26',
      courierName: 'A & B', courierTrackingUrl: 'javascript:alert(1)',
    });
    expect(html).toContain('Dear &lt;Student&gt;,');
    expect(html).toContain('Tracking Number: ID&amp;1');
    expect(html).toContain('Books of &lt;Course&gt;');
    expect(html).toContain('Couriered Through: A &amp; B');
    expect(html).not.toContain('href="javascript:');
  });

  it('reports a sender-domain verification error and does not retry via SMTP', async () => {
    sendViaResend.mockResolvedValueOnce({ data: null, error: { message: 'The fast.edu.in domain is not verified.' } });
    await expect(sendOrderEmail(student, items, {
      dispatchDate: '08-12-26', courierName: 'DTDC',
      courierTrackingUrl: 'https://www.dtdc.in/track/test', consignment: 'Practice Book',
    })).resolves.toMatchObject({ sent: false, reason: 'The fast.edu.in domain is not verified.' });
    expect(sendMail).not.toHaveBeenCalled();
  });
});
