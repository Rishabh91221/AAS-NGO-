import { Hono } from 'hono';
import type { AppEnv, Env } from '../types';
import { randomToken } from '../lib/crypto';
import { isValidEmail, isValidName, isValidDesignation, isValidPhone, clampText } from '../lib/validate';
import { verifyTurnstile } from '../security/turnstile';
import { clientIp, rateLimit } from '../security/ratelimit';
import { requirePermission, requireSession } from '../security/session';
import { requireCsrf } from '../security/csrf';
import type { PaymentProvider } from '../payments/razorpay';
import { activeProvider } from '../payments/index';

const MIN_PAISE = 100; // Rs 1
const MAX_PAISE = 100_000_000; // Rs 10,00,000 per gift online (matches the database check)

export function createDonationRoutes(
  providerFor: (env: Env) => PaymentProvider = (env) => activeProvider(env),
) {
  const routes = new Hono<AppEnv>();

  /**
   * Public: start a donation. Returns what the Razorpay Checkout script needs.
   * Turnstile and a rate limit stop scripted order floods.
   */
  routes.post('/orders', async (c) => {
    const env = c.env;
    const ip = clientIp(c.req.raw);
    const limit = await rateLimit(env.KV, 'donate', ip, 10, 10 * 60);
    if (!limit.allowed) return c.json({ error: 'rate_limited' }, 429, { 'Retry-After': String(limit.retryAfterSeconds) });

    const body = await c.req.json<Record<string, unknown>>().catch(() => null);
    const turnstile = await verifyTurnstile(env, str(body?.turnstileToken), ip);
    if (!turnstile.ok) return c.json({ error: 'verification_failed' }, 400);

    const amount = Number(body?.amountPaise);
    if (!Number.isInteger(amount) || amount < MIN_PAISE || amount > MAX_PAISE) {
      return c.json({ error: 'invalid_amount' }, 400);
    }
    const name = clampText(str(body?.name), 120);
    const email = str(body?.email).trim().toLowerCase();
    const designation = str(body?.designation) || 'general';
    if (!isValidName(name)) return c.json({ error: 'invalid_name' }, 400);
    if (!isValidEmail(email)) return c.json({ error: 'invalid_email' }, 400);
    if (!isValidDesignation(designation)) return c.json({ error: 'invalid_designation' }, 400);
    const phone = str(body?.phone).trim();
    if (phone && !isValidPhone(phone)) return c.json({ error: 'invalid_phone' }, 400);

    const provider = providerFor(env);
    // Cashfree needs a phone number on every order; Razorpay does not.
    if (provider.name === 'cashfree' && !phone) return c.json({ error: 'phone_required' }, 400);

    // Donor record: one per email address.
    const donorId = await upsertDonor(env.DB, name, email);
    const orderId = randomToken(12);
    await env.DB
      .prepare(
        `INSERT INTO donation_orders (id, amount_paise, designation, provider, donor_id, donor_email_snapshot)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(orderId, amount, designation, provider.name, donorId, email)
      .run();

    try {
      const order = await provider.createOrder({
        amountPaise: amount,
        receipt: orderId,
        customer: { name, email, phone: phone || undefined },
      });
      await env.DB
        .prepare('UPDATE donation_orders SET provider_ref = ? WHERE id = ?')
        .bind(order.providerOrderId, orderId)
        .run();
      return c.json(
        {
          orderId,
          provider: provider.name,
          providerOrderId: order.providerOrderId,
          keyId: env.RAZORPAY_KEY_ID,
          paymentSessionId: order.paymentSessionId,
          checkoutMode: order.checkoutMode,
          amountPaise: amount,
          currency: 'INR',
          name: env.ORG_NAME,
          prefill: { name, email },
        },
        201,
      );
    } catch {
      await env.DB.prepare(`UPDATE donation_orders SET status = 'failed' WHERE id = ?`).bind(orderId).run();
      return c.json({ error: 'payment_unavailable' }, 502);
    }
  });

  /** Staff: donation list (read only). */
  routes.get('/orders', requireSession, requirePermission('donations.read'), requireCsrf, async (c) => {
    const rows = await c.env.DB
      .prepare(
        `SELECT o.id, o.amount_paise, o.designation, o.status, o.provider, o.created_at, o.paid_at,
                d.name AS donor_name, d.email AS donor_email
           FROM donation_orders o LEFT JOIN donors d ON d.id = o.donor_id
          ORDER BY o.created_at DESC LIMIT 200`,
      )
      .all();
    return c.json({ orders: rows.results });
  });

  return routes;
}

export const donationRoutes = createDonationRoutes();

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

async function upsertDonor(db: D1Database, name: string, email: string): Promise<string> {
  const existing = await db
    .prepare('SELECT id FROM donors WHERE email = ?')
    .bind(email)
    .first<{ id: string }>();
  // The name on a donor record is never changed by a later donation: anyone can submit any email address,
  // and a receipt must not be rewritten by a stranger. A donor who wants a change contacts the office.
  if (existing) return existing.id;
  const id = randomToken(12);
  await db.prepare('INSERT INTO donors (id, name, email) VALUES (?, ?, ?)').bind(id, name, email).run();
  return id;
}
