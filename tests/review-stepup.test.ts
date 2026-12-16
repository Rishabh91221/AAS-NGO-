// Step-up re-authentication, page review and scheduled publishing, search permissions.
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv, withStudioVersion } from './helpers';
import { base32Decode, hotp } from '../src/security/totp';
import { publishScheduledPages } from '../src/scheduled';

const PASSWORD = 'a-long-test-passphrase-1';
let db: ReturnType<typeof createTestDb>;
let env: Record<string, unknown>;

beforeEach(async () => {
  db = createTestDb();
  env = testEnv(db);
  await seedUser(db, { email: 'admin@aas.test', name: 'Admin', password: PASSWORD, roles: ['admin'] });
});

const req = (path: string, init: RequestInit = {}) => app.request(path, init, env as never);
const jsonReq = (path: string, body: unknown, extra: Record<string, string> = {}) =>
  req(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body) });

/** Signs in and enrols MFA, but does NOT complete step-up. Returns the secret for later use. */
async function enrolledSession(email: string) {
  const first = await jsonReq('/api/auth/login', { email, password: PASSWORD, turnstileToken: 'x' });
  const { challengeToken } = (await first.json()) as { challengeToken: string };
  const enroll = await jsonReq('/api/auth/mfa/enroll', { challengeToken });
  const { secret } = (await enroll.json()) as { secret: string };
  const code = await hotp(base32Decode(secret), Math.floor(Date.now() / 1000 / 30));
  const confirm = await jsonReq('/api/auth/mfa/enroll/confirm', { challengeToken, code });
  const cookie = (confirm.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
  const { csrfToken } = (await confirm.json()) as { csrfToken: string };
  return { cookie, csrf: csrfToken, secret, auth: { Cookie: cookie, 'X-CSRF-Token': csrfToken } };
}

async function stepUp(s: { secret: string; auth: Record<string, string> }, offsetSteps = 1) {
  const code = await hotp(base32Decode(s.secret), Math.floor(Date.now() / 1000 / 30) + offsetSteps);
  return jsonReq('/api/auth/step-up', { code }, s.auth);
}

describe('step-up re-authentication', () => {
  it('blocks a sensitive action until a current code is supplied', async () => {
    const admin = await enrolledSession('admin@aas.test');
    const res = await jsonReq('/api/users/nobody/reset-password', {}, admin.auth);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toBe('step_up_required');
  });

  it('refuses a wrong code and records the failure', async () => {
    const admin = await enrolledSession('admin@aas.test');
    const res = await jsonReq('/api/auth/step-up', { code: '000000' }, admin.auth);
    expect(res.status).toBe(401);
    const row = await db.prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE action = 'auth.step_up_failed'`).first<{ n: number }>();
    expect(row?.n).toBe(1);
  });

  it('a valid code opens the window, and the same code cannot be reused', async () => {
    const admin = await enrolledSession('admin@aas.test');
    expect((await stepUp(admin)).status).toBe(200);
    const again = await stepUp(admin);
    expect(again.status).toBe(401);
  });

  it('a user without two-factor sign-in cannot step up', async () => {
    await seedUser(db, { email: 'plain@aas.test', name: 'Plain', password: PASSWORD, roles: ['viewer'] });
    const cookie = (await jsonReq('/api/auth/login', { email: 'plain@aas.test', password: PASSWORD, turnstileToken: 'x' }))
      .headers.get('Set-Cookie')!.split(';')[0]!;
    const me = (await req('/api/auth/me', { headers: { Cookie: cookie } })).json() as Promise<{ csrfToken: string }>;
    const { csrfToken } = await me;
    const res = await jsonReq('/api/auth/step-up', { code: '123456' }, { Cookie: cookie, 'X-CSRF-Token': csrfToken });
    expect(res.status).toBe(409);
  });
});

describe('page review and scheduled publishing', () => {
  async function draftPage(auth: Record<string, string>) {
    const res = await jsonReq('/api/cms/pages', { slug: 'impact-note', lang: 'en', title: 'Impact note', body: 'Verified figures.' }, auth);
    return ((await res.json()) as { id: string }).id;
  }

  it('an edit after submission returns the page to draft', async () => {
    const author = await enrolledSession('admin@aas.test');
    const id = await draftPage(author.auth);
    await jsonReq(`/api/cms/pages/${id}/submit`, {}, author.auth);
    const body = await withStudioVersion(db, `/api/cms/pages/${id}`, {
      title: 'Impact note',
      body: 'Changed after review.',
    });
    const saved = await req(`/api/cms/pages/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...author.auth },
      body: JSON.stringify(body),
    });
    expect(saved.status).toBe(200);
    const row = await db.prepare('SELECT review_status, submitted_by FROM pages WHERE id = ?').bind(id).first<{ review_status: string; submitted_by: string | null }>();
    expect(row).toEqual({ review_status: 'draft', submitted_by: null });
  });

  it('schedules only after review, rejects past times, and the cron publishes when due', async () => {
    const author = await enrolledSession('admin@aas.test');
    const id = await draftPage(author.auth);
    await jsonReq(`/api/cms/pages/${id}/submit`, {}, author.auth);

    await seedUser(db, { email: 'approver@aas.test', name: 'Approver', password: PASSWORD, roles: ['admin'] });
    const approver = await enrolledSession('approver@aas.test');
    expect((await stepUp(approver)).status).toBe(200);

    const past = await jsonReq(`/api/cms/pages/${id}/schedule`, { publishAt: '2020-01-01T00:00:00Z' }, approver.auth);
    expect(past.status).toBe(400);

    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const scheduled = await jsonReq(`/api/cms/pages/${id}/schedule`, { publishAt: future }, approver.auth);
    expect(scheduled.status).toBe(200);

    // Not yet due: nothing is published.
    expect(await publishScheduledPages(env as never, new Date())).toBe(0);
    expect((await req('/s/en/impact-note')).status).toBe(404);

    // Two hours later the cron publishes it.
    expect(await publishScheduledPages(env as never, new Date(Date.now() + 2 * 60 * 60 * 1000))).toBe(1);
    expect((await req('/s/en/impact-note')).status).toBe(200);
  });

  it('rejection needs a note and returns the page to its author', async () => {
    const author = await enrolledSession('admin@aas.test');
    const id = await draftPage(author.auth);
    await jsonReq(`/api/cms/pages/${id}/submit`, {}, author.auth);
    const noNote = await jsonReq(`/api/cms/pages/${id}/reject`, {}, author.auth);
    expect(noNote.status).toBe(400);
    const ok = await jsonReq(`/api/cms/pages/${id}/reject`, { note: 'Add the source for the figures.' }, author.auth);
    expect(ok.status).toBe(200);
    const row = await db.prepare('SELECT review_status, review_note FROM pages WHERE id = ?').bind(id).first<{ review_status: string; review_note: string }>();
    expect(row).toEqual({ review_status: 'draft', review_note: 'Add the source for the figures.' });
  });
});

