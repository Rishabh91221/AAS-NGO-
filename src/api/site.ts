// Site configuration admin API. Editors save drafts and submit them; an administrator who did
// not submit the change approves it with a step-up code, which publishes it to the live site.
import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { logAudit } from '../audit';
import { requireCsrf } from '../security/csrf';
import { requirePermission, requireSession } from '../security/session';
import { requireStepUp } from '../security/stepup';
import { hasPermission } from '../security/rbac';
import {
  approveRecord,
  checkApproval,
  returnRecord,
  REVIEW_ERROR_STATUS,
  submitRecord,
} from '../workflow/review';
import { defaultSiteConfig, validateSiteConfig, type SiteConfig } from '../site/config';
import { layout } from '../site/layout';
import { COPY_DEFAULTS, COPY_GROUP, COPY_KEYS, COPY_VARS } from '../site/copy';
import { HOME_LIST_SPECS } from '../site/home-lists';
import { syncMediaUsage } from '../media/usage';

export const siteAdminRoutes = new Hono<AppEnv>();
siteAdminRoutes.use('*', requireSession, requireCsrf);

interface SiteRow {
  draft_json: string;
  published_json: string | null;
  published_at: number | null;
  review_status: 'draft' | 'submitted' | 'approved';
  review_note: string | null;
  updated_at: number;
}

const readRow = (db: D1Database) =>
  db
    .prepare(
      `SELECT draft_json, published_json, published_at, review_status, review_note, updated_at
         FROM site_config WHERE id = 'site'`,
    )
    .first<SiteRow>();

/** The draft as an editable document. Falls back to the current site text if nothing valid is saved yet. */
function draftOf(row: SiteRow | null, env: AppEnv['Bindings']): { config: SiteConfig; valid: boolean } {
  const fallback = defaultSiteConfig(env);
  if (!row) return { config: fallback, valid: false };
  try {
    const result = validateSiteConfig(JSON.parse(row.draft_json));
    return result.ok ? { config: result.config, valid: true } : { config: fallback, valid: false };
  } catch {
    return { config: fallback, valid: false };
  }
}

function publishedOf(row: SiteRow | null): SiteConfig | null {
  if (!row?.published_json) return null;
  try {
    const result = validateSiteConfig(JSON.parse(row.published_json));
    return result.ok ? result.config : null;
  } catch {
    return null;
  }
}

siteAdminRoutes.get('/', requirePermission('cms.read'), async (c) => {
  const row = await readRow(c.env.DB);
  const draft = draftOf(row, c.env);
  const user = c.get('user');
  return c.json({
    draft: draft.config,
    draftValid: draft.valid,
    published: publishedOf(row),
    publishedAt: row?.published_at ?? null,
    reviewStatus: row?.review_status ?? 'draft',
    reviewNote: row?.review_note ?? null,
    updatedAt: row?.updated_at ?? null,
    canApprove: hasPermission(user.roles, 'cms.publish'),
    // The wording editor: each phrase, its group, the placeholders it may use, and its English default.
    wording: COPY_KEYS.map((key) => ({ key, group: COPY_GROUP[key], vars: COPY_VARS[key], defaultEn: COPY_DEFAULTS[key].en })),
    // The Home sections editor: how each homepage list is described and checked.
    homeSpecs: HOME_LIST_SPECS,
  });
});

siteAdminRoutes.put('/draft', requirePermission('cms.write'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const result = validateSiteConfig(body);
  if (!result.ok) return c.json({ error: 'invalid', errors: result.errors }, 400);

  const logo = result.config.identity.logoMediaId;
  if (logo) {
    const media = await c.env.DB
      .prepare('SELECT id FROM media WHERE id = ? AND consent_recorded = 1 AND consent_revoked_at IS NULL')
      .bind(logo)
      .first();
    if (!media) return c.json({ error: 'invalid', errors: ['The logo must be a photo with recorded consent.'] }, 400);
  }

  const user = c.get('user');
  await c.env.DB
    .prepare(
      `UPDATE site_config SET draft_json = ?, review_status = 'draft', submitted_by = NULL, reviewed_by = NULL,
              review_note = NULL, updated_at = unixepoch(), updated_by = ?
        WHERE id = 'site'`,
    )
    .bind(JSON.stringify(result.config), user.id)
    .run();
  await syncMediaUsage(c.env.DB, 'site_config', 'site', 'draft-logo', logo ? [{ mediaId: logo, fieldKey: 'logo' }] : []);
  await logAudit(c.env.DB, { actorId: user.id, action: 'site.draft', entity: 'site', entityId: 'site' });
  return c.json({ ok: true });
});

