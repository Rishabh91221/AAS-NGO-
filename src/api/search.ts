// Global search across the admin modules. Each result type needs its own permission,
// so a search never reveals records the user could not open.
import { Hono } from 'hono';
import type { AppEnv, Permission } from '../types';
import { requireSession } from '../security/session';
import { hasPermission } from '../security/rbac';

export const searchRoutes = new Hono<AppEnv>();

export const publicSearchRoutes = new Hono<AppEnv>();

interface PublicHit {
  type: string;
  label: string;
  href: string;
}

/** Published public-content search. It never returns drafts, private records or staff data. */
publicSearchRoutes.get('/', async (c) => {
  const q = (c.req.query('q') ?? '').trim().slice(0, 80);
  const lang = c.req.query('lang') === 'hi' ? 'hi' : 'en';
  if (q.length < 2) return c.json({ results: [] });

  const pattern = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  const db = c.env.DB;
  const [pages, projects, events, stories, people] = await Promise.all([
    db.prepare(
      `SELECT slug, title AS label FROM pages
       WHERE lang = ? AND published_at IS NOT NULL AND archived_at IS NULL
         AND (title LIKE ? ESCAPE '\\' OR slug LIKE ? ESCAPE '\\')
       ORDER BY title LIMIT 8`,
    ).bind(lang, pattern, pattern).all<{ slug: string; label: string }>(),
    db.prepare(
      `SELECT slug, title_en, title_hi FROM projects
       WHERE status = 'published'
         AND ((? = 'hi' AND (title_hi LIKE ? ESCAPE '\\' OR slug LIKE ? ESCAPE '\\'))
           OR (? = 'en' AND (title_en LIKE ? ESCAPE '\\' OR slug LIKE ? ESCAPE '\\')))
       ORDER BY title_en LIMIT 8`,
    ).bind(lang, pattern, pattern, lang, pattern, pattern).all<{ slug: string; title_en: string; title_hi: string | null }>(),
    db.prepare(
      `SELECT slug, title_en, title_hi FROM events
       WHERE status = 'published'
         AND ((? = 'hi' AND (title_hi LIKE ? ESCAPE '\\' OR slug LIKE ? ESCAPE '\\'))
           OR (? = 'en' AND (title_en LIKE ? ESCAPE '\\' OR slug LIKE ? ESCAPE '\\')))
       ORDER BY starts_at DESC LIMIT 8`,
    ).bind(lang, pattern, pattern, lang, pattern, pattern).all<{ slug: string; title_en: string; title_hi: string | null }>(),
    db.prepare(
      `SELECT slug, title_en, title_hi FROM stories
       WHERE review_status = 'approved'
         AND ((? = 'hi' AND (title_hi LIKE ? ESCAPE '\\' OR slug LIKE ? ESCAPE '\\'))
           OR (? = 'en' AND (title_en LIKE ? ESCAPE '\\' OR slug LIKE ? ESCAPE '\\')))
       ORDER BY updated_at DESC LIMIT 8`,
    ).bind(lang, pattern, pattern, lang, pattern, pattern).all<{ slug: string; title_en: string; title_hi: string | null }>(),
    db.prepare(
      `SELECT name_en, name_hi FROM public_profiles
       WHERE review_status = 'approved'
         AND ((? = 'hi' AND (name_hi LIKE ? ESCAPE '\\'))
           OR (? = 'en' AND (name_en LIKE ? ESCAPE '\\')))
       ORDER BY sort_order LIMIT 8`,
    ).bind(lang, pattern, lang, pattern).all<{ name_en: string; name_hi: string | null }>(),
  ]);

  const results: PublicHit[] = [];
  for (const row of pages.results) results.push({ type: lang === 'hi' ? 'पृष्ठ' : 'Page', label: row.label, href: `/s/${lang}/${row.slug}` });
  for (const row of projects.results) results.push({ type: lang === 'hi' ? 'कार्यक्रम' : 'Programme', label: lang === 'hi' ? (row.title_hi || row.title_en) : row.title_en, href: `/s/${lang}/projects/${row.slug}` });
  for (const row of events.results) results.push({ type: lang === 'hi' ? 'कार्यक्रम' : 'Event', label: lang === 'hi' ? (row.title_hi || row.title_en) : row.title_en, href: `/s/${lang}/events#${row.slug}` });
  for (const row of stories.results) results.push({ type: lang === 'hi' ? 'कहानी' : 'Story', label: lang === 'hi' ? (row.title_hi || row.title_en) : row.title_en, href: `/s/${lang}/stories/${row.slug}` });
  for (const row of people.results) results.push({ type: lang === 'hi' ? 'व्यक्ति' : 'Person', label: lang === 'hi' ? (row.name_hi || row.name_en) : row.name_en, href: `/s/${lang}/people` });

  c.header('Cache-Control', 'private, no-store');
  return c.json({ results: results.slice(0, 24) });
});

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
