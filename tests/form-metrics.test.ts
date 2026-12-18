// Form metrics, the two business counts shown on the Command Centre, the schema version record, and the blueprint
// page-name aliases. Runs the real migrations against the in-memory database.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv } from './helpers';

const PASSWORD = 'a-long-test-passphrase-1';
let env: Record<string, unknown>;
let db: ReturnType<typeof createTestDb>;

beforeEach(async () => {
  db = createTestDb();
  env = testEnv(db);
  await seedUser(db, { email: 'editor@aas.test', name: 'Editor', password: PASSWORD, roles: ['editor'] });
});

const post = (form: string, fields: Record<string, string>) =>
  app.request(
    `/s/forms/${form}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ lang: 'en', 'cf-turnstile-response': 'x', ...fields }),
    },
    env as never,
  );

describe('public form metrics', () => {
  it('counts a contact message as received and as submitted', async () => {
    const res = await post('contact', { name: 'Ravi Kumar', email: 'ravi@example.org', message: 'Hello there' });
    expect(res.headers.get('Location')).toBe('/s/en/contact?ok=1');
    const trend = db.raw.prepare("SELECT value FROM analytics_daily WHERE metric = 'contact.received'").get() as { value: number };
    expect(trend.value).toBe(1);
    const form = db.raw.prepare("SELECT submitted, rejected FROM form_metrics_daily WHERE form = 'contact'").get();
    expect(form).toEqual({ submitted: 1, rejected: 0 });
  });

  it('counts a membership application as applied and as submitted', async () => {
    await post('membership', { name: 'Ravi Kumar', email: 'ravi@example.org', membership_type: 'individual' });
    const trend = db.raw.prepare("SELECT value FROM analytics_daily WHERE metric = 'membership.applied'").get() as { value: number };
    expect(trend.value).toBe(1);
  });

  it('counts a refused submission as rejected and does not count it as applied', async () => {
    const res = await post('contact', { name: 'Ravi Kumar', email: 'not-an-email', message: 'Hello there' });
    expect(res.headers.get('Location')).toContain('error=invalid_email');
    const form = db.raw.prepare("SELECT submitted, rejected FROM form_metrics_daily WHERE form = 'contact'").get();
    expect(form).toEqual({ submitted: 0, rejected: 1 });
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM analytics_daily WHERE metric = 'contact.received'").get()).toEqual({ n: 0 });
  });

  it('shows the form totals on the Command Centre for roles that read programmes', async () => {
    await post('contact', { name: 'Ravi Kumar', email: 'ravi@example.org', message: 'Hello there' });
    await post('contact', { name: 'Ravi Kumar', email: 'bad', message: 'Hello there' });
    const login = await app.request(
      '/api/auth/login',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'editor@aas.test', password: PASSWORD, turnstileToken: 'x' }) },
      env as never,
    );
    const cookie = (login.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
    const res = await app.request('/api/dashboard', { headers: { Cookie: cookie } }, env as never);
    const body = (await res.json()) as { formSubmissions30Days?: Record<string, { submitted: number; rejected: number }> };
    expect(body.formSubmissions30Days?.contact).toEqual({ submitted: 1, rejected: 1 });
    expect(body.formSubmissions30Days?.membership).toEqual({ submitted: 0, rejected: 0 });
  });
});

describe('schema version record', () => {
  it('records the latest schema-changing migration, so the database can be compared with the code', () => {
    // A migration that only adds data (for example seeded aliases) does not change the schema and gets no version row.
    const schemaChanging = readdirSync('migrations')
      .filter((f) => f.endsWith('.sql'))
      .filter((f) => /\b(CREATE|ALTER|DROP)\s+(TABLE|INDEX|TRIGGER|VIEW)\b/i.test(readFileSync(join('migrations', f), 'utf8')))
      .map((f) => Number(f.slice(0, 4)));
    const latest = db.raw.prepare('SELECT MAX(version) AS v FROM schema_versions').get() as { v: number };
    expect(latest.v).toBe(Math.max(...schemaChanging));
  });
});

describe('blueprint page-name aliases', () => {
  it.each([
    ['/team', '/s/en/people'],
    ['/get-involved', '/s/en/join'],
    ['/donate', '/s/en/support'],
    ['/reports', '/s/en/transparency'],
    ['/news', '/s/en/stories'],
  ])('sends %s to the existing page %s', async (from, to) => {
    const res = await app.request(from, {}, env as never);
    expect(res.status).toBe(301);
    expect(res.headers.get('Location')).toBe(to);
  });
});
