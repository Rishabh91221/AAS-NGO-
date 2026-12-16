import { Hono } from 'hono';
import { requireStepUp } from '../security/stepup';
import type { AppEnv, Role } from '../types';
import { hashPassword, randomToken, verifyPassword } from '../lib/crypto';
import { isValidEmail, isValidName, clampText } from '../lib/validate';
import { logAudit } from '../audit';
import { requireCsrf } from '../security/csrf';
import { requirePermission, requireSession } from '../security/session';

const ROLES: Role[] = ['admin', 'editor', 'finance', 'viewer'];
const MIN_PASSWORD = 14;
const MAX_PASSWORD = 256;

export const userRoutes = new Hono<AppEnv>();

userRoutes.use('*', requireSession, requireCsrf);

/** Any signed-in user can change their own password. Other sessions are signed out. */
userRoutes.post('/me/password', async (c) => {
  const body = await c.req.json<{ currentPassword?: string; newPassword?: string }>().catch(() => null);
  const current = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
  const next = typeof body?.newPassword === 'string' ? body.newPassword : '';
  if (next.length < MIN_PASSWORD || next.length > MAX_PASSWORD) return c.json({ error: 'weak_password' }, 400);

  const user = c.get('user');
  const row = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(user.id).first<{ password_hash: string }>();
  if (!row || !(await verifyPassword(current, row.password_hash))) return c.json({ error: 'wrong_password' }, 400);

  await c.env.DB
    .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
    .bind(await hashPassword(next), user.id)
    .run();
  // Keep the current session; end every other one.
  await c.env.DB
    .prepare('DELETE FROM sessions WHERE user_id = ? AND csrf_token <> ?')
    .bind(user.id, c.get('csrfToken'))
    .run();
  await logAudit(c.env.DB, { actorId: user.id, action: 'user.password_changed', entity: 'user', entityId: user.id });
  return c.json({ ok: true });
});

userRoutes.get('/', requirePermission('users.manage'), async (c) => {
  const rows = await c.env.DB
    .prepare(
      `SELECT u.id, u.email, u.name, u.status, u.mfa_enabled, u.created_at,
              (SELECT group_concat(r.role, ', ') FROM user_roles r WHERE r.user_id = u.id) AS roles
         FROM users u ORDER BY u.name`,
    )
    .all();
  return c.json({ users: rows.results });
});

userRoutes.post('/', requirePermission('users.manage'), requireStepUp, async (c) => {
  const body = await c.req.json<{ email?: string; name?: string; roles?: unknown }>().catch(() => null);
  const email = String(body?.email ?? '').trim().toLowerCase();
  const name = clampText(String(body?.name ?? '').trim(), 120);
  const roles = parseRoles(body?.roles);
  if (!isValidEmail(email)) return c.json({ error: 'invalid_email' }, 400);
  if (!isValidName(name)) return c.json({ error: 'invalid_name' }, 400);
  if (!roles) return c.json({ error: 'invalid_roles' }, 400);

  const id = randomToken(12);
  // A one-time password, shown once to the administrator who creates the account.
  // The new user must enrol two-factor sign-in before using the admin console if they hold the admin role.
  const temporaryPassword = randomToken(14);
  try {
    await c.env.DB.batch([
      c.env.DB
        .prepare('INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, ?)')
        .bind(id, email, name, await hashPassword(temporaryPassword)),
      ...roles.map((role) =>
        c.env.DB.prepare('INSERT INTO user_roles (user_id, role) VALUES (?, ?)').bind(id, role),
      ),
    ]);
  } catch {
    return c.json({ error: 'email_taken' }, 409);
  }
  await logAudit(c.env.DB, {
    actorId: c.get('user').id,
    action: 'user.create',
    entity: 'user',
    entityId: id,
    detail: { roles },
  });
  return c.json({ id, temporaryPassword }, 201);
});

