import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import type { AppEnv } from '../types';
import { decryptSecret } from '../lib/vault';
import { logAudit } from '../audit';
import { alert } from '../lib/alerts';
import { verifyTotp } from '../security/totp';
import { requireCsrf } from '../security/csrf';
import { requireSession, SESSION_COOKIE } from '../security/session';
import { clientIp } from '../security/ratelimit';
import { reserveMfaAttempt } from '../security/mfa-attempts';
import { grantStepUp, STEP_UP_SECONDS } from '../security/stepup';

export const stepUpRoutes = new Hono<AppEnv>();

/** Confirms a current authenticator code and opens the step-up window for this session. */
stepUpRoutes.post('/step-up', requireSession, requireCsrf, async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ code?: unknown }>().catch(() => null);
  const code = typeof body?.code === 'string' ? body.code.trim() : '';

  if (!(await reserveMfaAttempt(c.env.DB, user.id))) return c.json({ error: 'rate_limited' }, 429);

  const row = await c.env.DB
    .prepare('SELECT mfa_enabled, mfa_secret_enc, mfa_last_step FROM users WHERE id = ?')
    .bind(user.id)
    .first<{ mfa_enabled: number; mfa_secret_enc: string | null; mfa_last_step: number }>();
  if (!row || row.mfa_enabled !== 1 || !row.mfa_secret_enc || !c.env.MFA_ENCRYPTION_KEY) {
    return c.json({ error: 'mfa_required' }, 409);
  }

  const secret = await decryptSecret(c.env.MFA_ENCRYPTION_KEY, row.mfa_secret_enc);
  const step = await verifyTotp(secret, code);
  if (step === null || step <= row.mfa_last_step) {
    await logAudit(c.env.DB, { actorId: user.id, action: 'auth.step_up_failed', entity: 'user', entityId: user.id, detail: { ip: clientIp(c.req.raw) } });
    await alert(c.env, 'security: step-up code rejected', `user ${user.id}`);
    return c.json({ error: 'invalid_code' }, 401);
  }

  await c.env.DB.prepare('UPDATE users SET mfa_last_step = ? WHERE id = ?').bind(step, user.id).run();
  await grantStepUp(c.env.DB, getCookie(c, SESSION_COOKIE) ?? '');
  await logAudit(c.env.DB, { actorId: user.id, action: 'auth.step_up', entity: 'user', entityId: user.id });
  return c.json({ ok: true, validForSeconds: STEP_UP_SECONDS });
});
