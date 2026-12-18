import { describe, expect, it } from 'vitest';
import { cashfreeProvider, hmacSha256Base64, parseCashfreeEvent, paiseToRupeeString } from '../src/payments/cashfree';
import { activeProvider } from '../src/payments/index';
import type { Env } from '../src/types';

const SECRET = 'cf-webhook-test-secret';
const baseEnv = {
  CASHFREE_CLIENT_ID: 'id',
  CASHFREE_CLIENT_SECRET: SECRET,
  CASHFREE_ENV: 'sandbox',
  PUBLIC_BASE_URL: 'https://aas.example.org',
} as unknown as Env;

const success = JSON.stringify({
  type: 'PAYMENT_SUCCESS_WEBHOOK',
  data: {
    order: { order_id: 'ord-1', order_amount: 500 },
    payment: { cf_payment_id: 991, payment_amount: 500, payment_status: 'SUCCESS' },
  },
});

describe('Cashfree adapter', () => {
  it('converts paise to decimal rupees without floating-point drift', () => {
    expect(paiseToRupeeString(50000)).toBe('500.00');
    expect(paiseToRupeeString(100)).toBe('1.00');
    expect(paiseToRupeeString(12345)).toBe('123.45');
  });

  it('maps a success webhook to a captured payment with the amount in paise', () => {
    const event = parseCashfreeEvent(success);
    expect(event).toEqual({
      providerEventId: 'PAYMENT_SUCCESS_WEBHOOK:991',
      type: 'payment.captured',
      providerOrderId: 'ord-1',
      providerPaymentId: '991',
      amountPaise: 50000,
    });
  });

  it('treats a failed payment and unknown events correctly', () => {
    const failed = JSON.parse(success);
    failed.type = 'PAYMENT_FAILED_WEBHOOK';
    expect(parseCashfreeEvent(JSON.stringify(failed))?.type).toBe('payment.failed');
    expect(parseCashfreeEvent(JSON.stringify({ type: 'SETTLEMENT_WEBHOOK', data: {} }))?.type).toBe('other');
    expect(parseCashfreeEvent('not json')).toBeNull();
  });

  it('accepts a correctly signed webhook and rejects a forged one', async () => {
    const provider = cashfreeProvider(baseEnv);
    const timestamp = '1767225600000';
    const good = await hmacSha256Base64(SECRET, timestamp + success);
    const ok = await provider.verifyWebhook(success, new Headers({ 'x-webhook-signature': good, 'x-webhook-timestamp': timestamp }));
    expect(ok?.type).toBe('payment.captured');

    const forged = await provider.verifyWebhook(success, new Headers({ 'x-webhook-signature': 'AAAA', 'x-webhook-timestamp': timestamp }));
    expect(forged).toBeNull();

    // A signature made for a different timestamp must not verify (prevents replaying a body with a new time).
    const replayed = await provider.verifyWebhook(success, new Headers({ 'x-webhook-signature': good, 'x-webhook-timestamp': '1' }));
    expect(replayed).toBeNull();
  });

  it('creates an order with rupee amounts, the phone number and our notify URL', async () => {
    let sent: { url: string; init: RequestInit } | null = null;
    const fakeFetch = (async (url: string, init: RequestInit) => {
      sent = { url, init };
      return new Response(JSON.stringify({ order_id: 'ord-1', order_amount: 500, payment_session_id: 'session_abc' }), { status: 200 });
    }) as unknown as typeof fetch;

    const order = await cashfreeProvider(baseEnv, fakeFetch).createOrder({
      amountPaise: 50000,
      receipt: 'ord-1',
      customer: { name: 'Asha', email: 'asha@example.org', phone: '9876543210' },
    });
    expect(order).toMatchObject({ providerOrderId: 'ord-1', paymentSessionId: 'session_abc', checkoutMode: 'sandbox' });
    expect(sent!.url).toBe('https://sandbox.cashfree.com/pg/orders');
    const body = JSON.parse(String(sent!.init.body));
    expect(body.order_amount).toBe(500);
    expect(body.customer_details.customer_phone).toBe('9876543210');
    expect(body.order_meta.notify_url).toBe('https://aas.example.org/api/webhooks/payments/cashfree');
  });

  it('refuses to create an order without a phone number', async () => {
    const provider = cashfreeProvider(baseEnv, (async () => new Response('{}')) as unknown as typeof fetch);
    await expect(
      provider.createOrder({ amountPaise: 100, receipt: 'x', customer: { name: 'A', email: 'a@b.in' } }),
    ).rejects.toThrow('phone_required');
  });

  it('selects the gateway from configuration', () => {
    expect(activeProvider({ ...baseEnv, PAYMENT_PROVIDER: 'cashfree' } as Env).name).toBe('cashfree');
    expect(activeProvider({ ...baseEnv } as Env).name).toBe('razorpay');
  });
});
