import { randomShard, viewKey } from '../analytics/views';
import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { requireCsrf } from '../security/csrf';
import { requirePermission, requireSession } from '../security/session';
import { clientIp, rateLimit } from '../security/ratelimit';
import { sha256Hex } from '../lib/crypto';

const DAY_MS = 86_400_000;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+){0,39}$/;
const LOCALES = new Set(['en', 'hi']);

function rangeDays(raw: string | undefined): number {
  const value = Number(raw ?? 30);
  return Number.isInteger(value) ? Math.max(7, Math.min(365, value)) : 30;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_CUSTOM_DAYS = 366;

/**
 * Resolves the reporting window. Either a preset (days=7..365) or a custom range (from and to,
 * both YYYY-MM-DD, inclusive, at most 366 days, and never in the future). Invalid custom input is
 * rejected rather than silently replaced, so a report never shows a different period than requested.
 */
function resolveRange(query: { days?: string; from?: string; to?: string }): { ok: true; days: number; since: string; until: string } | { ok: false } {
  const today = dayString(new Date());
  if (query.from !== undefined || query.to !== undefined) {
    const from = query.from ?? '';
    const to = query.to ?? '';
    if (!DATE.test(from) || !DATE.test(to)) return { ok: false };
    if (Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) return { ok: false };
    if (from > to || to > today) return { ok: false };
    const span = Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;
    if (span > MAX_CUSTOM_DAYS) return { ok: false };
    return { ok: true, days: span, since: from, until: to };
  }
  const days = rangeDays(query.days);
  return { ok: true, days, since: dayString(new Date(Date.now() - (days - 1) * DAY_MS)), until: today };
}

const INVALID_RANGE = { error: 'invalid_range', message: 'Use YYYY-MM-DD dates, from on or before to, no future dates, and at most 366 days.' } as const;

function dayString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Public, aggregate-only event collection. It intentionally stores no IP, cookie, user-agent or referrer. */
export const publicAnalyticsRoutes = new Hono<AppEnv>();
publicAnalyticsRoutes.post('/view', async (c) => {
  const origin = c.req.header('Origin');
  let expectedOrigin: string;
  try { expectedOrigin = new URL(c.env.PUBLIC_BASE_URL).origin; } catch { return c.json({ error: 'analytics_unavailable' }, 503); }
  if (!origin || origin !== expectedOrigin) return c.json({ error: 'invalid_origin' }, 403);
  // Temporary, hashed-IP throttling prevents trivial counter inflation without retaining visitor identifiers.
  const ipHash = await sha256Hex(`aas-analytics-v1:${clientIp(c.req.raw)}`);
  const limit = await rateLimit(c.env.KV, 'public-analytics-view', ipHash, 60, 300);
  if (!limit.allowed) return c.json({ error: 'rate_limited' }, 429, { 'Retry-After': String(limit.retryAfterSeconds) });
  const length = Number(c.req.header('Content-Length') ?? 0);
  if (length > 1024) return c.json({ error: 'payload_too_large' }, 413);
  if (!(c.req.header('Content-Type') ?? '').toLowerCase().startsWith('application/json')) return c.json({ error: 'invalid_content_type' }, 415);
  const raw = await c.req.text();
  if (raw.length > 1024) return c.json({ error: 'payload_too_large' }, 413);
  let body: { slug?: unknown; locale?: unknown } | null = null;
  try { body = JSON.parse(raw) as { slug?: unknown; locale?: unknown }; } catch { return c.json({ error: 'invalid_json' }, 400); }
  const slug = typeof body?.slug === 'string' ? body.slug.toLowerCase() : '';
  const locale = typeof body?.locale === 'string' && LOCALES.has(body.locale) ? body.locale : 'en';
  if (!SLUG.test(slug)) return c.json({ error: 'invalid_slug' }, 400);
  const day = dayString(new Date());
  // Counted in a KV shard; the scheduled flush writes the totals to D1 (see src/analytics/views.ts).
  const key = viewKey(day, locale, slug, randomShard());
  const current = Number((await c.env.KV.get(key)) ?? '0');
  await c.env.KV.put(key, String((Number.isFinite(current) ? current : 0) + 1));
  return c.body(null, 204);
});

/** Staff-only reporting endpoints. No visitor-level records are exposed or stored. */
export const analyticsRoutes = new Hono<AppEnv>();
analyticsRoutes.use('*', requireSession, requireCsrf);
analyticsRoutes.get('/overview', requirePermission('cms.read'), async (c) => {
  const range = resolveRange({ days: c.req.query('days'), from: c.req.query('from'), to: c.req.query('to') });
  if (!range.ok) return c.json(INVALID_RANGE, 400);
  const { days, since, until } = range;
  const [views, forms, business, daily] = await Promise.all([
    c.env.DB.prepare(
      `SELECT slug, SUM(views) AS views FROM analytics_content_daily WHERE day >= ? AND day <= ? GROUP BY slug ORDER BY views DESC LIMIT 20`,
    ).bind(since, until).all<{ slug: string; views: number }>(),
    c.env.DB.prepare(
      `SELECT f.key, f.title, SUM(m.submissions) AS submissions FROM analytics_form_daily m
       JOIN form_definitions f ON f.id = m.form_id WHERE m.day >= ? AND day <= ? GROUP BY f.id, f.key, f.title
       ORDER BY submissions DESC LIMIT 20`,
    ).bind(since, until).all<{ key: string; title: string; submissions: number }>(),
    c.env.DB.prepare(
      `SELECT metric, SUM(value) AS total FROM analytics_daily WHERE day >= ? AND day <= ? GROUP BY metric ORDER BY metric`,
    ).bind(since, until).all<{ metric: string; total: number }>(),
    c.env.DB.prepare(
      `SELECT day, SUM(views) AS views FROM analytics_content_daily WHERE day >= ? AND day <= ? GROUP BY day ORDER BY day`,
    ).bind(since, until).all<{ day: string; views: number }>(),
  ]);
  return c.json({ days, since, content: views.results, forms: forms.results, business: business.results, daily: daily.results });
});

analyticsRoutes.get('/forms/:id/submissions-summary', requirePermission('cms.read'), async (c) => {
  const range = resolveRange({ days: c.req.query('days'), from: c.req.query('from'), to: c.req.query('to') });
  if (!range.ok) return c.json(INVALID_RANGE, 400);
  const { days, since, until } = range;
  const row = await c.env.DB.prepare(
    'SELECT COALESCE(SUM(submissions), 0) AS total FROM analytics_form_daily WHERE form_id = ? AND day >= ? AND day <= ?',
  ).bind(c.req.param('id'), since, until).first<{ total: number }>();
  return c.json({ days, total: row?.total ?? 0 });
});

/** Language-wise content performance for the selected range. */
analyticsRoutes.get('/by-locale', requirePermission('cms.read'), async (c) => {
  const range = resolveRange({ days: c.req.query('days'), from: c.req.query('from'), to: c.req.query('to') });
  if (!range.ok) return c.json(INVALID_RANGE, 400);
  const { days, since, until } = range;
  const rows = await c.env.DB
    .prepare(
      `SELECT locale, SUM(views) AS views FROM analytics_content_daily
        WHERE day >= ? AND day <= ? GROUP BY locale ORDER BY views DESC`,
    )
    .bind(since, until)
    .all<{ locale: string; views: number }>();
  return c.json({ days, since, locales: rows.results });
});

/**
 * Traffic trend grouped by day, ISO-style week or month. The grouping expression is chosen from a fixed
 * list, never from user input, so it is safe to place in the SQL text.
 */
const TREND_BUCKETS: Record<string, string> = {
  day: 'day',
  week: "strftime('%Y-W%W', day)",
  month: "strftime('%Y-%m', day)",
};
analyticsRoutes.get('/trend', requirePermission('cms.read'), async (c) => {
  const range = resolveRange({ days: c.req.query('days'), from: c.req.query('from'), to: c.req.query('to') });
  if (!range.ok) return c.json(INVALID_RANGE, 400);
  const grain = c.req.query('grain') ?? 'day';
  const bucket = TREND_BUCKETS[grain];
  if (!bucket) return c.json({ error: 'invalid_grain' }, 400);
  const { days, since, until } = range;
  const rows = await c.env.DB
    .prepare(
      `SELECT ${bucket} AS period, SUM(views) AS views FROM analytics_content_daily
        WHERE day >= ? AND day <= ? GROUP BY period ORDER BY period`,
    )
    .bind(since, until)
    .all<{ period: string; views: number }>();
  return c.json({ days, since, until, grain, periods: rows.results });
});

/**
 * Published pages ranked by views in the range. "Underperforming" means fewer than a tenth of the median
 * published page's views. When the whole site had no views, nothing is flagged, because there is no baseline.
 */
analyticsRoutes.get('/pages', requirePermission('cms.read'), async (c) => {
  const range = resolveRange({ days: c.req.query('days'), from: c.req.query('from'), to: c.req.query('to') });
  if (!range.ok) return c.json(INVALID_RANGE, 400);
  const sort = c.req.query('sort') ?? 'top';
  if (sort !== 'top' && sort !== 'underperforming') return c.json({ error: 'invalid_sort' }, 400);
  const { days, since, until } = range;
  const rows = await c.env.DB
    .prepare(
      `SELECT p.slug, p.lang, p.title, COALESCE(v.views, 0) AS views
         FROM pages p
         LEFT JOIN (
           SELECT slug, locale, SUM(views) AS views FROM analytics_content_daily
            WHERE day >= ? AND day <= ? GROUP BY slug, locale
         ) v ON v.slug = p.slug AND v.locale = p.lang
        WHERE p.published_at IS NOT NULL AND p.archived_at IS NULL
        LIMIT 500`,
    )
    .bind(since, until)
    .all<{ slug: string; lang: string; title: string; views: number }>();
  const pages = rows.results ?? [];
  const sorted = [...pages].map((p) => p.views).sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)]! : 0;
  const threshold = median > 0 ? median * 0.1 : null;
  const list = sort === 'top'
    ? [...pages].sort((a, b) => b.views - a.views || a.title.localeCompare(b.title)).slice(0, 20)
    : threshold === null ? [] : pages.filter((p) => p.views < threshold).sort((a, b) => a.views - b.views).slice(0, 50);
  return c.json({ days, since, until, sort, medianViews: median, pages: list });
});

/**
 * Downloadable CSV of daily content views.
 * Aggregate-only; no visitor identifiers. Requires cms.read.
 */
analyticsRoutes.get('/export.csv', requirePermission('cms.read'), async (c) => {
  const range = resolveRange({ days: c.req.query('days'), from: c.req.query('from'), to: c.req.query('to') });
  if (!range.ok) return c.json(INVALID_RANGE, 400);
  const { days, since, until } = range;
  const rows = await c.env.DB
    .prepare(
      `SELECT day, slug, locale, views FROM analytics_content_daily
        WHERE day >= ? AND day <= ? ORDER BY day DESC, views DESC LIMIT 5000`,
    )
    .bind(since, until)
    .all<{ day: string; slug: string; locale: string; views: number }>();

  const lines = ['day,slug,locale,views'];
  for (const r of rows.results) {
    lines.push([r.day, csvCell(r.slug), r.locale, String(r.views)].join(','));
  }
  const body = '\uFEFF' + lines.join('\r\n') + '\r\n';
  return new Response(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="analytics-content-${since}.csv"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

function csvCell(value: string): string {
  let s = String(value ?? '');
  // Spreadsheets ignore leading spaces and control characters before a formula, so check past them.
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}
