import { Hono, type Context } from 'hono';
import { getCookie } from 'hono/cookie';
import type { AppEnv, Env, Role } from '../types';
import { hashPassword, randomToken, sha256Hex, verifyPassword } from '../lib/crypto';
import { decryptSecret, encryptSecret } from '../lib/vault';
import { base32Encode, generateSecret, otpauthUri, verifyTotp } from '../security/totp';
import { verifyTurnstile } from '../security/turnstile';
import { clientIp, rateLimit } from '../security/ratelimit';
import { logAudit } from '../audit';
import { alert } from '../lib/alerts';
import { requireCsrf } from '../security/csrf';
import { requireStepUp } from '../security/stepup';
import { reserveMfaAttempt } from '../security/mfa-attempts';
import {
  consumeRecoveryCode,
  generateRecoveryCodes,
  looksLikeRecoveryCode,
  remainingRecoveryCodes,
  storeRecoveryCodes,
} from '../security/recovery';
import {
  clearSessionCookie,
  createSession,
  destroySession,
  requireSession,
  setSessionCookie,
  SESSION_COOKIE,
} from '../security/session';

const LOCK_AFTER_FAILED_LOGINS = 5;
const MAX_LOGIN_BACKOFF_SECONDS = 60;
const CHALLENGE_TTL_SECONDS = 300;
const MAX_CHALLENGE_ATTEMPTS = 5;

type Purpose = 'login' | 'enroll';
interface Challenge {
  userId: string;
  purpose: Purpose;
  attempts: number;
}

export const authRoutes = new Hono<AppEnv>();

authRoutes.post('/login', async (c) => {
  const env = c.env;
  const ip = clientIp(c.req.raw);
  const limit = await rateLimit(env, 'login', ip, 20, 15 * 60);
  if (!limit.allowed) return tooMany(c, limit.retryAfterSeconds);

  const body = await c.req
    .json<{ email?: unknown; password?: unknown; turnstileToken?: unknown }>()
    .catch(() => null);

  const turnstile = await verifyTurnstile(
    env,
    typeof body?.turnstileToken === 'string' ? body.turnstileToken : null,
    ip,
  );
  if (!turnstile.ok) return c.json({ error: 'verification_failed' }, 400);

  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!email || !password || password.length > 256) {
    return c.json({ error: 'invalid_credentials' }, 401);
  }

  const db = env.DB;
  const now = Math.floor(Date.now() / 1000);
  const user = await db
    .prepare(
      `SELECT id, email, name, password_hash, status, failed_logins, locked_until, mfa_enabled
         FROM users WHERE email = ?`,
    )
    .bind(email)
    .first<{
      id: string;
      email: string;
      name: string;
      password_hash: string;
      status: string;
      failed_logins: number;
      locked_until: number | null;
      mfa_enabled: number;
    }>();

  // One generic answer for unknown users, wrong passwords and suspended accounts.
  const generic = () => c.json({ error: 'invalid_credentials' }, 401);

  if (!user) {
    await hashPassword(password);
    return generic();
  }
  if (user.status !== 'active') {
    await verifyPassword(password, user.password_hash);
    return generic();
  }

  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) {
    if (user.locked_until && user.locked_until > now) return generic();
    const updated = await db
      .prepare(
        `UPDATE users
            SET failed_logins = failed_logins + 1,
                locked_until = CASE
                  WHEN failed_logins + 1 >= ? THEN ? + MIN(?, 1 << MIN(6, failed_logins + 1 - ?))
                  ELSE NULL
                END
          WHERE id = ?
          RETURNING failed_logins`,
      )
      .bind(LOCK_AFTER_FAILED_LOGINS, now, MAX_LOGIN_BACKOFF_SECONDS, LOCK_AFTER_FAILED_LOGINS, user.id)
      .first<{ failed_logins: number }>();
    await logAudit(db, { actorId: user.id, action: 'auth.login_failed', entity: 'user', entityId: user.id });
    if (updated?.failed_logins === LOCK_AFTER_FAILED_LOGINS) {
      await alert(env, 'security: progressive sign-in delay enabled', `user ${user.id}, maximum delay ${MAX_LOGIN_BACKOFF_SECONDS} seconds`);
    }
    return generic();
  }
  await db.prepare('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?').bind(user.id).run();

  const roles = await rolesFor(db, user.id);

  // Users with MFA must pass a code. Admins without MFA must enrol before any session is granted.
  if (user.mfa_enabled === 1) {
    const token = await issueChallenge(env.KV, user.id, 'login');
    return c.json({ mfaRequired: true, challengeToken: token });
  }
  if (roles.includes('admin')) {
    const token = await issueChallenge(env.KV, user.id, 'enroll');
    return c.json({ mfaEnrollmentRequired: true, challengeToken: token });
  }

  return finishLogin(c, user.id, user.email, user.name);
});

