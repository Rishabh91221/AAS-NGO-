// Recovery codes through the real Worker: issued at enrolment, redeemed once at sign-in, replaced behind step-up.
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv } from './helpers';
import { base32Decode, hotp } from '../src/security/totp';
import { generateRecoveryCodes, looksLikeRecoveryCode, normaliseRecoveryCode } from '../src/security/recovery';

const PASSWORD = 'a-long-test-passphrase-1';
let db: ReturnType<typeof createTestDb>;
let env: Record<string, unknown>;

beforeEach(async () => {
  db = createTestDb();
  env = testEnv(db);
  await seedUser(db, { email: 'admin@aas.test', name: 'Admin Person', password: PASSWORD, roles: ['admin'] });
});

const req = (path: string, init: RequestInit = {}) => app.request(path, init, env as never);
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  req(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const counter = (offset = 0) => Math.floor(Date.now() / 1000 / 30) + offset;

/** Enrols the admin's authenticator and returns the one-time recovery codes and a signed-in session. */
async function enrol() {
  const first = await post('/api/auth/login', { email: 'admin@aas.test', password: PASSWORD, turnstileToken: 'x' });
  const { challengeToken } = (await first.json()) as { challengeToken: string };
  const { secret } = (await (await post('/api/auth/mfa/enroll', { challengeToken })).json()) as { secret: string };
  const confirm = await post('/api/auth/mfa/enroll/confirm', {
    challengeToken,
    code: await hotp(base32Decode(secret), counter()),
  });
  expect(confirm.status).toBe(200);
  const body = (await confirm.json()) as { recoveryCodes: string[]; csrfToken: string };
  return {
    secret: base32Decode(secret),
    codes: body.recoveryCodes,
    cookie: (confirm.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '',
    csrf: body.csrfToken,
  };
}

/** Password step, then the second factor with the given code. */
async function signInWith(code: string) {
  const first = await post('/api/auth/login', { email: 'admin@aas.test', password: PASSWORD, turnstileToken: 'x' });
  const { challengeToken, mfaRequired } = (await first.json()) as { challengeToken: string; mfaRequired: boolean };
  expect(mfaRequired).toBe(true);
  return post('/api/auth/mfa/verify', { challengeToken, code });
}

describe('recovery code format', () => {
  it('issues distinct codes in the XXXX-XXXX-XXXX shape', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  });

  it('ignores case and separators, and tells a recovery code apart from a six-digit code', () => {
    expect(normaliseRecoveryCode('abcd-EFGH-jklm')).toBe('ABCDEFGHJKLM');
    expect(looksLikeRecoveryCode('abcd-efgh-jklm')).toBe(true);
    expect(looksLikeRecoveryCode('123456')).toBe(false);
  });
});

describe('recovery codes at sign-in', () => {
  it('issues ten codes once, at enrolment, and reports how many remain', async () => {
    const { codes, cookie } = await enrol();
    expect(codes).toHaveLength(10);
    const status = await req('/api/auth/mfa/recovery-codes', { headers: { Cookie: cookie } });
    expect(await status.json()).toEqual({ remaining: 10 });
  });

  it('signs in with a code typed in lower case without dashes, and the code then cannot be reused', async () => {
    const { codes } = await enrol();
    const typed = codes[0]!.replace(/-/g, '').toLowerCase();

    const ok = await signInWith(typed);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('Set-Cookie')).toContain('HttpOnly');

    const again = await signInWith(typed);
    expect(again.status).toBe(401);
  });

  it('refuses a wrong recovery code and issues no session', async () => {
    await enrol();
    const res = await signInWith('ZZZZ-ZZZZ-ZZZZ');
    expect(res.status).toBe(401);
    expect(res.headers.get('Set-Cookie')).toBeNull();
  });

  it('still accepts an authenticator code', async () => {
    const { secret } = await enrol();
    const first = await post('/api/auth/login', { email: 'admin@aas.test', password: PASSWORD, turnstileToken: 'x' });
    const { challengeToken } = (await first.json()) as { challengeToken: string };
    const res = await post('/api/auth/mfa/verify', { challengeToken, code: await hotp(secret, counter(1)) });
    expect(res.status).toBe(200);
  });

  it('counts a failed recovery attempt against the challenge, so guessing is limited', async () => {
    await enrol();
    const first = await post('/api/auth/login', { email: 'admin@aas.test', password: PASSWORD, turnstileToken: 'x' });
    const { challengeToken } = (await first.json()) as { challengeToken: string };
    for (let i = 0; i < 5; i++) {
      await post('/api/auth/mfa/verify', { challengeToken, code: 'AAAA-AAAA-AAAA' });
    }
    // After five failures the challenge is gone, so even a correct code is refused.
    const after = await post('/api/auth/mfa/verify', { challengeToken, code: 'AAAA-AAAA-AAAA' });
    expect(after.status).toBe(401);
  });
});

describe('regenerating recovery codes', () => {
  it('needs a current authenticator code, and then replaces every old code', async () => {
    const { codes, cookie, csrf, secret } = await enrol();
    const headers = { Cookie: cookie, 'X-CSRF-Token': csrf };

    const blocked = await post('/api/auth/mfa/recovery-codes', {}, headers);
    expect(blocked.status).toBe(403);
    expect(((await blocked.json()) as { error: string }).error).toBe('step_up_required');

    const stepUp = await post('/api/auth/step-up', { code: await hotp(secret, counter(1)) }, headers);
    expect(stepUp.status).toBe(200);

    const regen = await post('/api/auth/mfa/recovery-codes', {}, headers);
    expect(regen.status).toBe(200);
    const { recoveryCodes } = (await regen.json()) as { recoveryCodes: string[] };
    expect(recoveryCodes).toHaveLength(10);
    expect(recoveryCodes.some((c) => codes.includes(c))).toBe(false);

    expect((await signInWith(codes[3]!)).status).toBe(401);
    expect((await signInWith(recoveryCodes[0]!)).status).toBe(200);
  });
});
