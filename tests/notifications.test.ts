// Event-driven notifications: a website form tells the team, and a page sent for review tells the approvers.
// Emails are captured through the mail sender's fetch hook. Payloads and messages carry IDs, never personal details.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/index';
import { createTestDb, seedContactForm, seedUser, testEnv } from './helpers';
import { dispatchOutbox } from '../src/events/outbox';
import { handlersFor } from '../src/events/handlers';

const PASSWORD = 'a-long-test-passphrase-1';
let db: ReturnType<typeof createTestDb>;
let env: Record<string, unknown>;
const mailEnv = { RESEND_API_KEY: 're_test_key', MAIL_FROM: 'AAS <no-reply@example.org>', OPS_NOTIFICATION_EMAIL: 'team@example.org' };

beforeEach(async () => {
  db = createTestDb();
  env = testEnv(db, mailEnv);
  await seedUser(db, { email: 'admin@aas.test', name: 'Admin', password: PASSWORD, roles: ['admin'] });
  await seedUser(db, { email: 'second@aas.test', name: 'Second admin', password: PASSWORD, roles: ['admin'] });
  await seedUser(db, { email: 'editor@aas.test', name: 'Editor', password: PASSWORD, roles: ['editor'] });
  seedContactForm(db);
});

afterEach(() => vi.restoreAllMocks());

const req = (path: string, init: RequestInit = {}) => app.request(path, init, env as never);

/** Password session with the CSRF token, for editors (no second factor). */
async function session(email: string) {
  const login = await req('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD, turnstileToken: 'x' }),
  });
  const cookie = (login.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
  const me = (await (await req('/api/auth/me', { headers: { Cookie: cookie } })).json()) as { csrfToken: string };
  return { Cookie: cookie, 'X-CSRF-Token': me.csrfToken };
}

/** Captures what would have been sent to the mail provider. */
function captureMail() {
  const sent: { to: string[]; text: string; subject: string }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const body = JSON.parse(String((init as RequestInit).body));
    sent.push({ to: body.to, text: body.text, subject: body.subject });
    return new Response('{}', { status: 200 });
  });
  return sent;
}

const outboxStatus = (type: string) =>
  db.raw.prepare('SELECT status FROM event_outbox WHERE event_type = ?').all(type) as { status: string }[];

describe('website form notifications', () => {
  it('tells the team about a new contact message without repeating the sender details', async () => {
    const sent = captureMail();
    const res = await req('/s/en/forms/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ lang: 'en', name: 'Ravi Kumar', email: 'ravi@example.org', message: 'Hello there', 'cf-turnstile-response': 'x' }),
    });
    expect(res.status).toBe(303);
    expect(outboxStatus('form.submitted')).toEqual([{ status: 'pending' }]);

    await dispatchOutbox(env.DB as never, handlersFor(env as never));
    expect(outboxStatus('form.submitted')).toEqual([{ status: 'sent' }]);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toEqual(['team@example.org']);
    const everything = JSON.stringify(sent[0]);
    expect(everything).not.toContain('Ravi');
    expect(everything).not.toContain('ravi@example.org');
    expect(everything).not.toContain('Hello there');
  });

  it('records nothing when no operations address is set', async () => {
    const plain = testEnv(db, { RESEND_API_KEY: undefined, MAIL_FROM: undefined, OPS_NOTIFICATION_EMAIL: undefined });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await app.request('/s/en/forms/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ lang: 'en', name: 'Ravi Kumar', email: 'ravi@example.org', message: 'Hello there', 'cf-turnstile-response': 'x' }),
    }, plain as never);
    await dispatchOutbox(db as never, handlersFor(plain as never));
    expect(outboxStatus('form.submitted')).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a refused submission creates no notification', async () => {
    await req('/s/en/forms/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ lang: 'en', name: 'Ravi Kumar', email: 'not-an-email', message: 'Hello there', 'cf-turnstile-response': 'x' }),
    });
    expect(outboxStatus('form.submitted')).toEqual([]);
  });
});

describe('review notifications', () => {
  it('a page sent for review notifies the approvers', async () => {
    db.raw.prepare("INSERT INTO pages (id, slug, lang, title, draft_body, review_status) VALUES ('p1', 'winter', 'en', 'Winter', 'Some text', 'draft')").run();
    const editor = await session('editor@aas.test');
    const sent = captureMail();
    const res = await req('/api/cms/pages/p1/submit', { method: 'POST', headers: editor });
    expect(res.status).toBe(200);
    expect(outboxStatus('content.submitted')).toEqual([{ status: 'pending' }]);

    await dispatchOutbox(db as never, handlersFor(env as never));
    expect(outboxStatus('content.submitted')).toEqual([{ status: 'sent' }]);
    const recipients = sent.flatMap((m) => m.to).sort();
    expect(recipients).toEqual(['admin@aas.test', 'second@aas.test']);
    expect(JSON.stringify(sent)).not.toContain('Winter');
  });

  it('the author is never sent their own review request', async () => {
    const author = (db.raw.prepare("SELECT id FROM users WHERE email = 'admin@aas.test'").get() as { id: string }).id;
    const sent = captureMail();
    await handlersFor(env as never)['content.submitted']!({ pageId: 'p1', submittedBy: author });
    expect(sent.flatMap((m) => m.to)).toEqual(['second@aas.test']);
  });

  it('a provider failure is raised so the outbox retries the event', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 500 }));
    await expect(handlersFor(env as never)['form.submitted']!({ eventType: 'form.submitted', formId: (db.raw.prepare("SELECT id FROM form_definitions WHERE key = 'contact'").get() as { id: string }).id, recordId: 'x' })).rejects.toThrow('email provider error');
  });
});
