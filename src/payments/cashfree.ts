// Cashfree adapter. Same PaymentProvider interface as Razorpay, so donation logic does not change.
// Differences handled here: amounts are decimal rupees on the wire, a phone number is required
// on every order, and the webhook signature is base64 HMAC-SHA256 over timestamp + raw body.
import type { Env } from '../types';
import { timingSafeEqual } from '../lib/crypto';
import type { PaymentProvider, ProviderOrder, VerifiedPaymentEvent } from './razorpay';

const API_VERSION = '2025-01-01';

export function cashfreeBase(env: Env): string {
  return env.CASHFREE_ENV === 'production' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg';
}

export function cashfreeMode(env: Env): 'sandbox' | 'production' {
  return env.CASHFREE_ENV === 'production' ? 'production' : 'sandbox';
}

/** Rupees with exactly two decimals, from integer paise. */
export function paiseToRupeeString(paise: number): string {
  return (paise / 100).toFixed(2);
}

/** Base64 HMAC-SHA256, as Cashfree sends it in x-webhook-signature. */
export async function hmacSha256Base64(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  let binary = '';
  for (const b of new Uint8Array(sig)) binary += String.fromCharCode(b);
  return btoa(binary);
}

/** Maps a Cashfree webhook body to our provider-neutral event. Pure: used by the tests too. */
export function parseCashfreeEvent(rawBody: string): VerifiedPaymentEvent | null {
  let body: {
    type?: string;
    data?: {
      order?: { order_id?: string; order_amount?: number };
      payment?: { cf_payment_id?: string | number; payment_amount?: number; payment_status?: string };
    };
  };
  try {
    body = JSON.parse(rawBody);
  } catch {
    return null;
  }
  const order = body.data?.order;
  const payment = body.data?.payment;
  const paymentId = payment?.cf_payment_id !== undefined ? String(payment.cf_payment_id) : null;
  const type =
    body.type === 'PAYMENT_SUCCESS_WEBHOOK' && (!payment?.payment_status || payment.payment_status === 'SUCCESS')
      ? 'payment.captured'
      : body.type === 'PAYMENT_FAILED_WEBHOOK'
        ? 'payment.failed'
        : 'other';
  const amountPaise =
    typeof order?.order_amount === 'number' ? Math.round(order.order_amount * 100) : null;
  return {
    providerEventId: `${body.type ?? 'unknown'}:${paymentId ?? order?.order_id ?? 'none'}`,
    type,
    providerOrderId: order?.order_id ?? null,
    providerPaymentId: paymentId,
    amountPaise,
  };
}

export function cashfreeProvider(env: Env, fetchImpl: typeof fetch = fetch): PaymentProvider {
  return {
    name: 'cashfree',

    async createOrder({ amountPaise, receipt, customer }) {
      if (!env.CASHFREE_CLIENT_ID || !env.CASHFREE_CLIENT_SECRET) throw new Error('cashfree_not_configured');
      // Cashfree rejects orders without a phone number, so the donation form must collect one.
      if (!customer.phone) throw new Error('phone_required');

      const res = await fetchImpl(`${cashfreeBase(env)}/orders`, {
        method: 'POST',
        headers: {
          'x-client-id': env.CASHFREE_CLIENT_ID,
          'x-client-secret': env.CASHFREE_CLIENT_SECRET,
          'x-api-version': API_VERSION,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          order_id: receipt,
          order_amount: Number(paiseToRupeeString(amountPaise)),
          order_currency: 'INR',
          customer_details: {
            customer_id: `donor_${receipt}`.slice(0, 50),
            customer_name: customer.name.slice(0, 120),
            customer_email: customer.email,
            customer_phone: customer.phone,
          },
          order_meta: {
            return_url: `${env.PUBLIC_BASE_URL}/s/en/support?payment=returned`,
            notify_url: `${env.PUBLIC_BASE_URL}/api/webhooks/payments/cashfree`,
          },
        }),
      });
      if (!res.ok) throw new Error(`cashfree_order_failed_${res.status}`);
      const data = (await res.json()) as { order_id?: string; order_amount?: number; payment_session_id?: string };
      if (!data.order_id || !data.payment_session_id) throw new Error('cashfree_order_mismatch');
      if (Math.round((data.order_amount ?? 0) * 100) !== amountPaise) throw new Error('cashfree_order_mismatch');

      const order: ProviderOrder = {
        providerOrderId: data.order_id,
        amountPaise,
        currency: 'INR',
        paymentSessionId: data.payment_session_id,
        checkoutMode: cashfreeMode(env),
      };
      return order;
    },

    async verifyWebhook(rawBody, headers) {
      if (!env.CASHFREE_CLIENT_SECRET) return null;
      const sent = headers.get('x-webhook-signature') ?? '';
      const timestamp = headers.get('x-webhook-timestamp') ?? '';
      if (!sent || !timestamp) return null;
      const expected = await hmacSha256Base64(env.CASHFREE_CLIENT_SECRET, timestamp + rawBody);
      if (!timingSafeEqual(sent, expected)) return null;
      return parseCashfreeEvent(rawBody);
    },
  };
}
