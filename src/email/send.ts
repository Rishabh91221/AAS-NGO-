// Transactional email through the Resend HTTP API. If no key is configured, nothing is sent
// and the caller gets a clear reason, so payments still succeed and the gap is visible in the audit log.
import type { Env } from '../types';

export interface MailAttachment {
  filename: string;
  content: Uint8Array;
  contentType: string;
}

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  attachments?: MailAttachment[];
  /** Stable provider idempotency key for user-triggered transactional messages. */
  idempotencyKey?: string;
}

export interface SendResult {
  sent: boolean;
  reason?: 'not_configured' | 'provider_error';
}

export function base64Bytes(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function sendMail(
  env: Env,
  message: MailMessage,
  fetchImpl: typeof fetch = fetch,
): Promise<SendResult> {
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) return { sent: false, reason: 'not_configured' };

  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      ...(message.idempotencyKey ? { 'Idempotency-Key': message.idempotencyKey } : {}),
    },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [message.to],
      subject: message.subject,
      text: message.text,
      attachments: (message.attachments ?? []).map((a) => ({
        filename: a.filename,
        content: base64Bytes(a.content),
        content_type: a.contentType,
      })),
    }),
  });
  return res.ok ? { sent: true } : { sent: false, reason: 'provider_error' };
}

export function receiptEmail(orgName: string, number: string, donorName: string, verifyUrl: string) {
  return {
    subject: `Your donation receipt ${number}`,
    text: [
      `Dear ${donorName},`,
      '',
      `Thank you for supporting ${orgName}. Your receipt ${number} is attached.`,
      '',
      `You can verify this receipt at: ${verifyUrl}`,
      '',
      'This receipt confirms a donation received. It is not a statutory tax certificate.',
    ].join('\n'),
  };
}
