import type { Env } from '../types';
import type { PaymentProvider } from '../payments/razorpay';
import { processCapturedPayment } from '../payments/capture';
import { alert } from '../lib/alerts';

/**
 * Provider webhook. Order of checks: signature, then the event record, then the business effect.
 * An event we already hold is acknowledged with 200 so the provider stops retrying. If processing fails part way,
 * the event record is removed and the request fails with 500, so the provider's retry is processed rather than
 * dropped as a duplicate.
 */
export async function handleProviderWebhook(
  request: Request,
  env: Env,
  provider: PaymentProvider,
): Promise<Response> {
  const raw = await request.text();
  if (raw.length > 64 * 1024) return new Response('payload too large', { status: 413 });

  const event = await provider.verifyWebhook(raw, request.headers);
  if (!event) return new Response('invalid signature', { status: 401 });

  const eventKey = `${provider.name}:${event.providerEventId}`;
  try {
    await env.DB
      .prepare('INSERT INTO payment_events (provider_event_id, order_id, event_type, payload) VALUES (?, NULL, ?, ?)')
      .bind(eventKey, event.type, raw)
      .run();
  } catch (err) {
    // Only a repeat of a stored event is a duplicate. Any other database error must fail, so the provider retries.
    if (!/UNIQUE constraint failed/.test(String((err as Error).message))) throw err;
    return new Response('duplicate ignored', { status: 200 });
  }

  try {
    if (event.type === 'payment.failed' && event.providerOrderId) {
      await env.DB
        .prepare(`UPDATE donation_orders SET status = 'failed' WHERE provider_ref = ? AND status = 'created'`)
        .bind(event.providerOrderId)
        .run();
    } else {
      await processCapturedPayment(env, event);
    }
  } catch (err) {
    await env.DB.prepare('DELETE FROM payment_events WHERE provider_event_id = ?').bind(eventKey).run();
    await alert(env, 'payment webhook processing failed', `${eventKey}: ${(err as Error).message}`);
    return new Response('processing failed', { status: 500 });
  }
  return new Response('ok', { status: 200 });
}