authRoutes.post('/mfa/verify', async (c) => {
  const body = await c.req.json<{ challengeToken?: unknown; code?: unknown }>().catch(() => null);
  const token = typeof body?.challengeToken === 'string' ? body.challengeToken : '';
  const code = typeof body?.code === 'string' ? body.code.trim() : '';
  const challenge = await loadChallenge(c.env.KV, token);
  if (!challenge || challenge.purpose !== 'login') return c.json({ error: 'invalid_challenge' }, 401);

  const user = await c.env.DB
    .prepare('SELECT id, email, name, mfa_secret_enc, mfa_last_step FROM users WHERE id = ? AND mfa_enabled = 1 AND status = ?')
    .bind(challenge.userId, 'active')
    .first<{ id: string; email: string; name: string; mfa_secret_enc: string; mfa_last_step: number }>();
  if (!user || !user.mfa_secret_enc) return c.json({ error: 'invalid_challenge' }, 401);

  // Reserve the attempt before checking the code, so parallel requests cannot all pass the check.
  if (!(await reserveMfaAttempt(c.env.DB, user.id))) {
    await logAudit(c.env.DB, { actorId: user.id, action: 'auth.mfa_rate_limited', entity: 'user', entityId: user.id });
    return c.json({ error: 'invalid_code' }, 401);
  }

  if (looksLikeRecoveryCode(code)) {
    // A recovery code is single-use. A wrong one counts against the same attempt limit as a TOTP code.
    const redeemed = await consumeRecoveryCode(c.env.DB, user.id, code);
    if (!redeemed) {
      await recordFailedAttempt(c.env, token, challenge, user.id);
      return c.json({ error: 'invalid_code' }, 401);
    }
    await logAudit(c.env.DB, { actorId: user.id, action: 'auth.recovery_code_used', entity: 'user', entityId: user.id });
  } else {
    const step = await checkCode(c.env, token, challenge, user, code, c.env.DB);
    if (step === null) return c.json({ error: 'invalid_code' }, 401);
    await c.env.DB.prepare('UPDATE users SET mfa_last_step = ? WHERE id = ?').bind(step, user.id).run();
  }

  await c.env.KV.delete(challengeKey(token));
  await c.env.DB.prepare('UPDATE users SET mfa_attempts = 0, mfa_attempt_reset_at = NULL WHERE id = ?').bind(user.id).run();
  return finishLogin(c, user.id, user.email, user.name);
});

authRoutes.post('/mfa/enroll', async (c) => {
  const body = await c.req.json<{ challengeToken?: unknown }>().catch(() => null);
  const token = typeof body?.challengeToken === 'string' ? body.challengeToken : '';
  const challenge = await loadChallenge(c.env.KV, token);
  if (!challenge || challenge.purpose !== 'enroll') return c.json({ error: 'invalid_challenge' }, 401);
  if (!c.env.MFA_ENCRYPTION_KEY) return c.json({ error: 'not_configured' }, 500);

  const user = await c.env.DB
    .prepare('SELECT id, email, mfa_enabled FROM users WHERE id = ? AND status = ?')
    .bind(challenge.userId, 'active')
    .first<{ id: string; email: string; mfa_enabled: number }>();
  if (!user || user.mfa_enabled === 1) return c.json({ error: 'invalid_challenge' }, 401);

  const secret = generateSecret();
  const encrypted = await encryptSecret(c.env.MFA_ENCRYPTION_KEY, secret);
  await c.env.DB.prepare('UPDATE users SET mfa_secret_enc = ? WHERE id = ?').bind(encrypted, user.id).run();

  return c.json({
    secret: base32Encode(secret),
    otpauthUri: otpauthUri(c.env.ORG_NAME || 'AAS', user.email, secret),
  });
});

authRoutes.post('/mfa/enroll/confirm', async (c) => {
  const body = await c.req.json<{ challengeToken?: unknown; code?: unknown }>().catch(() => null);
  const token = typeof body?.challengeToken === 'string' ? body.challengeToken : '';
  const code = typeof body?.code === 'string' ? body.code.trim() : '';
  const challenge = await loadChallenge(c.env.KV, token);
  if (!challenge || challenge.purpose !== 'enroll') return c.json({ error: 'invalid_challenge' }, 401);
  if (!c.env.MFA_ENCRYPTION_KEY) return c.json({ error: 'not_configured' }, 500);

  const user = await c.env.DB
    .prepare('SELECT id, email, name, mfa_secret_enc, mfa_enabled FROM users WHERE id = ? AND status = ?')
    .bind(challenge.userId, 'active')
    .first<{ id: string; email: string; name: string; mfa_secret_enc: string | null; mfa_enabled: number }>();
  if (!user || user.mfa_enabled === 1 || !user.mfa_secret_enc) return c.json({ error: 'invalid_challenge' }, 401);

  const step = await checkCode(
    c.env,
    token,
    challenge,
    { id: user.id, mfa_secret_enc: user.mfa_secret_enc, mfa_last_step: -1 },
    code,
    c.env.DB,
  );
  if (step === null) return c.json({ error: 'invalid_code' }, 401);

  await c.env.DB
    .prepare('UPDATE users SET mfa_enabled = 1, mfa_last_step = ? WHERE id = ?')
    .bind(step, user.id)
    .run();
  await c.env.KV.delete(challengeKey(token));
  const recoveryCodes = generateRecoveryCodes();
  await storeRecoveryCodes(c.env.DB, user.id, recoveryCodes);
  await logAudit(c.env.DB, { actorId: user.id, action: 'auth.mfa_enabled', entity: 'user', entityId: user.id });
  // The codes are returned once, here. Only their hashes are stored.
  return finishLogin(c, user.id, user.email, user.name, { recoveryCodes });
});

