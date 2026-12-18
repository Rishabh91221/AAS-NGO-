// Step-up: sensitive actions need a current two-factor code, not just a signed-in session.
// Passing a code opens a short window (five minutes) during which those actions are allowed.
import type { MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import type { AppEnv } from '../types';
import { sha256Hex } from '../lib/crypto';
import { SESSION_COOKIE } from './session';

export const STEP_UP_SECONDS = 5 * 60;

export const requireStepUp: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE) ?? '';
  const row = await c.env.DB
    .prepare('SELECT step_up_until FROM sessions WHERE token_hash = ?')
    .bind(await sha256Hex(token))
    .first<{ step_up_until: number }>();
  const now = Math.floor(Date.now() / 1000);
  if (!row || row.step_up_until < now) return c.json({ error: 'step_up_required' }, 403);
  await next();
};

export async function grantStepUp(db: D1Database, token: string, now = new Date()): Promise<void> {
  const until = Math.floor(now.getTime() / 1000) + STEP_UP_SECONDS;
  await db.prepare('UPDATE sessions SET step_up_until = ? WHERE token_hash = ?').bind(until, await sha256Hex(token)).run();
}
