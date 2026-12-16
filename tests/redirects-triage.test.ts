import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv } from './helpers';
import { findRedirect, validateRedirect } from '../src/site/redirects';

const PASSWORD = 'a-long-test-passphrase-1';
let db: ReturnType<typeof createTestDb>;
let env: Record<string, unknown>;

beforeEach(async () => {
  db = createTestDb();
  env = testEnv(db);
  await seedUser(db, { email: 'editor@aas.test', name: 'Editor', password: PASSWORD, roles: ['editor'] });
});

describe('redirect validation', () => {
  it('accepts a short address pointing at a page on this site', () => {
    const r = validateRedirect({ from: '/About-Us', to: '/s/en/our-story', status: 301 });
    expect(r).toEqual({ ok: true, value: { from: '/about-us', to: '/s/en/our-story', status: 301 } });
  });

  it('accepts a temporary redirect to an https address', () => {
    expect(validateRedirect({ from: '/annual', to: 'https://example.org/report.pdf', status: 302 }).ok).toBe(true);
  });

  it.each([
    ['protocol-relative target', { from: '/x', to: '//evil.example' }],
    ['script target', { from: '/x', to: 'javascript:alert(1)' }],
    ['plain http target', { from: '/x', to: 'http://example.org' }],
    ['reserved source', { from: '/api/users', to: '/s/en' }],
    ['admin source', { from: '/s/en/events', to: '/' }],
    ['self loop', { from: '/x', to: '/x' }],
    ['traversal source', { from: '/../etc', to: '/s/en' }],
    ['unknown status', { from: '/x', to: '/s/en', status: 307 }],
  ])('refuses %s', (_name, input) => {
    expect(validateRedirect(input).ok).toBe(false);
  });
});

describe('public redirects', () => {
  it('sends the bare root to the public English homepage', async () => {
    const res = await app.request('/', {}, env as never);
    expect(res.status).toBe(301);
    expect(res.headers.get('Location')).toBe('/s/en');
  });

  it('sends a visitor to the target with the recorded status', async () => {
    db.raw.prepare("INSERT INTO redirects (id, from_path, to_path, status_code) VALUES ('r1', '/about-us', '/s/en/our-story', 301)").run();
    const res = await app.request('/About-Us/', {}, env as never);
    expect(res.status).toBe(301);
    expect(res.headers.get('Location')).toBe('/s/en/our-story');
  });

  it('leaves unrelated addresses alone', async () => {
    expect(await findRedirect(db, '/nothing-here')).toBeNull();
  });
});

describe('contact triage', () => {
  it('takes a message, records a reply, and closes it, in that order', async () => {
    db.raw.prepare("INSERT INTO contact_messages (id, name, email, message) VALUES ('m1', 'Asha', 'asha@example.org', 'Hello')").run();
    const login = await app.request(
      '/api/auth/login',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'editor@aas.test', password: PASSWORD, turnstileToken: 'x' }) },
      env as never,
    );
    const cookie = (login.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
    const me = (await (await app.request('/api/auth/me', { headers: { Cookie: cookie } }, env as never)).json()) as { csrfToken: string };
    const headers = { Cookie: cookie, 'X-CSRF-Token': me.csrfToken, 'Content-Type': 'application/json' };
    const post = (path: string, body?: unknown) =>
      app.request(path, { method: 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) }, env as never);

    expect((await post('/api/programmes/contact-messages/m1/respond', { text: 'too early' })).status).toBe(409);
    expect((await post('/api/programmes/contact-messages/m1/take')).status).toBe(200);
    expect((await post('/api/programmes/contact-messages/m1/take')).status).toBe(409);
    expect((await post('/api/programmes/contact-messages/m1/respond', { text: '   ' })).status).toBe(400);
    expect((await post('/api/programmes/contact-messages/m1/respond', { text: 'Thank you, we will be in touch.' })).status).toBe(200);
    expect((await post('/api/programmes/contact-messages/m1/close')).status).toBe(200);

    const row = db.raw.prepare('SELECT triage_status, handled, response FROM contact_messages WHERE id = ?').get('m1') as Record<string, unknown>;
    expect(row).toEqual({ triage_status: 'closed', handled: 1, response: 'Thank you, we will be in touch.' });
  });
});