/** Signed-in user: how many recovery codes are left (the codes themselves are never shown again). */
authRoutes.get('/mfa/recovery-codes', requireSession, async (c) => {
  return c.json({ remaining: await remainingRecoveryCodes(c.env.DB, c.get('user').id) });
});

/** Replaces every recovery code. Needs a current authenticator code (step-up). */
authRoutes.post('/mfa/recovery-codes', requireSession, requireCsrf, requireStepUp, async (c) => {
  const userId = c.get('user').id;
  const recoveryCodes = generateRecoveryCodes();
  await storeRecoveryCodes(c.env.DB, userId, recoveryCodes);
  await logAudit(c.env.DB, { actorId: userId, action: 'auth.recovery_codes_regenerated', entity: 'user', entityId: userId });
  return c.json({ recoveryCodes });
});

/** Public configuration the admin login needs (the Turnstile site key is not secret). */
authRoutes.get('/config', (c) => c.json({ turnstileSiteKey: c.env.TURNSTILE_SITE_KEY || null }));

authRoutes.post('/logout', async (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) await destroySession(c.env.DB, token);
  clearSessionCookie(c);
  return c.json({ ok: true });
});

authRoutes.get('/me', requireSession, (c) => {
  return c.json({ user: c.get('user'), csrfToken: c.get('csrfToken') });
});

// ---- helpers ----

function challengeKey(token: string): string {
  return `chal:${token}`;
}

async function issueChallenge(kv: KVNamespace, userId: string, purpose: Purpose): Promise<string> {
  const token = randomToken(32);
  const value: Challenge = { userId, purpose, attempts: 0 };
  await kv.put(challengeKey(await sha256Hex(token)), JSON.stringify(value), {
    expirationTtl: CHALLENGE_TTL_SECONDS,
  });
  return token;
}

async function loadChallenge(kv: KVNamespace, token: string): Promise<Challenge | null> {
  if (!token) return null;
  const raw = await kv.get(challengeKey(await sha256Hex(token)));
  return raw ? (JSON.parse(raw) as Challenge) : null;
}

/**
 * Checks a TOTP code for a challenge. Counts failed attempts on the challenge
 * and discards it after MAX_CHALLENGE_ATTEMPTS. Returns the accepted time step or null.
 */
async function checkCode(
  env: Env,
  token: string,
  challenge: Challenge,
  user: { id: string; mfa_secret_enc: string; mfa_last_step: number },
  code: string,
  db: D1Database,
): Promise<number | null> {
  void db;
  const key = challengeKey(await sha256Hex(token));
  if (!env.MFA_ENCRYPTION_KEY) return null;

  const secret = await decryptSecret(env.MFA_ENCRYPTION_KEY, user.mfa_secret_enc);
  const step = await verifyTotp(secret, code);
  if (step !== null && step > user.mfa_last_step) return step;

  await recordFailedAttempt(env, token, challenge, user.id);
  return null;
}

/** Counts a failed code against the challenge, and discards the challenge when attempts run out. */
async function recordFailedAttempt(env: Env, token: string, challenge: Challenge, userId: string): Promise<void> {
  const key = challengeKey(await sha256Hex(token));
  const attempts = challenge.attempts + 1;
  if (attempts >= MAX_CHALLENGE_ATTEMPTS) {
    await env.KV.delete(key);
  } else {
    await env.KV.put(key, JSON.stringify({ ...challenge, attempts }), { expirationTtl: CHALLENGE_TTL_SECONDS });
  }
  await logAudit(env.DB, { actorId: userId, action: 'auth.mfa_failed', entity: 'user', entityId: userId });
}

async function rolesFor(db: D1Database, userId: string): Promise<Role[]> {
  const rows = await db.prepare('SELECT role FROM user_roles WHERE user_id = ?').bind(userId).all<{ role: Role }>();
  return rows.results.map((r) => r.role);
}

async function finishLogin(
  c: Context<AppEnv>,
  userId: string,
  email: string,
  name: string,
  extra: Record<string, unknown> = {},
): Promise<Response> {
  const session = await createSession(c.env.DB, userId);
  setSessionCookie(c as never, session.token);
  await logAudit(c.env.DB, { actorId: userId, action: 'auth.login', entity: 'user', entityId: userId });
  // The admin reads the roles straight after sign-in, so the login response carries them as /api/auth/me does.
  const roles = await rolesFor(c.env.DB, userId);
  return c.json({ user: { id: userId, email, name, roles }, csrfToken: session.csrfToken, ...extra });
}

function tooMany(c: Context<AppEnv>, retryAfter: number) {
  return c.json({ error: 'rate_limited' }, 429, { 'Retry-After': String(retryAfter) });
}
