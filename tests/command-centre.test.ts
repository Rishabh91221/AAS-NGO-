import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv } from './helpers';

const PASSWORD = 'a-long-test-passphrase-1';
let env: Record<string, unknown>;

beforeEach(async () => {
  const db = createTestDb();
  env = testEnv(db);
  await seedUser(db, { email: 'editor@aas.test', name: 'Editor', password: PASSWORD, roles: ['editor'] });
  await seedUser(db, { email: 'finance@aas.test', name: 'Finance', password: PASSWORD, roles: ['finance'] });
});

async function cookieFor(email: string): Promise<string> {
  const res = await app.request(
    '/api/auth/login',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: PASSWORD, turnstileToken: 'x' }),
    },
    env as never,
  );
  return (res.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
}

const dashboard = (cookie: string) => app.request('/api/dashboard', { headers: { Cookie: cookie } }, env as never);

describe('command centre', () => {
  it('refuses anonymous visitors', async () => {
    const res = await app.request('/api/dashboard', {}, env as never);
    expect([401, 403]).toContain(res.status);
  });

  it('gives editors the website and approval queue, but not finance or security', async () => {
    const res = await dashboard(await cookieFor('editor@aas.test'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.website).toBeDefined();
    expect(Array.isArray(body.approvalQueue)).toBe(true);
    expect(body.finance).toBeUndefined();
    expect(body.securityEvents).toBeUndefined();
    expect(body.donations30Days).toBeUndefined();
  });

  it('gives finance staff the donation and expense figures, but not the website section as an admin', async () => {
    const res = await dashboard(await cookieFor('finance@aas.test'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.donations30Days).toBeDefined();
    expect(body.finance).toBeDefined();
    expect(body.securityEvents).toBeUndefined();
  });

  it('never includes audit detail in the recent activity list', async () => {
    const res = await dashboard(await cookieFor('editor@aas.test'));
    const body = (await res.json()) as { recentActivity: Record<string, unknown>[] };
    for (const row of body.recentActivity) expect(row).not.toHaveProperty('detail');
  });
});