userRoutes.put('/:id/roles', requirePermission('users.manage'), requireStepUp, async (c) => {
  const id = c.req.param('id');
  const actor = c.get('user');
  if (id === actor.id) return c.json({ error: 'cannot_change_own_roles' }, 409);
  const body = await c.req.json<{ roles?: unknown }>().catch(() => null);
  const roles = parseRoles(body?.roles);
  if (!roles) return c.json({ error: 'invalid_roles' }, 400);

  const target = await c.env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(id).first();
  if (!target) return c.json({ error: 'not_found' }, 404);
  if (!roles.includes('admin') && (await isLastActiveAdmin(c.env.DB, id))) {
    return c.json({ error: 'last_admin' }, 409);
  }

  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM user_roles WHERE user_id = ?').bind(id),
    ...roles.map((role) => c.env.DB.prepare('INSERT INTO user_roles (user_id, role) VALUES (?, ?)').bind(id, role)),
    // Sessions keep the roles they were issued with, so end them to apply the change at once.
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
  ]);
  await logAudit(c.env.DB, { actorId: actor.id, action: 'user.roles_changed', entity: 'user', entityId: id, detail: { roles } });
  return c.json({ ok: true });
});

userRoutes.post('/:id/status', requirePermission('users.manage'), requireStepUp, async (c) => {
  const id = c.req.param('id');
  const actor = c.get('user');
  if (id === actor.id) return c.json({ error: 'cannot_change_own_status' }, 409);
  const body = await c.req.json<{ status?: string }>().catch(() => null);
  if (body?.status !== 'active' && body?.status !== 'suspended') return c.json({ error: 'invalid_status' }, 400);

  if (body.status === 'suspended' && (await isLastActiveAdmin(c.env.DB, id))) {
    return c.json({ error: 'last_admin' }, 409);
  }
  const result = await c.env.DB.prepare('UPDATE users SET status = ? WHERE id = ?').bind(body.status, id).run();
  if (!result.meta.changes) return c.json({ error: 'not_found' }, 404);
  if (body.status === 'suspended') {
    await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run();
  }
  await logAudit(c.env.DB, { actorId: actor.id, action: `user.${body.status}`, entity: 'user', entityId: id });
  return c.json({ ok: true });
});

/** Administrator sets a new temporary password and ends the user's sessions. */
userRoutes.post('/:id/reset-password', requirePermission('users.manage'), requireStepUp, async (c) => {
  const id = c.req.param('id');
  const actor = c.get('user');
  if (id === actor.id) return c.json({ error: 'use_change_password' }, 409);
  const temporaryPassword = randomToken(14);
  const result = await c.env.DB
    .prepare('UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?')
    .bind(await hashPassword(temporaryPassword), id)
    .run();
  if (!result.meta.changes) return c.json({ error: 'not_found' }, 404);
  await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run();
  await logAudit(c.env.DB, { actorId: actor.id, action: 'user.password_reset', entity: 'user', entityId: id });
  return c.json({ temporaryPassword });
});

/**
 * Lost authenticator device. Another administrator resets two-factor sign-in; the user
 * enrols a new device at their next sign-in. Nobody can reset their own two-factor sign-in.
 */
userRoutes.post('/:id/reset-mfa', requirePermission('users.manage'), requireStepUp, async (c) => {
  const id = c.req.param('id');
  const actor = c.get('user');
  if (id === actor.id) return c.json({ error: 'second_admin_required' }, 409);
  const result = await c.env.DB
    .prepare('UPDATE users SET mfa_enabled = 0, mfa_secret_enc = NULL, mfa_last_step = -1 WHERE id = ?')
    .bind(id)
    .run();
  if (!result.meta.changes) return c.json({ error: 'not_found' }, 404);
  await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run();
  // A reset device must not leave working recovery codes behind.
  await c.env.DB.prepare('DELETE FROM recovery_codes WHERE user_id = ?').bind(id).run();
  await logAudit(c.env.DB, { actorId: actor.id, action: 'user.mfa_reset', entity: 'user', entityId: id });
  return c.json({ ok: true });
});

function parseRoles(input: unknown): Role[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > ROLES.length) return null;
  const unique = [...new Set(input)];
  if (!unique.every((r): r is Role => typeof r === 'string' && (ROLES as string[]).includes(r))) return null;
  return unique;
}

/** True when `userId` is the only active administrator, so removing their admin role would lock everyone out. */
async function isLastActiveAdmin(db: D1Database, userId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT
         EXISTS (SELECT 1 FROM user_roles r JOIN users u ON u.id = r.user_id
                  WHERE r.user_id = ? AND r.role = 'admin' AND u.status = 'active') AS is_admin,
         (SELECT COUNT(*) FROM user_roles r JOIN users u ON u.id = r.user_id
           WHERE r.role = 'admin' AND u.status = 'active' AND u.id <> ?) AS others`,
    )
    .bind(userId, userId)
    .first<{ is_admin: number; others: number }>();
  return !!row && row.is_admin === 1 && row.others === 0;
}
