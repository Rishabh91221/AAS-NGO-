// What happens when the provider confirms money has arrived.
// Every step is safe to repeat. A webhook can arrive twice, or be retried after a failure part way through,
// so each step either records its own completion (the order status, the journal entry keyed to the order,
// and the receipt linked to the order) or is skipped when that record already exists.
import type { Env } from '../types';
import { randomToken } from '../lib/crypto';
import { logAudit } from '../audit';
import { postJournal } from '../accounting/journal';
import { issueReceipt } from '../documents/receipt';
import type { VerifiedPaymentEvent } from './razorpay';
import { receiptEmail, sendMail } from '../email/send';
import { bumpMetric } from '../analytics/metrics';

export type CaptureOutcome = 'paid_now' | 'already_paid' | 'unknown_order' | 'amount_mismatch' | 'ignored';

interface OrderRow {
  id: string;
  amount_paise: number;
  designation: string;
  status: string;
  provider_ref: string | null;
  donor_name: string | null;
  donor_email: string | null;
}

/**
 * Books a paid order: the income journal entry, then the receipt. Re-running this changes nothing that is already
 * recorded. The journal is keyed to the order, and a receipt is issued only when none exists for the order.
 */
async function bookPayment(env: Env, order: OrderRow, now: Date): Promise<{ receiptIssued: boolean; emailOutcome: string }> {
  // Money in: the gateway owes us the amount, and the donation is income. Restricted gifts go to restricted funds.
  const restricted = order.designation !== 'general';
  await postJournal(env.DB, {
    date: now.toISOString().slice(0, 10),
    description: `Donation received (order ${order.id})`,
    sourceType: 'donation_order',
    sourceId: order.id,
    postedBy: null,
    lines: [
      { account: '1020', debitPaise: order.amount_paise },
      { account: restricted ? '4100' : '4000', creditPaise: order.amount_paise },
    ],
  });

  const existing = await env.DB
    .prepare(`SELECT id FROM documents WHERE type = 'receipt' AND related_type = 'donation_order' AND related_id = ?`)
    .bind(order.id)
    .first();
  if (existing) return { receiptIssued: false, emailOutcome: 'already_issued' };

  const receipt = await issueReceipt(env, {
    orderId: order.id,
    donorName: order.donor_name ?? 'Donor',
    amountPaise: order.amount_paise,
    designation: order.designation,
    paidAt: now,
    orgName: env.ORG_NAME,
    regNumber: env.ORG_REG_NUMBER,
    baseUrl: env.PUBLIC_BASE_URL,
  });

  // The receipt email is best effort: a mail failure must not undo or block a payment.
  let emailOutcome = 'no_email_address';
  if (order.donor_email) {
    try {
      const msg = receiptEmail(env.ORG_NAME, receipt.number, order.donor_name ?? 'Donor', `${env.PUBLIC_BASE_URL}/verify/${receipt.verificationCode}`);
      const result = await sendMail(env, {
        to: order.donor_email,
        subject: msg.subject,
        text: msg.text,
        attachments: [{ filename: `${receipt.number.replace(/\//g, '-')}.pdf`, content: receipt.pdf, contentType: 'application/pdf' }],
      });
      emailOutcome = result.sent ? 'sent' : (result.reason ?? 'failed');
    } catch {
      emailOutcome = 'provider_error';
    }
  }
  return { receiptIssued: true, emailOutcome };
}

export async function processCapturedPayment(
  env: Env,
  event: VerifiedPaymentEvent,
  now: Date = new Date(),
): Promise<CaptureOutcome> {
  if (event.type !== 'payment.captured' || !event.providerOrderId) return 'ignored';

  const order = await env.DB
    .prepare(
      `SELECT o.id, o.amount_paise, o.designation, o.status, o.provider_ref,
              d.name AS donor_name, d.email AS donor_email
         FROM donation_orders o LEFT JOIN donors d ON d.id = o.donor_id
        WHERE o.provider_ref = ?`,
    )
    .bind(event.providerOrderId)
    .first<OrderRow>();

  if (!order) return 'unknown_order';

  // Already paid: finish any booking an earlier attempt did not complete. Otherwise a repeat changes nothing.
  if (order.status === 'paid') {
    await bookPayment(env, order, now);
    return 'already_paid';
  }

  // Never trust the amount from a callback without comparing it to our own record.
  if (event.amountPaise !== order.amount_paise) {
    await logAudit(env.DB, {
      actorId: null,
      action: 'payment.amount_mismatch',
      entity: 'donation_order',
      entityId: order.id,
      detail: { expected: order.amount_paise, received: event.amountPaise },
    });
    return 'amount_mismatch';
  }

  // Conditional update: only one writer moves the order to paid. A payment that succeeds after an earlier
  // failed attempt also counts, because the money has arrived. Captured money must never go unbooked.
  const claimed = await env.DB
    .prepare(
      `UPDATE donation_orders SET status = 'paid', paid_at = ?
        WHERE id = ? AND status IN ('created', 'failed')`,
    )
    .bind(Math.floor(now.getTime() / 1000), order.id)
    .run();
  if (!claimed.meta.changes) return 'already_paid';

  const booked = await bookPayment(env, order, now);
  try {
    await bumpMetric(env.DB, 'donations.paid', now);
  } catch {
    // Analytics must never fail a payment.
  }

  await logAudit(env.DB, {
    actorId: null,
    action: 'payment.captured',
    entity: 'donation_order',
    entityId: order.id,
    detail: { ref: randomToken(6), receiptEmail: booked.emailOutcome },
  });
  return 'paid_now';
}
