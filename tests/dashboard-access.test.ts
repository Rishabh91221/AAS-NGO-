// A signed-in user with no roles must not see website figures on the dashboard.
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv } from './helpers';

const PASSWORD = 'a-long-test-passphrase-1';
let env: Record<string, unknown>;

beforeEach(async () => {
  const db = createTestDb();
  env = testEnv(db);
  await seedUser(db, { email: 'noroles@aas.test', name: 'No roles', password: PASSWORD, roles: [] });
  await seedUser(db, { email: 'editor@aas.test', name: 'Editor', password: PASSWORD, roles: ['editor'] });
});

async function cookieFor(email: string): Promise<string> {
  const login = await app.request(
    '/api/auth/login',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, turnstileToken: 'x' }) },
    env as never,
  );
  return (login.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
}

describe('dashboard figures by role', () => {
  it('hides website counts from a signed-in user with no roles', async () => {
    const res = await app.request('/api/dashboard', { headers: { Cookie: await cookieFor('noroles@aas.test') } }, env as never);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { website: unknown; approvalQueue: unknown[] };
    expect(body.website).toBeNull();
    expect(body.approvalQueue).toEqual([]);
  });

  it('shows website counts to a content editor', async () => {
    const res = await app.request('/api/dashboard', { headers: { Cookie: await cookieFor('editor@aas.test') } }, env as never);
    const body = (await res.json()) as { website: { published: number; drafts: number } | null };
    // The seeded database already holds pages, so check the shape rather than exact counts.
    expect(body.website).toEqual({ published: expect.any(Number), drafts: expect.any(Number) });
  });
});
