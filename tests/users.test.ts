// User management: roles, suspension, password and two-factor recovery. Runs through the real app.
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv } from './helpers';
import { base32Decode, hotp } from '../src/security/totp';

const PASSWORD = 'a-long-test-passphrase-1';
let db: ReturnType<typeof createTestDb>;
let env: Record<string, unknown>;
let adminId: string;

beforeEach(async () => {
  db = createTestDb();
  env = testEnv(db);
  adminId = await seedUser(db, { email: 'admin@aas.test', name: 'Admin', password: PASSWORD, roles: ['admin'] });
});

function req(path: string, init: RequestInit = {}) {
  return app.request(path, init, env as never);
}
function jsonReq(path: string, body: unknown, extra: Record<string, string> = {}) {
  return req(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body) });
}

async function signInAdmin(): Promise<{ cookie: string; csrf: string }> {
  const first = await jsonReq('/api/auth/login', { email: 'admin@aas.test', password: PASSWORD, turnstileToken: 'x' });
  const { challengeToken } = (await first.json()) as { challengeToken: string };
  const enroll = await jsonReq('/api/auth/mfa/enroll', { challengeToken });
  const { secret } = (await enroll.json()) as { secret: string };
  const code = await hotp(base32Decode(secret), Math.floor(Date.now() / 1000 / 30));
  const confirm = await jsonReq('/api/auth/mfa/enroll/confirm', { challengeToken, code });
  const cookie = (confirm.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
  const body = (await confirm.json()) as { csrfToken: string };
  const next = await hotp(base32Decode(secret), Math.floor(Date.now() / 1000 / 30) + 1);
  const stepUp = await jsonReq('/api/auth/step-up', { code: next }, { Cookie: cookie, 'X-CSRF-Token': body.csrfToken });
  expect(stepUp.status).toBe(200);
  return { cookie, csrf: body.csrfToken };
}

/** Signs in a password-only (non-admin) user and returns their session cookie. */
async function signInPlain(email: string, password: string): Promise<string> {
  const res = await jsonReq('/api/auth/login', { email, password, turnstileToken: 'x' });
  return (res.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
}

const authed = (a: { cookie: string; csrf: string }) => ({ Cookie: a.cookie, 'X-CSRF-Token': a.csrf });

describe('user management', () => {
  it('creates a user and returns a one-time password that works for sign-in', async () => {
    const a = await signInAdmin();
    const created = await jsonReq('/api/users', { email: 'editor@aas.test', name: 'Editor Person', roles: ['editor'] }, authed(a));
    expect(created.status).toBe(201);
    const { temporaryPassword } = (await created.json()) as { temporaryPassword: string };
    expect(temporaryPassword.length).toBeGreaterThan(10);

    const cookie = await signInPlain('editor@aas.test', temporaryPassword);
    expect(cookie).toContain('__Host-aas_session=');
  });

  it('rejects unknown roles and duplicate emails', async () => {
    const a = await signInAdmin();
    const bad = await jsonReq('/api/users', { email: 'x@aas.test', name: 'X Y', roles: ['superuser'] }, authed(a));
    expect(bad.status).toBe(400);
    const dup = await jsonReq('/api/users', { email: 'ADMIN@aas.test', name: 'Other', roles: ['viewer'] }, authed(a));
    expect(dup.status).toBe(409);
  });

  it('suspension ends the user’s sessions at once', async () => {
    const viewerId = await seedUser(db, { email: 'viewer@aas.test', name: 'Viewer', password: PASSWORD, roles: ['viewer'] });
    const viewerCookie = await signInPlain('viewer@aas.test', PASSWORD);
    expect((await req('/api/auth/me', { headers: { Cookie: viewerCookie } })).status).toBe(200);

    const a = await signInAdmin();
    const res = await jsonReq(`/api/users/${viewerId}/status`, { status: 'suspended' }, authed(a));
    expect(res.status).toBe(200);
    expect((await req('/api/auth/me', { headers: { Cookie: viewerCookie } })).status).toBe(401);
  });

  it('changing roles takes effect immediately by ending existing sessions', async () => {
    const viewerId = await seedUser(db, { email: 'v2@aas.test', name: 'V Two', password: PASSWORD, roles: ['viewer'] });
    const cookie = await signInPlain('v2@aas.test', PASSWORD);
    const a = await signInAdmin();
    const res = await req(`/api/users/${viewerId}/roles`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...authed(a) },
      body: JSON.stringify({ roles: ['editor'] }),
    });
    expect(res.status).toBe(200);
    expect((await req('/api/auth/me', { headers: { Cookie: cookie } })).status).toBe(401);
  });

  it('nobody can change their own roles or status', async () => {
    const a = await signInAdmin();
    const roles = await req(`/api/users/${adminId}/roles`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...authed(a) },
      body: JSON.stringify({ roles: ['viewer'] }),
    });
    expect(roles.status).toBe(409);
    const status = await jsonReq(`/api/users/${adminId}/status`, { status: 'suspended' }, authed(a));
    expect(status.status).toBe(409);
  });

  it('two-factor reset must come from a second administrator', async () => {
    const a = await signInAdmin();
    const self = await jsonReq(`/api/users/${adminId}/reset-mfa`, {}, authed(a));
    expect(self.status).toBe(409);

    const otherId = await seedUser(db, { email: 'admin2@aas.test', name: 'Admin Two', password: PASSWORD, roles: ['admin'] });
    await db.prepare('UPDATE users SET mfa_enabled = 1, mfa_secret_enc = ? WHERE id = ?').bind('enc', otherId).run();
    const reset = await jsonReq(`/api/users/${otherId}/reset-mfa`, {}, authed(a));
    expect(reset.status).toBe(200);
    const row = await db.prepare('SELECT mfa_enabled, mfa_secret_enc FROM users WHERE id = ?').bind(otherId).first<{ mfa_enabled: number; mfa_secret_enc: string | null }>();
    expect(row).toEqual({ mfa_enabled: 0, mfa_secret_enc: null });
  });

  it('password reset issues a new temporary password and ends sessions', async () => {
    const memberId = await seedUser(db, { email: 'm@aas.test', name: 'Member', password: PASSWORD, roles: ['viewer'] });
    const cookie = await signInPlain('m@aas.test', PASSWORD);
    const a = await signInAdmin();
    const res = await jsonReq(`/api/users/${memberId}/reset-password`, {}, authed(a));
    const { temporaryPassword } = (await res.json()) as { temporaryPassword: string };
    expect(temporaryPassword).toBeTruthy();
    expect((await req('/api/auth/me', { headers: { Cookie: cookie } })).status).toBe(401);
    expect(await signInPlain('m@aas.test', PASSWORD)).toBe('');
    expect(await signInPlain('m@aas.test', temporaryPassword)).toContain('__Host-aas_session=');
  });

  it('a signed-in user changes their own password and other sessions end', async () => {
    await seedUser(db, { email: 'p@aas.test', name: 'P', password: PASSWORD, roles: ['viewer'] });
    const cookieA = await signInPlain('p@aas.test', PASSWORD);
    const cookieB = await signInPlain('p@aas.test', PASSWORD);
    const csrfRes = await req('/api/auth/me', { headers: { Cookie: cookieA } });
    const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };

    const weak = await jsonReq('/api/users/me/password', { currentPassword: PASSWORD, newPassword: 'short' }, { Cookie: cookieA, 'X-CSRF-Token': csrfToken });
    expect(weak.status).toBe(400);
    const wrong = await jsonReq('/api/users/me/password', { currentPassword: 'nope-nope-nope', newPassword: 'a-new-long-passphrase' }, { Cookie: cookieA, 'X-CSRF-Token': csrfToken });
    expect(wrong.status).toBe(400);
    const ok = await jsonReq('/api/users/me/password', { currentPassword: PASSWORD, newPassword: 'a-new-long-passphrase' }, { Cookie: cookieA, 'X-CSRF-Token': csrfToken });
    expect(ok.status).toBe(200);
    expect((await req('/api/auth/me', { headers: { Cookie: cookieB } })).status).toBe(401);
    expect((await req('/api/auth/me', { headers: { Cookie: cookieA } })).status).toBe(200);
  });

  it('non-admin roles cannot manage users', async () => {
    await seedUser(db, { email: 'ed@aas.test', name: 'Ed', password: PASSWORD, roles: ['editor'] });
    const cookie = await signInPlain('ed@aas.test', PASSWORD);
    const res = await req('/api/users', { headers: { Cookie: cookie } });
    expect(res.status).toBe(403);
  });
});
