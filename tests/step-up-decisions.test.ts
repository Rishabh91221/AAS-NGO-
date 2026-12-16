// The expense and membership decisions are high-risk: they need a current authenticator code.
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv } from './helpers';
import { base32Decode, hotp } from '../src/security/totp';

const PASSWORD = 'a-long-test-passphrase-1';
let db: ReturnType<typeof createTestDb>;
let env: Record<string, unknown>;
beforeEach(async () => {
  db = createTestDb();
  env = testEnv(db);
  await seedUser(db, { email: 'admin@aas.test', name: 'Admin', password: PASSWORD, roles: ['admin'] });
});

const req = (path: string, init: RequestInit = {}) => app.request(path, init, env as never);
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  req(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const counter = (offset = 0) => Math.floor(Date.now() / 1000 / 30) + offset;

async function signIn() {
  const first = await post('/api/auth/login', { email: 'admin@aas.test', password: PASSWORD, turnstileToken: 'x' });
  const { challengeToken } = (await first.json()) as { challengeToken: string };
  const { secret } = (await (await post('/api/auth/mfa/enroll', { challengeToken })).json()) as { secret: string };
  const key = base32Decode(secret);
  const confirm = await post('/api/auth/mfa/enroll/confirm', { challengeToken, code: await hotp(key, counter()) });
  const body = (await confirm.json()) as { csrfToken: string };
  const headers = {
    Cookie: (confirm.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '',
    'X-CSRF-Token': body.csrfToken,
  };
  return { key, headers };
}

describe('step-up for expense decisions', () => {
  it('refuses to decide an expense without a current authenticator code, and allows it with one', async () => {
    const { key, headers } = await signIn();
    const created = await post(
      '/api/accounting/expenses',
      { payee: 'Printer', description: 'Leaflets', amountPaise: 50000, accountCode: '5100' },
      headers,
    );
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    // Without step-up the gate refuses first, before the self-approval rule is even checked.
    const blocked = await post(`/api/accounting/expenses/${id}/decide`, { decision: 'approved' }, headers);
    expect(blocked.status).toBe(403);
    expect(((await blocked.json()) as { error: string }).error).toBe('step_up_required');

    expect((await post('/api/auth/step-up', { code: await hotp(key, counter(1)) }, headers)).status).toBe(200);

    // With step-up the gate passes; the self-approval rule then applies, as it should.
    const allowed = await post(`/api/accounting/expenses/${id}/decide`, { decision: 'approved' }, headers);
    expect(((await allowed.json()) as { error?: string }).error).toBe('self_approval_not_allowed');
  });
});
