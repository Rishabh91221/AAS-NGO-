import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv, Env, Permission, Role, SessionUser } from '../types';
import { randomToken, sha256Hex } from '../lib/crypto';
import { hasPermission } from './rbac';

export const SESSION_COOKIE = '__Host-aas_session';
const IDLE_TIMEOUT_S = 30 * 60;
const ABSOLUTE_TIMEOUT_S = 8 * 60 * 60;
const LAST_SEEN_WRITE_INTERVAL_S = 60;

export interface NewSession {
  token: string;
  csrfToken: string;
}

export async function createSession(db: D1Database, userId: string): Promise<NewSession> {
  const token = randomToken();
  const csrfToken = randomToken();
  const now = Math.floor(Date.now() / 1000);
  await db
    .prepare(
      'INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind(await sha256Hex(token), userId, csrfToken, now, now, now + ABSOLUTE_TIMEOUT_S)
    .run();
  return { token, csrfToken };
}

/** Looks up the session, enforces idle and absolute expiry, and refreshes last_seen_at. */
export async function resolveSession(
  db: D1Database,
  token: string,
): Promise<{ user: SessionUser; csrfToken: string } | null> {
  const now = Math.floor(Date.now() / 1000);
  const tokenHash = await sha256Hex(token);
  const row = await db
    .prepare(
      `SELECT s.user_id, s.csrf_token, s.last_seen_at, s.expires_at, u.email, u.name, u.status
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?`,
    )
    .bind(tokenHash)
    .first<{
      user_id: string;
      csrf_token: string;
      last_seen_at: number;
      expires_at: number;
      email: string;
      name: string;
      status: string;
    }>();

  if (!row || row.status !== 'active') return null;
  if (now > row.expires_at || now - row.last_seen_at > IDLE_TIMEOUT_S) {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return null;
  }

  if (now - row.last_seen_at >= LAST_SEEN_WRITE_INTERVAL_S) {
    await db
      .prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ? AND last_seen_at <= ?')
      .bind(now, tokenHash, now - LAST_SEEN_WRITE_INTERVAL_S)
      .run();
  }

  const roles = await db
    .prepare('SELECT role FROM user_roles WHERE user_id = ?')
    .bind(row.user_id)
    .all<{ role: Role }>();

  return {
    user: {
      id: row.user_id,
      email: row.email,
      name: row.name,
      roles: roles.results.map((r) => r.role),
    },
    csrfToken: row.csrf_token,
  };
}

export async function destroySession(db: D1Database, token: string): Promise<void> {
  await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
}

export function setSessionCookie(c: Context, token: string): void {
  setCookie(c, SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    maxAge: ABSOLUTE_TIMEOUT_S,
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
}

/** Requires a valid session. Attaches the user and CSRF token to the context. */
export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return c.json({ error: 'unauthenticated' }, 401);
  const session = await resolveSession(c.env.DB, token);
  if (!session) return c.json({ error: 'unauthenticated' }, 401);
  c.set('user', session.user);
  c.set('csrfToken', session.csrfToken);
  await next();
};

/** Requires a permission. Must run after requireSession. */
export function requirePermission(permission: Permission): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = c.get('user');
    if (!user || !hasPermission(user.roles, permission)) {
      return c.json({ error: 'forbidden' }, 403);
    }
    await next();
  };
}

export type { Env };
