// Tests for the open items in docs/BUG-REPORT.md that had no test, plus structured data.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/index';
import { createTestDb, testEnv } from './helpers';
import { layout, jsonLd } from '../src/site/layout';
import { processCampaigns } from '../src/campaigns/process';
import { hmacSha256Hex } from '../src/lib/crypto';
import { defaultSiteConfig } from '../src/site/config';

let db: ReturnType<typeof createTestDb>;
let env: Record<string, unknown>;

beforeEach(() => {
  db = createTestDb();
  env = testEnv(db);
  // Stub the Razorpay order API so no network call is made.
  let n = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { amount: number };
      n += 1; // each order gets its own provider id, as the real gateway does
      return new Response(JSON.stringify({ id: `order_${n}`, amount: body.amount, currency: 'INR' }), { status: 200 });
    }),
  );
});

async function order(name: string, email: string) {
  return app.request(
    '/api/donations/orders',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amountPaise: 50000, designation: 'general', name, email, turnstileToken: 'x' }),
    },
    env as never,
  );
}

describe('donor records (bug 4)', () => {
  it('keeps the name on the donor record when a later donation uses the same email with another name', async () => {
    expect((await order('Asha Verma', 'asha@example.org')).status).toBe(201);
    expect((await order('Someone Else', 'asha@example.org')).status).toBe(201);

    const rows = db.raw.prepare('SELECT name FROM donors WHERE email = ?').all('asha@example.org') as { name: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]?.name).toBe('Asha Verma');
  });
});

describe('campaign sending (bug 5)', () => {
  function seedCampaign(leasedEmail: string, freshEmail: string) {
    db.raw.exec(`
      INSERT INTO users (id, email, name, password_hash) VALUES ('u1', 'ed@aas.test', 'Ed', 'x');
      INSERT INTO email_templates (id, template_key, lang, subject, body, review_status)
        VALUES ('t1', 'thanks', 'en', 'Thank you', 'Dear {{name}}', 'approved');
      INSERT INTO campaigns (id, name, template_id, basis, basis_note, review_status, run_status, started_at)
        VALUES ('c1', 'Thanks', 't1', 'service', 'Service message', 'approved', 'sending', unixepoch());
    `);
    // A recipient another run has just claimed (sending, attempted moments ago) and a fresh one.
    db.raw
      .prepare(`INSERT INTO campaign_recipients (id, campaign_id, email, name, unsubscribe_token, status, send_state, attempted_at)
                VALUES ('r1', 'c1', ?, 'Leased', 'tok1', 'pending', 'sending', unixepoch())`)
      .run(leasedEmail);
    db.raw
      .prepare(`INSERT INTO campaign_recipients (id, campaign_id, email, name, unsubscribe_token, status)
                VALUES ('r2', 'c1', ?, 'Fresh', 'tok2', 'pending')`)
      .run(freshEmail);
  }

  it('sends each recipient once when two runs start at the same moment with no pre-set claim', async () => {
    db.raw.exec(`
      INSERT INTO users (id, email, name, password_hash) VALUES ('u1', 'ed@aas.test', 'Ed', 'x');
      INSERT INTO email_templates (id, template_key, lang, subject, body, review_status)
        VALUES ('t1', 'thanks', 'en', 'Thank you', 'Dear {{name}}', 'approved');
      INSERT INTO campaigns (id, name, template_id, basis, basis_note, review_status, run_status, started_at)
        VALUES ('c1', 'Thanks', 't1', 'service', 'Service message', 'approved', 'sending', unixepoch());
    `);
    for (let i = 1; i <= 6; i++) {
      db.raw
        .prepare(`INSERT INTO campaign_recipients (id, campaign_id, email, name, unsubscribe_token) VALUES (?, 'c1', ?, 'P', ?)`)
        .run(`r${i}`, `p${i}@example.org`, `t${i}`);
    }
    await Promise.all([processCampaigns(env as never, 10), processCampaigns(env as never, 10)]);

    const rows = db.raw.prepare(`SELECT recipient, COUNT(*) AS n FROM notifications GROUP BY recipient`).all() as { recipient: string; n: number }[];
    expect(rows).toHaveLength(6);
    expect(rows.every((r) => r.n === 1)).toBe(true);
  });

  it('does not resend a claim whose run stopped before recording the outcome; it is marked for staff', async () => {
    seedCampaign('stale@example.org', 'fresh@example.org');
    // The claim was made an hour ago and never completed.
    db.raw.prepare(`UPDATE campaign_recipients SET attempted_at = unixepoch() - 3600 WHERE id = 'r1'`).run();
    await processCampaigns(env as never, 10);

    const contacted = (db.raw.prepare('SELECT recipient FROM notifications').all() as { recipient: string }[]).map((r) => r.recipient);
    expect(contacted).not.toContain('stale@example.org');
    const stale = db.raw.prepare(`SELECT status, reason FROM campaign_recipients WHERE id = 'r1'`).get() as { status: string; reason: string };
    expect(stale).toEqual({ status: 'failed', reason: 'outcome_unknown' });
  });

  it('does not contact a recipient that an overlapping run has claimed', async () => {
    seedCampaign('leased@example.org', 'fresh@example.org');
    await processCampaigns(env as never, 10);

    const contacted = (db.raw.prepare('SELECT recipient FROM notifications').all() as { recipient: string }[]).map((r) => r.recipient);
    expect(contacted).not.toContain('leased@example.org');
    expect(contacted).toContain('fresh@example.org');

    const claimed = db.raw.prepare(`SELECT status FROM campaign_recipients WHERE id = 'r1'`).get() as { status: string };
    expect(claimed.status).toBe('pending');
  });
});

