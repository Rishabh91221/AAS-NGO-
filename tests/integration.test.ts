// End-to-end tests through the real Worker app: routes, middleware, database and rendering.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv } from './helpers';
import { base32Decode, hotp } from '../src/security/totp';
import { hmacSha256Hex } from '../src/lib/crypto';

const PASSWORD = 'a-long-test-passphrase-1';
let db: ReturnType<typeof createTestDb>;
let env: Record<string, unknown>;

beforeEach(async () => {
  db = createTestDb();
  env = testEnv(db);
  await seedUser(db, { email: 'admin@aas.test', name: 'Admin Person', password: PASSWORD, roles: ['admin'] });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function req(path: string, init: RequestInit = {}) {
  return app.request(path, init, env as never);
}

function jsonReq(path: string, body: unknown, extra: Record<string, string> = {}) {
  return req(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...extra },
    body: JSON.stringify(body),
  });
}

/**
 * Signs in an admin: first login enrols MFA, then a step-up code opens the sensitive-action window.
 * Returns cookie, CSRF token and the TOTP secret (tests reuse it for later step-ups).
 */
async function signInAdmin(email = 'admin@aas.test', password = PASSWORD): Promise<{ cookie: string; csrf: string; secret: string }> {
  const first = await jsonReq('/api/auth/login', { email, password, turnstileToken: 'x' });
  const { challengeToken } = (await first.json()) as { challengeToken: string };
  expect(first.status).toBe(200);

  const enroll = await jsonReq('/api/auth/mfa/enroll', { challengeToken });
  const { secret } = (await enroll.json()) as { secret: string };
  const code = await hotp(base32Decode(secret), Math.floor(Date.now() / 1000 / 30));
  const confirm = await jsonReq('/api/auth/mfa/enroll/confirm', { challengeToken, code });
  expect(confirm.status).toBe(200);

  const cookie = (confirm.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
  const body = (await confirm.json()) as { csrfToken: string };
  const csrf = body.csrfToken;

  const next = await hotp(base32Decode(secret), Math.floor(Date.now() / 1000 / 30) + 1);
  const stepUp = await jsonReq('/api/auth/step-up', { code: next }, { Cookie: cookie, 'X-CSRF-Token': csrf });
  expect(stepUp.status).toBe(200);
  return { cookie, csrf, secret };
}

describe('authentication and two-factor login', () => {
  it('blocks a password-only login for an admin and requires enrolment first', async () => {
    const res = await jsonReq('/api/auth/login', { email: 'admin@aas.test', password: PASSWORD, turnstileToken: 'x' });
    const body = (await res.json()) as { mfaEnrollmentRequired?: boolean; csrfToken?: string };
    expect(body.mfaEnrollmentRequired).toBe(true);
    expect(body.csrfToken).toBeUndefined();
    expect(res.headers.get('Set-Cookie')).toBeNull();
  });

  it('gives a session only after enrolment, and the session is usable', async () => {
    const { cookie, csrf } = await signInAdmin();
    expect(cookie.startsWith('__Host-aas_session=')).toBe(true);
    expect(csrf.length).toBeGreaterThan(20);

    const me = await req('/api/auth/me', { headers: { Cookie: cookie } });
    expect(me.status).toBe(200);
  });

  it('requires a code on later logins, and refuses a code that was already used', async () => {
    const { secret } = await enrolFor();
    const login1 = await jsonReq('/api/auth/login', { email: 'admin@aas.test', password: PASSWORD, turnstileToken: 'x' });
    const { challengeToken } = (await login1.json()) as { challengeToken: string };
    expect(login1.status).toBe(200);

    // Enrolment used the current 30-second code; a login must use the next one (replay protection).
    const code = await hotp(base32Decode(secret), Math.floor(Date.now() / 1000 / 30) + 1);
    const ok = await jsonReq('/api/auth/mfa/verify', { challengeToken, code });
    expect(ok.status).toBe(200);

    // Same code, new challenge: must be refused (replay protection).
    const login2 = await jsonReq('/api/auth/login', { email: 'admin@aas.test', password: PASSWORD, turnstileToken: 'x' });
    const { challengeToken: second } = (await login2.json()) as { challengeToken: string };
    const replay = await jsonReq('/api/auth/mfa/verify', { challengeToken: second, code });
    expect(replay.status).toBe(401);
  });

  it('refuses a wrong password with the same generic error as an unknown user', async () => {
    const wrong = await jsonReq('/api/auth/login', { email: 'admin@aas.test', password: 'nope-nope-nope', turnstileToken: 'x' });
    const unknown = await jsonReq('/api/auth/login', { email: 'ghost@aas.test', password: 'nope-nope-nope', turnstileToken: 'x' });
    expect(wrong.status).toBe(401);
    expect(await wrong.text()).toBe(await unknown.text());
  });

  it('uses a bounded progressive delay without locking out a user with the right password', async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const wrong = await jsonReq('/api/auth/login', { email: 'admin@aas.test', password: 'wrong-password', turnstileToken: 'x' });
      expect(wrong.status).toBe(401);
    }

    const now = Math.floor(Date.now() / 1000);
    const failed = await db
      .prepare('SELECT failed_logins, locked_until FROM users WHERE email = ?')
      .bind('admin@aas.test')
      .first<{ failed_logins: number; locked_until: number | null }>();
    expect(failed?.failed_logins).toBe(5);
    expect(failed?.locked_until).toBeGreaterThanOrEqual(now - 1);
    expect(failed?.locked_until).toBeLessThanOrEqual(now + 60);

    const correct = await jsonReq('/api/auth/login', { email: 'admin@aas.test', password: PASSWORD, turnstileToken: 'x' });
    expect(correct.status).toBe(200);
    expect((await correct.json() as { mfaEnrollmentRequired?: boolean }).mfaEnrollmentRequired).toBe(true);

    const reset = await db
      .prepare('SELECT failed_logins, locked_until FROM users WHERE email = ?')
      .bind('admin@aas.test')
      .first<{ failed_logins: number; locked_until: number | null }>();
    expect(reset).toEqual({ failed_logins: 0, locked_until: null });
  });

  it('rejects login when Turnstile is not configured for production', async () => {
    env = { ...env, ENVIRONMENT: 'production', TURNSTILE_BYPASS: undefined, TURNSTILE_SECRET_KEY: undefined };
    const res = await jsonReq('/api/auth/login', { email: 'admin@aas.test', password: PASSWORD, turnstileToken: 'x' });
    expect(res.status).toBe(400);
  });
});

