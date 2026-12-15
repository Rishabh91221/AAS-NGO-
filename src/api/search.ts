// Global search across the admin modules. Each result type needs its own permission,
// so a search never reveals records the user could not open.
import { Hono } from 'hono';
import type { AppEnv, Permission } from '../types';
import { requireSession } from '../security/session';
import { hasPermission } from '../security/rbac';

export const searchRoutes = new Hono<AppEnv>();

interface Hit {
  type: string;
  module: string;
  id: string;
  label: string;
  detail: string;
}

searchRoutes.get('/', requireSession, async (c) => {
  const q = (c.req.query('q') ?? '').trim().slice(0, 80);
  if (q.length < 2) return c.json({ results: [] });

  const pattern = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  const user = c.get('user');
  const can = (p: Permission) => hasPermission(user.roles, p);
  const db = c.env.DB;
  const queries: Promise<Hit[]>[] = [];

  const run = (sql: string, map: (r: Record<string, unknown>) => Hit, bindCount: number) =>
    db.prepare(sql).bind(...Array(bindCount).fill(pattern)).all().then((rows) => rows.results.map(map));

  if (can('cms.read')) {
    queries.push(
      run(
        `SELECT id, title AS label, slug AS detail FROM pages WHERE title LIKE ? ESCAPE '\\' OR slug LIKE ? ESCAPE '\\' LIMIT 8`,
        (r) => ({ type: 'Page', module: 'pages', id: String(r.id), label: String(r.label), detail: String(r.detail) }),
        2,
      ),
    );
  }
  if (can('programmes.read')) {
    queries.push(
      run(
        `SELECT id, title_en AS label, slug AS detail FROM projects WHERE title_en LIKE ? ESCAPE '\\' OR slug LIKE ? ESCAPE '\\' LIMIT 8`,
        (r) => ({ type: 'Project', module: 'projects', id: String(r.id), label: String(r.label), detail: String(r.detail) }),
        2,
      ),
      run(
        `SELECT id, title_en AS label, slug AS detail FROM events WHERE title_en LIKE ? ESCAPE '\\' OR slug LIKE ? ESCAPE '\\' LIMIT 8`,
        (r) => ({ type: 'Event', module: 'events', id: String(r.id), label: String(r.label), detail: String(r.detail) }),
        2,
      ),
      run(
        `SELECT id, name AS label, email AS detail FROM volunteers WHERE name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\' LIMIT 8`,
        (r) => ({ type: 'Volunteer', module: 'volunteers', id: String(r.id), label: String(r.label), detail: String(r.detail) }),
        2,
      ),
    );
  }
  if (can('members.decide')) {
    queries.push(
      run(
        `SELECT id, name AS label, email AS detail FROM members WHERE name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\' LIMIT 8`,
        (r) => ({ type: 'Member', module: 'members', id: String(r.id), label: String(r.label), detail: String(r.detail) }),
        2,
      ),
    );
  }
  if (can('users.manage')) {
    queries.push(
      run(
        `SELECT id, name AS label, email AS detail FROM users WHERE name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\' LIMIT 8`,
        (r) => ({ type: 'User', module: 'users', id: String(r.id), label: String(r.label), detail: String(r.detail) }),
        2,
      ),
    );
  }

  const groups = await Promise.all(queries);
  return c.json({ results: groups.flat() });
});
