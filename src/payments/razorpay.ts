// Razorpay adapter. Business code talks to the PaymentProvider interface only,
// so Cashfree (or another provider) can be added without touching donation logic.
import type { Env } from '../types';
import { hmacSha256Hex, timingSafeEqual } from '../lib/crypto';

export interface ProviderOrder {
  providerOrderId: string;
  amountPaise: number;
  currency: 'INR';
  /** Cashfree: session token the browser checkout needs. Razorpay uses the order id instead. */
  paymentSessionId?: string;
  /** Cashfree: 'sandbox' or 'production', so the browser loads the matching checkout. */
  checkoutMode?: 'sandbox' | 'production';
}

export interface CustomerInput {
  name: string;
  email: string;
  phone?: string;
}

export interface VerifiedPaymentEvent {
  providerEventId: string;
  type: 'payment.captured' | 'payment.failed' | 'other';
  providerOrderId: string | null;
  providerPaymentId: string | null;
  amountPaise: number | null;
}

export interface PaymentProvider {
  readonly name: 'razorpay' | 'cashfree';
  createOrder(input: { amountPaise: number; receipt: string; customer: CustomerInput }): Promise<ProviderOrder>;
  verifyWebhook(rawBody: string, headers: Headers): Promise<VerifiedPaymentEvent | null>;
}

const API_BASE = 'https://api.razorpay.com/v1';

export function razorpayProvider(env: Env, fetchImpl: typeof fetch = fetch): PaymentProvider {
  return {
    name: 'razorpay',

    async createOrder({ amountPaise, receipt }) {
      if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) throw new Error('razorpay_not_configured');
      const auth = btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`);
      const res = await fetchImpl(`${API_BASE}/orders`, {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt }),
      });
      if (!res.ok) throw new Error(`razorpay_order_failed_${res.status}`);
      const data = (await res.json()) as { id?: string; amount?: number; currency?: string };
      if (!data.id || data.amount !== amountPaise) throw new Error('razorpay_order_mismatch');
      return { providerOrderId: data.id, amountPaise, currency: 'INR' };
    },

    async verifyWebhook(rawBody, headers) {
      if (!env.RAZORPAY_WEBHOOK_SECRET) return null;
      const sent = headers.get('X-Razorpay-Signature') ?? '';
      const expected = await hmacSha256Hex(env.RAZORPAY_WEBHOOK_SECRET, rawBody);
      if (!sent || !timingSafeEqual(sent, expected)) return null;

      const body = JSON.parse(rawBody) as {
        event?: string;
        payload?: { payment?: { entity?: { id?: string; order_id?: string; amount?: number } } };
      };
      const entity = body.payload?.payment?.entity;
      const eventId = headers.get('X-Razorpay-Event-Id') ?? `${body.event}:${entity?.id ?? 'none'}`;
      const type =
        body.event === 'payment.captured' ? 'payment.captured'
        : body.event === 'payment.failed' ? 'payment.failed'
        : 'other';

      return {
        providerEventId: eventId,
        type,
        providerOrderId: entity?.order_id ?? null,
        providerPaymentId: entity?.id ?? null,
        amountPaise: typeof entity?.amount === 'number' ? entity.amount : null,
      };
    },
  };
}