async function enrolFor(): Promise<{ secret: string }> {
  const first = await jsonReq('/api/auth/login', { email: 'admin@aas.test', password: PASSWORD, turnstileToken: 'x' });
  const { challengeToken } = (await first.json()) as { challengeToken: string };
  const enroll = await jsonReq('/api/auth/mfa/enroll', { challengeToken });
  const { secret } = (await enroll.json()) as { secret: string };
  const code = await hotp(base32Decode(secret), Math.floor(Date.now() / 1000 / 30));
  await jsonReq('/api/auth/mfa/enroll/confirm', { challengeToken, code });
  return { secret };
}

describe('CMS: draft, publish and public rendering', () => {
  it('publishes a page after review by a second administrator, escapes content, and hides it until published', async () => {
    const author = await signInAdmin();
    const auth = { Cookie: author.cookie, 'X-CSRF-Token': author.csrf };

    const created = await jsonReq(
      '/api/cms/pages',
      { slug: 'about-us', lang: 'en', title: 'About <b>us</b>', body: 'First paragraph.\n\nSecond <script>alert(1)</script>' },
      auth,
    );
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    // Not public yet.
    expect((await req('/s/en/about-us')).status).toBe(404);

    // Send for review. The author cannot approve their own page.
    expect((await jsonReq(`/api/cms/pages/${id}/submit`, {}, auth)).status).toBe(200);
    const selfApprove = await jsonReq(`/api/cms/pages/${id}/publish`, {}, auth);
    expect(selfApprove.status).toBe(409);
    expect(((await selfApprove.json()) as { error: string }).error).toBe('self_approval_not_allowed');

    await seedUser(db, { email: 'approver@aas.test', name: 'Approver', password: PASSWORD, roles: ['admin'] });
    const approver = await signInAdmin('approver@aas.test', PASSWORD);
    const published = await jsonReq(`/api/cms/pages/${id}/publish`, {}, { Cookie: approver.cookie, 'X-CSRF-Token': approver.csrf });
    expect(published.status).toBe(200);

    const page = await req('/s/en/about-us');
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('First paragraph.');
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;b&gt;us&lt;/b&gt;');
    expect(page.headers.get('Content-Security-Policy')).toContain("script-src 'self'");
  });

  it('refuses a state-changing request without the CSRF token', async () => {
    const { cookie } = await signInAdmin();
    const res = await jsonReq('/api/cms/pages', { slug: 'x-page', lang: 'en', title: 'X', body: 'y' }, { Cookie: cookie });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toBe('csrf_failed');
  });

  it('refuses an unauthenticated request', async () => {
    const res = await req('/api/cms/pages');
    expect(res.status).toBe(401);
  });
});

