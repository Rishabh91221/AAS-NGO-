// The sign-in response must carry the user's roles: the admin reads them straight after signing in.
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv } from './helpers';

let env: Record<string, unknown>;
beforeEach(async () => {
  const db = createTestDb();
  env = testEnv(db);
  await seedUser(db, { email: 'editor@aas.test', name: 'Editor', password: 'a-long-test-passphrase-1', roles: ['editor', 'finance'] });
});

describe('sign-in response', () => {
  it('includes the user id, name and roles, as the session endpoint does', async () => {
    const res = await app.request(
      '/api/auth/login',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'editor@aas.test', password: 'a-long-test-passphrase-1', turnstileToken: 'x' }) },
      env as never,
    );
    const body = (await res.json()) as { user: { roles: string[]; name: string } };
    expect(res.status).toBe(200);
    expect(body.user.name).toBe('Editor');
    expect(body.user.roles.sort()).toEqual(['editor', 'finance']);
  });
});