describe('structured data (SEO)', () => {
  it('emits Organization JSON-LD in the page head with the published name and language', async () => {
    const site = defaultSiteConfig({ ORG_NAME: 'AAS' } as never);
    const html = await layout({
      env: { ORG_NAME: 'AAS', ORG_REG_NUMBER: 'TEST-REG-001', PUBLIC_BASE_URL: 'https://aas.example.org' } as never,
      lang: 'en',
      title: 'Home',
      path: '',
      body: '<p>x</p>',
      site,
    });
    const match = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s);
    expect(match).not.toBeNull();
    const data = JSON.parse(match![1]!) as Record<string, unknown>;
    expect(data['@type']).toBe('NGO');
    expect(data['url']).toBe('https://aas.example.org');
    expect(data['inLanguage']).toBe('en');
  });

  it('cannot be broken out of by a hostile value', () => {
    const out = jsonLd({ name: '</script><script>alert(1)</script>' });
    expect(out.match(/<\/script>/g)).toHaveLength(1);
    expect(out).not.toContain('<script>alert');
  });
});

describe('payment captured after a failed order (bug 3)', () => {
  it('books a payment that arrives after its order was marked failed', async () => {
    const res = await app.request(
      '/api/donations/orders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountPaise: 50000, designation: 'general', name: 'Asha Verma', email: 'asha@example.org', turnstileToken: 'x' }),
      },
      env as never,
    );
    expect(res.status).toBe(201);
    const { orderId } = (await res.json()) as { orderId: string };
    // Our side marked the attempt failed (for example, after a timeout), but the gateway then captured it.
    db.raw.prepare(`UPDATE donation_orders SET status = 'failed' WHERE id = ?`).run(orderId);

    const body = { event: 'payment.captured', payload: { payment: { entity: { id: 'pay_9', order_id: 'order_1', amount: 50000 } } } };
    const raw = JSON.stringify(body);
    const sig = await hmacSha256Hex('webhook-secret', raw);
    const hook = await app.request(
      '/api/webhooks/payments/razorpay',
      { method: 'POST', headers: { 'X-Razorpay-Signature': sig, 'X-Razorpay-Event-Id': 'evt_bug3', 'Content-Type': 'application/json' }, body: raw },
      env as never,
    );
    expect(hook.status).toBe(200);

    const order = db.raw.prepare('SELECT status FROM donation_orders WHERE id = ?').get(orderId) as { status: string };
    expect(order.status).toBe('paid');
    expect((db.raw.prepare('SELECT COUNT(*) AS n FROM journal_entries').get() as { n: number }).n).toBe(1);
    expect((db.raw.prepare(`SELECT COUNT(*) AS n FROM documents WHERE type = 'receipt'`).get() as { n: number }).n).toBe(1);
  });
});