describe('donations and the payment webhook', () => {
  const RAZORPAY_ORDER = 'order_TEST123';

  beforeEach(() => {
    // Stub the Razorpay order API so no network call is made.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { amount: number };
        return new Response(JSON.stringify({ id: RAZORPAY_ORDER, amount: body.amount, currency: 'INR' }), { status: 200 });
      }),
    );
  });

  async function startDonation(amountPaise: number): Promise<{ orderId: string; providerOrderId: string }> {
    const res = await jsonReq('/api/donations/orders', {
      amountPaise,
      designation: 'general',
      name: 'Asha Verma',
      email: 'asha@example.org',
      turnstileToken: 'x',
    });
    expect(res.status).toBe(201);
    return (await res.json()) as { orderId: string; providerOrderId: string };
  }

  async function webhook(body: object, eventId: string) {
    const raw = JSON.stringify(body);
    const sig = await hmacSha256Hex('webhook-secret', raw);
    return req('/api/webhooks/payments/razorpay', {
      method: 'POST',
      headers: { 'X-Razorpay-Signature': sig, 'X-Razorpay-Event-Id': eventId, 'Content-Type': 'application/json' },
      body: raw,
    });
  }

  const captured = (orderId: string, amount: number) => ({
    event: 'payment.captured',
    payload: { payment: { entity: { id: 'pay_1', order_id: orderId, amount } } },
  });

  it('records a captured payment once, posts the books, and issues one receipt', async () => {
    const order = await startDonation(50000);
    expect(order.providerOrderId).toBe(RAZORPAY_ORDER);

    expect((await webhook(captured(RAZORPAY_ORDER, 50000), 'evt_1')).status).toBe(200);
    // Provider retries the same event: acknowledged, nothing changes.
    expect((await webhook(captured(RAZORPAY_ORDER, 50000), 'evt_1')).status).toBe(200);
    // A different event for the same order: still nothing changes.
    expect((await webhook(captured(RAZORPAY_ORDER, 50000), 'evt_2')).status).toBe(200);

    const status = db.raw.prepare('SELECT status FROM donation_orders WHERE id = ?').get(order.orderId) as { status: string };
    expect(status.status).toBe('paid');
    expect((db.raw.prepare('SELECT COUNT(*) AS n FROM journal_entries').get() as { n: number }).n).toBe(1);
    expect((db.raw.prepare('SELECT COUNT(*) AS n FROM documents').get() as { n: number }).n).toBe(1);
    expect((db.raw.prepare('SELECT COUNT(*) AS n FROM v_unbalanced_entries').get() as { n: number }).n).toBe(0);
  });

  it('rejects a webhook with a bad signature', async () => {
    await startDonation(50000);
    const raw = JSON.stringify(captured(RAZORPAY_ORDER, 50000));
    const res = await req('/api/webhooks/payments/razorpay', {
      method: 'POST',
      headers: { 'X-Razorpay-Signature': 'deadbeef', 'Content-Type': 'application/json' },
      body: raw,
    });
    expect(res.status).toBe(401);
  });

  it('does not mark an order paid when the amount does not match our record', async () => {
    const order = await startDonation(50000);
    expect((await webhook(captured(RAZORPAY_ORDER, 1), 'evt_bad')).status).toBe(200);
    const status = db.raw.prepare('SELECT status FROM donation_orders WHERE id = ?').get(order.orderId) as { status: string };
    expect(status.status).toBe('created');
    expect((db.raw.prepare('SELECT COUNT(*) AS n FROM journal_entries').get() as { n: number }).n).toBe(0);
  });

  it('refuses an amount outside the allowed range before contacting the provider', async () => {
    const res = await jsonReq('/api/donations/orders', { amountPaise: 50, designation: 'general', name: 'Asha Verma', email: 'a@b.org', turnstileToken: 'x' });
    expect(res.status).toBe(400);
  });
});