/** Renders the draft exactly as the public site would show it. Only staff with cms.read can open it. */
siteAdminRoutes.get('/preview', requirePermission('cms.read'), async (c) => {
  const lang = c.req.query('lang') === 'hi' ? 'hi' : 'en';
  const draft = draftOf(await readRow(c.env.DB), c.env);
  const html = await layout({
    env: c.env,
    lang,
    title: 'Preview',
    path: '/',
    body:
      '<article class="wrap article"><h1>Preview of the draft</h1>' +
      '<p>This shows the draft site settings. Nothing here is public until it is approved and published.</p></article>',
    site: draft.config,
  });
  return c.html(html);
});

siteAdminRoutes.post('/submit', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const row = await readRow(c.env.DB);
  if (!draftOf(row, c.env).valid) return c.json({ error: 'invalid_draft' }, 409);
  const result = await submitRecord(c.env.DB, 'site_config', 'site', user.id);
  if (!result.ok) return c.json({ error: result.error }, REVIEW_ERROR_STATUS[result.error]);
  await logAudit(c.env.DB, { actorId: user.id, action: 'site.submit', entity: 'site', entityId: 'site' });
  return c.json({ ok: true });
});

siteAdminRoutes.post('/approve', requirePermission('cms.publish'), requireStepUp, async (c) => {
  const user = c.get('user');
  const row = await readRow(c.env.DB);
  if (!draftOf(row, c.env).valid) return c.json({ error: 'invalid_draft' }, 409);

  const check = await checkApproval(c.env.DB, 'site_config', 'site', user.id);
  if (!check.ok) return c.json({ error: check.error }, REVIEW_ERROR_STATUS[check.error]);
  const approved = await approveRecord(c.env.DB, 'site_config', 'site', user.id);
  if (!approved.ok) return c.json({ error: approved.error }, REVIEW_ERROR_STATUS[approved.error]);

  // Publish the exact draft that was approved. Any edit since then would have reset the status
  // to draft, so the copy simply does nothing and the caller is told to review again.
  const copied = await c.env.DB
    .prepare(
      `UPDATE site_config SET published_json = draft_json, published_at = unixepoch()
        WHERE id = 'site' AND review_status = 'approved'`,
    )
    .run();
  if (!copied.meta.changes) return c.json({ error: 'changed_during_approval' }, 409);

  const publishedLogo = draftOf(row, c.env).config.identity.logoMediaId;
  await syncMediaUsage(c.env.DB, 'site_config', 'site', 'published-logo', publishedLogo ? [{ mediaId: publishedLogo, fieldKey: 'logo' }] : []);
  await logAudit(c.env.DB, { actorId: user.id, action: 'site.publish', entity: 'site', entityId: 'site' });
  return c.json({ ok: true });
});

siteAdminRoutes.post('/return', requirePermission('cms.publish'), async (c) => {
  const user = c.get('user');
  const body = (await c.req.json().catch(() => null)) as { note?: unknown } | null;
  const note = typeof body?.note === 'string' ? body.note : '';
  const result = await returnRecord(c.env.DB, 'site_config', 'site', user.id, note);
  if (!result.ok) return c.json({ error: result.error }, REVIEW_ERROR_STATUS[result.error]);
  await logAudit(c.env.DB, { actorId: user.id, action: 'site.return', entity: 'site', entityId: 'site' });
  return c.json({ ok: true });
});
