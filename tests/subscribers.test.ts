// Subscribers: people who asked for email updates. Uses the real migrations; email is a fake.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv } from './helpers';

const PASSWORD = 'a-long-test-passphrase-1';
type Db = ReturnType<typeof createTestDb>;
let db: Db;
let env: Record<string, unknown>;

const req = (path: string, init: RequestInit = {}) => app.request(path, init, env as never);
const jsonReq = (path: string, body: unknown, auth: Record<string, string> = {}) =>
  req(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body) });

async function plainSession(email: string) {
  const login = await jsonReq('/api/auth/login', { email, password: PASSWORD, turnstileToken: 'x' });
  const cookie = (login.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
  const me = await req('/api/auth/me', { headers: { Cookie: cookie } });
  const { csrfToken } = (await me.json()) as { csrfToken: string };
  return { Cookie: cookie, 'X-CSRF-Token': csrfToken };
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
  db = createTestDb();
  env = testEnv(db, { RESEND_API_KEY: 're_test_key', MAIL_FROM: 'AAS <receipts@aas.example.org>' });
  await seedUser(db, { email: 'editor@aas.test', name: 'Editor', password: PASSWORD, roles: ['editor'] });
  await seedUser(db, { email: 'viewer@aas.test', name: 'Viewer', password: PASSWORD, roles: ['viewer'] });
});

describe('subscribers', () => {
  it('adds a subscriber with a consent source, and refuses duplicates', async () => {
    const auth = await plainSession('editor@aas.test');
    const body = { email: 'Asha@Example.com', name: 'Asha', lang: 'hi', consentSource: 'website form' };

    const created = await jsonReq('/api/communication/subscribers', body, auth);
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ item: { email: 'asha@example.com', lang: 'hi', status: 'active' } });

    const again = await jsonReq('/api/communication/subscribers', body, auth);
    expect(again.status).toBe(409);
    expect(((await again.json()) as { error: string }).error).toBe('already_subscribed');
  });

  it('refuses a subscriber with no consent source or an invalid address', async () => {
    const auth = await plainSession('editor@aas.test');
    const noSource = await jsonReq('/api/communication/subscribers', { email: 'a@example.com' }, auth);
    expect(noSource.status).toBe(400);
    expect(((await noSource.json()) as { error: string }).error).toBe('consent_source_required');

    const badEmail = await jsonReq('/api/communication/subscribers', { email: 'not-an-email', consentSource: 'event' }, auth);
    expect(badEmail.status).toBe(400);
    expect(((await badEmail.json()) as { error: string }).error).toBe('invalid_email');
  });

  it('refuses an address already on the suppression list', async () => {
    const auth = await plainSession('editor@aas.test');
    await jsonReq('/api/communication/suppressions', { email: 'blocked@example.com' }, auth);

    const res = await jsonReq('/api/communication/subscribers', { email: 'blocked@example.com', consentSource: 'event' }, auth);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe('recipient_suppressed');
  });

  it('unsubscribing suppresses the address, so it cannot be re-added or messaged', async () => {
    const auth = await plainSession('editor@aas.test');
    const created = (await (await jsonReq('/api/communication/subscribers', { email: 'ravi@example.com', consentSource: 'event' }, auth)).json()) as {
      item: { id: string };
    };

    const unsub = await jsonReq(`/api/communication/subscribers/${created.item.id}/unsubscribe`, {}, auth);
    expect(unsub.status).toBe(200);

    const suppressed = await db
      .prepare(`SELECT reason FROM email_suppressions WHERE email = ?`)
      .bind('ravi@example.com')
      .first<{ reason: string }>();
    expect(suppressed?.reason).toBe('unsubscribed');

    const active = await (await req('/api/communication/subscribers', { headers: auth })).json();
    expect((active as { items: unknown[] }).items).toHaveLength(0);
    const gone = await (await req('/api/communication/subscribers?status=unsubscribed', { headers: auth })).json();
    expect((gone as { items: unknown[] }).items).toHaveLength(1);

    const readd = await jsonReq('/api/communication/subscribers', { email: 'ravi@example.com', consentSource: 'event' }, auth);
    expect(readd.status).toBe(409);

    const twice = await jsonReq(`/api/communication/subscribers/${created.item.id}/unsubscribe`, {}, auth);
    expect(twice.status).toBe(409);
  });

  it('does not let a viewer add subscribers', async () => {
    const auth = await plainSession('viewer@aas.test');
    const res = await jsonReq('/api/communication/subscribers', { email: 'x@example.com', consentSource: 'event' }, auth);
    expect(res.status).not.toBe(201);
  });
});