describe('global search', () => {
  it('returns only the record types the user may open', async () => {
    await seedUser(db, { email: 'viewer@aas.test', name: 'Viewer', password: PASSWORD, roles: ['viewer'] });
    await db.prepare(`INSERT INTO pages (id, slug, lang, title, draft_body, published_title, published_body, published_at) VALUES ('p1','zanzibar-fixture','en','Zanzibar fixture','x','Zanzibar fixture','x',1)`).run();
    await db.prepare(`INSERT INTO members (id, name, email, membership_type) VALUES ('m1','Sunita Member','sunita@example.org','individual')`).run();

    const cookie = (await jsonReq('/api/auth/login', { email: 'viewer@aas.test', password: PASSWORD, turnstileToken: 'x' })).headers.get('Set-Cookie')!.split(';')[0]!;
    const res = await req('/api/search?q=zanzibar', { headers: { Cookie: cookie } });
    const body = (await res.json()) as { results: { type: string }[] };
    expect(body.results.map((r) => r.type)).toEqual(['Page']);

    const memberHit = await req('/api/search?q=sunita', { headers: { Cookie: cookie } });
    expect(((await memberHit.json()) as { results: unknown[] }).results).toEqual([]);
  });

  it('treats wildcard characters in the query as plain text', async () => {
    const admin = await enrolledSession('admin@aas.test');
    const res = await req('/api/search?q=%25%25', { headers: admin.auth as HeadersInit });
    expect(((await res.json()) as { results: unknown[] }).results).toEqual([]);
  });
});
