import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { randomToken } from '../lib/crypto';
import { logAudit } from '../audit';
import { requireCsrf } from '../security/csrf';
import { requirePermission, requireSession } from '../security/session';
import { findRedirect, validateRedirect } from '../site/redirects';

/** Admin routes for redirects. Changing where a public address goes is a publishing decision, so it needs cms.publish. */
export const redirectRoutes = new Hono<AppEnv>();
redirectRoutes.use('*', requireSession, requireCsrf);

redirectRoutes.get('/', requirePermission('cms.read'), async (c) => {
  const rows = await c.env.DB
    .prepare('SELECT id, from_path, to_path, status_code, created_at FROM redirects ORDER BY from_path LIMIT 500')
    .all();
  return c.json({ redirects: rows.results });
});

redirectRoutes.post('/', requirePermission('cms.publish'), async (c) => {
  const user = c.get('user');
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  const checked = validateRedirect(body ?? {});
  if (!checked.ok) return c.json({ error: 'invalid_redirect', message: checked.error }, 400);
  const { from, to, status } = checked.value;

  // One hop only. Refuse a target that is itself redirected, and a source that another redirect already points at.
  if (!to.startsWith('https://') && (await findRedirect(c.env.DB, to))) {
    return c.json({ error: 'would_create_chain', message: 'The target is itself redirected. Point to the final address.' }, 400);
  }
  const feedsThis = await c.env.DB.prepare('SELECT 1 AS hit FROM redirects WHERE to_path = ?').bind(from).first();
  if (feedsThis) {
    return c.json({ error: 'would_create_chain', message: 'Another redirect already points at this address.' }, 400);
  }

  const taken = await c.env.DB.prepare('SELECT 1 AS hit FROM redirects WHERE from_path = ?').bind(from).first();
  if (taken) return c.json({ error: 'already_redirected' }, 409);

  const id = randomToken(12);
  await c.env.DB
    .prepare('INSERT INTO redirects (id, from_path, to_path, status_code, created_by) VALUES (?, ?, ?, ?, ?)')
    .bind(id, from, to, status, user.id)
    .run();
  await logAudit(c.env.DB, {
    actorId: user.id,
    action: 'redirect.created',
    entity: 'redirect',
    entityId: id,
    detail: { from, to, status },
  });
  return c.json({ id }, 201);
});

redirectRoutes.post('/:id/remove', requirePermission('cms.publish'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const res = await c.env.DB.prepare('DELETE FROM redirects WHERE id = ?').bind(id).run();
  if (!res.meta.changes) return c.json({ error: 'not_found' }, 404);
  await logAudit(c.env.DB, { actorId: user.id, action: 'redirect.removed', entity: 'redirect', entityId: id });
  return c.json({ ok: true });
});