describe('public forms', () => {
  it('accepts a membership application and stores it as pending', async () => {
    const body = new URLSearchParams({
      lang: 'en',
      name: 'Ravi Kumar',
      email: 'ravi@example.org',
      membership_type: 'individual',
      consent_listing: 'yes',
      'cf-turnstile-response': 'x',
    });
    const res = await req('/s/forms/membership', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    expect(res.status).toBe(303);
    expect(res.headers.get('Location')).toBe('/s/en/join?ok=1');
    const row = db.raw.prepare('SELECT status, consent_public_listing FROM members').get() as { status: string; consent_public_listing: number };
    expect(row).toEqual({ status: 'pending', consent_public_listing: 1 });
  });

  it('refuses a form without the Turnstile token when verification is enforced', async () => {
    env = { ...env, ENVIRONMENT: 'production', TURNSTILE_BYPASS: undefined, TURNSTILE_SECRET_KEY: undefined };
    const body = new URLSearchParams({ lang: 'en', name: 'Ravi Kumar', email: 'ravi@example.org', message: 'Hello there' });
    const res = await req('/s/forms/contact', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    expect(res.status).toBe(303);
    expect(res.headers.get('Location')).toContain('error=verification_failed');
  });
});

describe('media upload', () => {
  const memoryBucket = () => {
    const store = new Map<string, { body: Uint8Array; type: string }>();
    return {
      async put(key: string, value: Uint8Array, opts: { httpMetadata?: { contentType?: string } }) {
        store.set(key, { body: value, type: opts.httpMetadata?.contentType ?? 'application/octet-stream' });
      },
      async get(key: string) {
        const v = store.get(key);
        return v ? { body: v.body, httpMetadata: { contentType: v.type } } : null;
      },
    };
  };

  it('stores a real JPEG with consent and serves it publicly; refuses a renamed script', async () => {
    env = { ...env, MEDIA: memoryBucket(), SCANNER_URL: 'https://scanner.example.org/scan', SCANNER_TOKEN: 'scanner-token' };
    // The malware scanner is stubbed: this file is clean. Any other outbound call fails the test.
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).startsWith('https://scanner.example.org/')) return Response.json({ status: 'clean' });
      throw new Error(`unexpected network call in test: ${String(input)}`);
    });
    const { cookie, csrf } = await signInAdmin();
    const auth = { Cookie: cookie, 'X-CSRF-Token': csrf };

    // A minimal valid JPEG: start of image, a 16x16 start-of-frame segment, end of image.
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x10, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9]);
    const form = new FormData();
    form.set('file', new File([jpeg], 'photo.jpg', { type: 'image/jpeg' }));
    form.set('altEn', 'Children at the library');
    form.set('consent', 'yes');
    const up = await req('/api/media', { method: 'POST', headers: auth, body: form });
    expect(up.status).toBe(201);
    const { url } = (await up.json()) as { url: string };

    const served = await req(url);
    expect(served.status).toBe(200);
    expect(served.headers.get('Content-Type')).toBe('image/jpeg');

    const evil = new FormData();
    evil.set('file', new File(['<script>alert(1)</script>'], 'photo.jpg', { type: 'image/jpeg' }));
    evil.set('altEn', 'x');
    evil.set('consent', 'yes');
    const refused = await req('/api/media', { method: 'POST', headers: auth, body: evil });
    expect(refused.status).toBe(415);
  });

  it('refuses an upload without recorded consent', async () => {
    env = { ...env, MEDIA: memoryBucket() };
    const { cookie, csrf } = await signInAdmin();
    const form = new FormData();
    form.set('file', new File([new Uint8Array([0xff, 0xd8, 0xff])], 'p.jpg', { type: 'image/jpeg' }));
    form.set('altEn', 'Alt text');
    const res = await req('/api/media', { method: 'POST', headers: { Cookie: cookie, 'X-CSRF-Token': csrf }, body: form });
    expect(res.status).toBe(400);
  });
});

describe('verification page', () => {
  it('shows status for a valid code without exposing the full name', async () => {
    db.raw
      .prepare(
        `INSERT INTO documents (id, type, number, subject_name, amount_paise, verification_code, issued_at)
         VALUES ('d1', 'receipt', 'AAS/2026-27/000001', 'Asha Verma', 50000, 'CODEabc12345', unixepoch())`,
      )
      .run();
    const res = await req('/verify/CODEabc12345');
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain('AAS/2026-27/000001');
    expect(html).toContain('A***');
    expect(html).not.toContain('Asha Verma');
  });

  it('returns not found for an unknown code', async () => {
    const res = await req('/verify/UNKNOWN12345');
    expect(await res.text()).toContain('No document matches');
  });
});

describe('public site', () => {
  it('serves the homepage, sitemap and robots file', async () => {
    expect((await req('/s/en')).status).toBe(200);
    expect((await req('/s/hi')).status).toBe(200);
    expect((await (await req('/sitemap.xml')).text())).toContain('<urlset');
    expect((await (await req('/robots.txt')).text())).toContain('Disallow: /api/');
  });

  it('answers 404 for an unsupported language', async () => {
    expect((await req('/s/fr')).status).toBe(404);
  });

});
