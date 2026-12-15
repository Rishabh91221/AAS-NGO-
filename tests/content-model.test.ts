// Content model end to end: types and fields, entry validation, review, and the public API that shows approved entries only.
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv } from './helpers';
import { base32Decode, hotp } from '../src/security/totp';
import { validateEntryData, type FieldDef } from '../src/api/content';

const PASSWORD = 'a-long-test-passphrase-1';
let db: ReturnType<typeof createTestDb>;
let env: Record<string, unknown>;
beforeEach(async () => {
  db = createTestDb();
  env = testEnv(db);
  await seedUser(db, { email: 'admin@aas.test', name: 'Admin', password: PASSWORD, roles: ['admin'] });
  await seedUser(db, { email: 'editor@aas.test', name: 'Editor', password: PASSWORD, roles: ['editor'] });
});

const req = (path: string, init: RequestInit = {}) => app.request(path, init, env as never);
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  req(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const put = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  req(path, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const get = (path: string, headers: Record<string, string> = {}) => req(path, { headers });
const counter = (offset = 0) => Math.floor(Date.now() / 1000 / 30) + offset;

interface Session { headers: Record<string, string>; key?: Uint8Array; recoveryCodes?: string[] }

async function editorSession(): Promise<Session> {
  const res = await post('/api/auth/login', { email: 'editor@aas.test', password: PASSWORD, turnstileToken: 'x' });
  const body = (await res.json()) as { csrfToken: string };
  return { headers: { Cookie: (res.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '', 'X-CSRF-Token': body.csrfToken } };
}

/** Admin signs in with two-factor (enrolling it) and opens a step-up window. */
async function adminSession(withStepUp = true): Promise<Session> {
  const first = await post('/api/auth/login', { email: 'admin@aas.test', password: PASSWORD, turnstileToken: 'x' });
  const { challengeToken } = (await first.json()) as { challengeToken: string };
  const { secret } = (await (await post('/api/auth/mfa/enroll', { challengeToken })).json()) as { secret: string };
  const key = base32Decode(secret);
  const confirm = await post('/api/auth/mfa/enroll/confirm', { challengeToken, code: await hotp(key, counter()) });
  const body = (await confirm.json()) as { csrfToken: string };
  const headers = { Cookie: (confirm.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '', 'X-CSRF-Token': body.csrfToken };
  if (withStepUp) expect((await post('/api/auth/step-up', { code: await hotp(key, counter(1)) }, headers)).status).toBe(200);
  return { headers, key, recoveryCodes: (body as { recoveryCodes?: string[] }).recoveryCodes };
}

async function makeNewsType(s: Session): Promise<void> {
  const created = await post('/api/content/types', { key: 'news', label: 'News' }, s.headers);
  expect(created.status).toBe(201);
  const typeId = ((await created.json()) as { id: string }).id;
  const fields = [
    { key: 'summary', label: 'Summary', kind: 'text', required: true },
    { key: 'link', label: 'Link', kind: 'url' },
    { key: 'published', label: 'Published on', kind: 'date' },
    { key: 'kind', label: 'Kind', kind: 'select', options: ['update', 'event'] },
  ];
  for (const f of fields) expect((await post(`/api/content/types/${typeId}/fields`, f, s.headers)).status).toBe(201);
}

const goodEntry = (slug = 'first-update') => ({
  type: 'news',
  slug,
  title: 'First update',
  data: { summary: 'Distribution reached 300 families.', link: '/s/en/impact', published: '2026-12-01', kind: 'update' },
});

describe('content types and validation', () => {
  it('validates each field kind and drops unknown keys', () => {
    const fields: FieldDef[] = [
      { id: '1', key: 'summary', label: 'S', kind: 'text', required: true, options: [] },
      { id: '2', key: 'link', label: 'L', kind: 'url', required: false, options: [] },
      { id: '3', key: 'kind', label: 'K', kind: 'select', required: false, options: ['a', 'b'] },
      { id: '4', key: 'count', label: 'C', kind: 'number', required: false, options: [] },
    ];
    const ok = validateEntryData(fields, { summary: 'Hi', extra: 'dropped', kind: 'a', count: 3 });
    expect(ok).toEqual({ ok: true, value: { summary: 'Hi', kind: 'a', count: 3 } });
    expect(validateEntryData(fields, {})).toEqual({ ok: false, error: 'missing_summary' });
    expect(validateEntryData(fields, { summary: 'x', link: 'javascript:alert(1)' })).toEqual({ ok: false, error: 'invalid_link' });
    expect(validateEntryData(fields, { summary: 'x', link: '//evil.example' })).toEqual({ ok: false, error: 'invalid_link' });
    expect(validateEntryData(fields, { summary: 'x', kind: 'other' })).toEqual({ ok: false, error: 'invalid_kind' });
    expect(validateEntryData(fields, { summary: 'x', count: '3' })).toEqual({ ok: false, error: 'invalid_count' });
  });

  it('rejects an unknown type key and an invalid select definition', async () => {
    const admin = await adminSession();
    expect((await post('/api/content/types', { key: 'Bad Key', label: 'x' }, admin.headers)).status).toBe(400);
    await makeNewsType(admin);
    const typeId = (db.raw.prepare(`SELECT id FROM content_types WHERE key = 'news'`).get() as { id: string }).id;
    const res = await post(`/api/content/types/${typeId}/fields`, { key: 'mood', label: 'Mood', kind: 'select', options: [] }, admin.headers);
    expect(res.status).toBe(400);
  });
});

describe('entries and the public API', () => {
  it('shows an entry to the public only after an approver other than its author approves it', async () => {
    const admin = await adminSession();
    await makeNewsType(admin);
    const editor = await editorSession();

    const created = await post('/api/content/entries', goodEntry(), editor.headers);
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    // A draft never leaks.
    expect(((await (await get('/api/public/content/news')).json()) as { entries: unknown[] }).entries).toHaveLength(0);

    expect((await post(`/api/content/entries/${id}/submit`, {}, editor.headers)).status).toBe(200);
    // The author cannot approve their own entry.
    expect((await post(`/api/content/entries/${id}/approve`, {}, editor.headers)).status).toBe(403);

    expect((await post(`/api/content/entries/${id}/approve`, {}, admin.headers)).status).toBe(200);
    const pub = (await (await get('/api/public/content/news')).json()) as { entries: { slug: string; data: { summary: string } }[] };
    expect(pub.entries.map((e) => e.slug)).toEqual(['first-update']);
    expect(pub.entries[0]?.data.summary).toBe('Distribution reached 300 families.');
  });

  it('returns an approved entry to draft when it is edited, so the change is reviewed again', async () => {
    const admin = await adminSession();
    await makeNewsType(admin);
    const editor = await editorSession();
    const { id } = (await (await post('/api/content/entries', goodEntry(), editor.headers)).json()) as { id: string };
    await post(`/api/content/entries/${id}/submit`, {}, editor.headers);
    await post(`/api/content/entries/${id}/approve`, {}, admin.headers);

    const edited = await put(`/api/content/entries/${id}`, { ...goodEntry(), title: 'Changed title' }, editor.headers);
    expect(edited.status).toBe(200);
    const pub = (await (await get('/api/public/content/news')).json()) as { entries: unknown[] };
    expect(pub.entries).toHaveLength(0);
    const row = db.raw.prepare('SELECT review_status FROM content_entries WHERE id = ?').get(id) as { review_status: string };
    expect(row.review_status).toBe('draft');
  });

  it('refuses approval without a step-up code', async () => {
    const setup = await adminSession();
    await makeNewsType(setup);
    const editor = await editorSession();
    const { id } = (await (await post('/api/content/entries', goodEntry(), editor.headers)).json()) as { id: string };
    await post(`/api/content/entries/${id}/submit`, {}, editor.headers);

    // The admin is signed in but has not entered a current authenticator code.
    const first = await post('/api/auth/login', { email: 'admin@aas.test', password: PASSWORD, turnstileToken: 'x' });
    const { challengeToken } = (await first.json()) as { challengeToken: string };
    const verified = await post('/api/auth/mfa/verify', { challengeToken, code: setup.recoveryCodes![0]! });
    expect(verified.status).toBe(200);
    const admin: Session = {
      headers: {
        Cookie: (verified.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '',
        'X-CSRF-Token': ((await verified.json()) as { csrfToken: string }).csrfToken,
      },
    };
    const res = await post(`/api/content/entries/${id}/approve`, {}, admin.headers);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toBe('step_up_required');
    const row = db.raw.prepare('SELECT review_status FROM content_entries WHERE id = ?').get(id) as { review_status: string };
    expect(row.review_status).toBe('submitted');
  });

  it('filters the public list by category and tag, and rejects unknown tags', async () => {
    const admin = await adminSession();
    await makeNewsType(admin);
    const editor = await editorSession();
    const cat = (await (await post('/api/content/categories', { name: 'Health camps' }, editor.headers)).json()) as { id: string };
    const tag = (await (await post('/api/content/tags', { name: 'Prayagraj' }, editor.headers)).json()) as { id: string };

    expect((await post('/api/content/entries', { ...goodEntry('tagged'), categoryId: cat.id, tagIds: ['no-such-tag'] }, editor.headers)).status).toBe(400);

    const { id } = (await (await post('/api/content/entries', { ...goodEntry('tagged'), categoryId: cat.id, tagIds: [tag.id] }, editor.headers)).json()) as { id: string };
    await post(`/api/content/entries/${id}/submit`, {}, editor.headers);
    await post(`/api/content/entries/${id}/approve`, {}, admin.headers);

    const byCat = (await (await get('/api/public/content/news?category=health-camps')).json()) as { entries: unknown[] };
    const byOther = (await (await get('/api/public/content/news?category=sports')).json()) as { entries: unknown[] };
    const byTag = (await (await get('/api/public/content/news?tag=prayagraj')).json()) as { entries: unknown[] };
    expect(byCat.entries).toHaveLength(1);
    expect(byOther.entries).toHaveLength(0);
    expect(byTag.entries).toHaveLength(1);
  });
});
