// Form builder: definitions are reviewed like other content; only approved, accepting forms are public.
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv } from './helpers';
import { base32Decode, hotp } from '../src/security/totp';
import { parseFields, validateSubmission } from '../src/api/forms';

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
const counter = (offset = 0) => Math.floor(Date.now() / 1000 / 30) + offset;

async function editorHeaders() {
  const res = await post('/api/auth/login', { email: 'editor@aas.test', password: PASSWORD, turnstileToken: 'x' });
  return { Cookie: (res.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '', 'X-CSRF-Token': ((await res.json()) as { csrfToken: string }).csrfToken };
}

/** Admin with two-factor, stepped up for approvals. */
async function adminHeaders() {
  const first = await post('/api/auth/login', { email: 'admin@aas.test', password: PASSWORD, turnstileToken: 'x' });
  const { challengeToken } = (await first.json()) as { challengeToken: string };
  const { secret } = (await (await post('/api/auth/mfa/enroll', { challengeToken })).json()) as { secret: string };
  const key = base32Decode(secret);
  const confirm = await post('/api/auth/mfa/enroll/confirm', { challengeToken, code: await hotp(key, counter()) });
  const headers = { Cookie: (confirm.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '', 'X-CSRF-Token': ((await confirm.json()) as { csrfToken: string }).csrfToken };
  expect((await post('/api/auth/step-up', { code: await hotp(key, counter(1)) }, headers)).status).toBe(200);
  return headers;
}

const definition = (label = 'Your name') => ({
  key: 'volunteer-interest',
  title: 'Volunteer interest',
  intro: 'Tell us how you would like to help.',
  fields: [
    { key: 'name', label, kind: 'text', required: true },
    { key: 'email', label: 'Email', kind: 'email', required: true },
    { key: 'area', label: 'Area', kind: 'select', required: false, options: ['Teaching', 'Distribution'] },
    { key: 'agree', label: 'I agree to be contacted', kind: 'boolean', required: false },
  ],
});

describe('field definitions', () => {
  it('rejects duplicate keys, unknown kinds, and selects without options', () => {
    expect(parseFields([{ key: 'a', label: 'A', kind: 'text' }, { key: 'a', label: 'B', kind: 'text' }])).toEqual({ ok: false, error: 'invalid_field_key' });
    expect(parseFields([{ key: 'a', label: 'A', kind: 'file' }])).toEqual({ ok: false, error: 'invalid_field_kind' });
    expect(parseFields([{ key: 'a', label: 'A', kind: 'select', options: [] }])).toEqual({ ok: false, error: 'invalid_options' });
  });

  it('checks each submitted value against its field', () => {
    const fields = parseFields(definition().fields);
    if (!fields.ok) throw new Error('setup');
    expect(validateSubmission(fields.value, { name: 'Asha', email: 'Asha@Example.org', area: 'Teaching', agree: 'on' })).toEqual({
      ok: true,
      value: { name: 'Asha', email: 'asha@example.org', area: 'Teaching', agree: true },
    });
    expect(validateSubmission(fields.value, { email: 'a@b.org' })).toEqual({ ok: false, error: 'missing_name' });
    expect(validateSubmission(fields.value, { name: 'A', email: 'not-an-email' })).toEqual({ ok: false, error: 'invalid_email' });
    expect(validateSubmission(fields.value, { name: 'A', email: 'a@b.org', area: 'Sports' })).toEqual({ ok: false, error: 'invalid_area' });
  });
});

describe('form lifecycle', () => {
  it('is hidden until approved, public once approved, and hidden again after an edit', async () => {
    const editor = await editorHeaders();
    const admin = await adminHeaders();
    const created = await post('/api/forms/definitions', definition(), editor);
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    expect((await req('/s/en/forms/volunteer-interest')).status).toBe(404);

    expect((await post(`/api/forms/definitions/${id}/submit`, {}, editor)).status).toBe(200);
    expect((await post(`/api/forms/definitions/${id}/approve`, {}, editor)).status).toBe(403);
    expect((await post(`/api/forms/definitions/${id}/approve`, {}, admin)).status).toBe(200);

    const page = await req('/s/en/forms/volunteer-interest');
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('Volunteer interest');

    expect((await put(`/api/forms/definitions/${id}`, definition('Full name'), editor)).status).toBe(200);
    expect((await req('/s/en/forms/volunteer-interest')).status).toBe(404);
  });

  it('escapes labels and stores submissions that pass validation', async () => {
    const editor = await editorHeaders();
    const admin = await adminHeaders();
    const { id } = (await (await post('/api/forms/definitions', definition('<img src=x onerror=alert(1)>'), editor)).json()) as { id: string };
    await post(`/api/forms/definitions/${id}/submit`, {}, editor);
    await post(`/api/forms/definitions/${id}/approve`, {}, admin);

    const page = await (await req('/s/en/forms/volunteer-interest')).text();
    expect(page).not.toContain('<img src=x');
    expect(page).toContain('&lt;img src=x');

    // Turnstile is bypassed in tests; a missing required field is refused and not stored.
    const bad = await req('/s/en/forms/volunteer-interest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'email=a%40b.org',
    });
    expect(bad.status).toBe(303);
    expect(bad.headers.get('Location')).toContain('error=missing_name');

    const good = await req('/s/en/forms/volunteer-interest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'name=Asha&email=asha%40example.org&area=Teaching',
    });
    expect(good.headers.get('Location')).toContain('sent=1');

    const list = await req(`/api/forms/definitions/${id}/submissions`, { headers: { Cookie: admin.Cookie, 'X-CSRF-Token': admin['X-CSRF-Token'] } });
    const body = (await list.json()) as { submissions: { data: Record<string, unknown> }[] };
    expect(body.submissions).toHaveLength(1);
    expect(body.submissions[0]!.data).toEqual({ name: 'Asha', email: 'asha@example.org', area: 'Teaching', agree: false });
  });
});
