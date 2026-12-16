import { enqueueEvent } from '../events/outbox';
import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { randomToken } from '../lib/crypto';
import { escapeHtml, isValidLang, isValidSlug } from '../lib/escape';
import { mediaReferences, parseStoredBlocks } from '../studio/blocks';
import { renderPageBlocks } from '../studio/render';
import { layout } from '../site/layout';
import { copyOf, loadPublishedConfig } from '../site/config';
import { logAudit } from '../audit';
import { requireCsrf } from '../security/csrf';
import { requirePermission, requireSession } from '../security/session';
import { requireStepUp } from '../security/stepup';
import { syncMediaUsage } from '../media/usage';
import { hasUnverifiedMarker } from '../site/publish-guard';

const MAX_TITLE = 200;
const MAX_BODY = 50_000;

export const cmsRoutes = new Hono<AppEnv>();

cmsRoutes.use('*', requireSession, requireCsrf);

const SEO_TITLE_MAX = 70;
const SEO_DESCRIPTION_MAX = 160;

/** Search and share details. Empty fields are stored as NULL, so the page falls back to its own title. */
async function parseSeo(
  db: D1Database,
  raw: Record<string, unknown>,
): Promise<{ ok: true; value: { title: string | null; description: string | null; imageId: string | null } } | { ok: false; error: string }> {
  const title = typeof raw.seoTitle === 'string' ? raw.seoTitle.trim() : '';
  const description = typeof raw.seoDescription === 'string' ? raw.seoDescription.trim() : '';
  const imageId = typeof raw.seoImageMediaId === 'string' ? raw.seoImageMediaId.trim() : '';
  if (title.length > SEO_TITLE_MAX) return { ok: false, error: 'seo_title_too_long' };
  if (description.length > SEO_DESCRIPTION_MAX) return { ok: false, error: 'seo_description_too_long' };
  if (imageId) {
    const ok = await db.prepare('SELECT id FROM media WHERE id = ? AND consent_recorded = 1 AND consent_revoked_at IS NULL').bind(imageId).first();
    if (!ok) return { ok: false, error: 'media_not_consented' };
  }
  return { ok: true, value: { title: title || null, description: description || null, imageId: imageId || null } };
}

/** Plain-text paragraphs, escaped, for a draft that has no studio blocks. */
function draftParagraphs(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p)}</p>`)
    .join('');
}

cmsRoutes.get('/pages', requirePermission('cms.read'), async (c) => {
  const status = (c.req.query('status') ?? 'active').toLowerCase();
  const archivedOnly = status === 'archived';
  const includeArchived = status === 'all';
  const rows = await c.env.DB
    .prepare(
      `SELECT p.id, p.slug, p.lang, p.title, p.published_at, p.updated_at, p.review_status, p.publish_at,
              p.archived_at, p.archived_by, au.name AS archived_by_name,
              p.restored_at, p.restored_by, ru.name AS restored_by_name,
              (p.published_body IS NOT NULL AND p.published_body <> p.draft_body) AS has_unpublished_changes,
              EXISTS (SELECT 1 FROM pages c WHERE c.slug = p.slug AND c.lang <> p.lang) AS has_counterpart,
              (instr(lower(p.draft_body), lower('[Verify before publishing]')) > 0
               OR instr(p.draft_body, '[प्रकाशित करने से पहले सत्यापित करें]') > 0) AS has_verification_marker
         FROM pages p
         LEFT JOIN users au ON au.id = p.archived_by
         LEFT JOIN users ru ON ru.id = p.restored_by
        WHERE (? = 1 AND p.archived_at IS NOT NULL)
           OR (? = 1)
           OR (p.archived_at IS NULL)
        ORDER BY p.slug, p.lang`,
    )
    .bind(archivedOnly ? 1 : 0, includeArchived ? 1 : 0)
    .all();
  return c.json({ pages: rows.results });
});

cmsRoutes.get('/pages/:id', requirePermission('cms.read'), async (c) => {
  const page = await c.env.DB.prepare('SELECT * FROM pages WHERE id = ?').bind(c.req.param('id')).first();
  if (!page) return c.json({ error: 'not_found' }, 404);
  return c.json({ page });
});

cmsRoutes.post('/pages', requirePermission('cms.write'), async (c) => {
  const input = await readPageInput(c.req.raw);
  if (!input.ok) return c.json({ error: input.error }, 400);

  const id = randomToken(12);
  const user = c.get('user');
  try {
    await c.env.DB
      .prepare(
        'INSERT INTO pages (id, slug, lang, title, draft_body, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, unixepoch(), ?)',
      )
      .bind(id, input.slug, input.lang, input.title, input.body, user.id)
      .run();
  } catch {
    return c.json({ error: 'slug_taken_for_language' }, 409);
  }
  await logAudit(c.env.DB, { actorId: user.id, action: 'page.create', entity: 'page', entityId: id });
  return c.json({ id }, 201);
});

cmsRoutes.put('/pages/:id', requirePermission('cms.write'), async (c) => {
  const id = c.req.param('id');
  const raw = (await c.req.raw.clone().json().catch(() => ({}))) as Record<string, unknown>;
  if (typeof raw.expectedVersion !== 'number' || !Number.isSafeInteger(raw.expectedVersion) || raw.expectedVersion < 0) {
    return c.json({ error: 'invalid_version' }, 400);
  }
  const expectedVersion = raw.expectedVersion;
  const seo = await parseSeo(c.env.DB, raw);
  if (!seo.ok) return c.json({ error: seo.error }, 400);
  const input = await readPageInput(c.req.raw, { requireSlug: false });
  if (!input.ok) return c.json({ error: input.error }, 400);

  const user = c.get('user');
  // Save the previous draft as a revision before overwriting it.
  const current = await c.env.DB
    .prepare('SELECT title, draft_body, draft_blocks, template, content_version FROM pages WHERE id = ?')
    .bind(id)
    .first<{ title: string; draft_body: string; draft_blocks: string | null; template: string; content_version: number }>();
  if (!current) return c.json({ error: 'not_found' }, 404);
  if (current.content_version !== expectedVersion) return c.json({ error: 'edit_conflict' }, 409);

  const saved = await c.env.DB.batch([
    c.env.DB
      .prepare(
        'INSERT INTO page_revisions (id, page_id, title, body, created_by, draft_blocks, template) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(randomToken(12), id, current.title, current.draft_body, user.id, current.draft_blocks, current.template),
    c.env.DB
      // Any edit after review returns the page to draft: the approver must review the new text.
      .prepare(
        `UPDATE pages SET title = ?, draft_body = ?, draft_blocks = NULL, seo_title = ?, seo_description = ?, seo_image_media_id = ?,
                content_version = content_version + 1,
                updated_at = unixepoch(), updated_by = ?,
                review_status = 'draft', submitted_by = NULL, publish_at = NULL
          WHERE id = ? AND content_version = ?`,
      )
      .bind(input.title, input.body, seo.value.title, seo.value.description, seo.value.imageId, user.id, id, expectedVersion),
  ]);
  if (!saved[1]?.meta.changes) return c.json({ error: 'edit_conflict' }, 409);
  await syncMediaUsage(c.env.DB, 'page', id, 'draft-seo', seo.value.imageId ? [{ mediaId: seo.value.imageId, fieldKey: 'image' }] : []);
  await syncMediaUsage(c.env.DB, 'page', id, 'draft-studio', []);
  await logAudit(c.env.DB, { actorId: user.id, action: 'page.save_draft', entity: 'page', entityId: id });
  return c.json({ ok: true, contentVersion: expectedVersion + 1 });
});

/** Sets or clears the hero photo on a page. A page in review goes back to draft, like any other change. */
cmsRoutes.put('/pages/:id/hero', requirePermission('cms.write'), async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const body = await c.req.json<{ heroMediaId?: unknown }>().catch(() => null);
  const heroId = typeof body?.heroMediaId === 'string' && body.heroMediaId ? body.heroMediaId : null;
  if (heroId) {
    const ok = await c.env.DB.prepare('SELECT id FROM media WHERE id = ? AND consent_recorded = 1 AND consent_revoked_at IS NULL').bind(heroId).first();
    if (!ok) return c.json({ error: 'media_not_consented' }, 400);
  }
  const result = await c.env.DB
    .prepare(
      `UPDATE pages SET hero_media_id = ?, updated_at = unixepoch(), updated_by = ?,
              review_status = 'draft', submitted_by = NULL, publish_at = NULL
        WHERE id = ?`,
    )
    .bind(heroId, user.id, id)
    .run();
  if (!result.meta.changes) return c.json({ error: 'not_found' }, 404);
  await syncMediaUsage(c.env.DB, 'page', id, 'draft-hero', heroId ? [{ mediaId: heroId, fieldKey: 'image' }] : []);
  await logAudit(c.env.DB, { actorId: user.id, action: 'page.set_hero', entity: 'page', entityId: id });
  return c.json({ ok: true });
});

/** Puts an earlier revision back into the draft. The current draft is kept as a revision first, so nothing is lost. */
cmsRoutes.post('/pages/:id/restore/:revId', requirePermission('cms.write'), async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const body = await c.req.json<{ expectedVersion?: unknown }>().catch(() => null);
  if (typeof body?.expectedVersion !== 'number' || !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
    return c.json({ error: 'invalid_version' }, 400);
  }
  const expectedVersion = body.expectedVersion;
  const rev = await c.env.DB
    .prepare('SELECT title, body, draft_blocks, template FROM page_revisions WHERE id = ? AND page_id = ?')
    .bind(c.req.param('revId'), id)
    .first<{ title: string; body: string; draft_blocks: string | null; template: string | null }>();
  if (!rev) return c.json({ error: 'not_found' }, 404);
  const current = await c.env.DB
    .prepare('SELECT title, draft_body, draft_blocks, template, content_version FROM pages WHERE id = ?')
    .bind(id)
    .first<{ title: string; draft_body: string; draft_blocks: string | null; template: string; content_version: number }>();
  if (!current) return c.json({ error: 'not_found' }, 404);
  if (current.content_version !== expectedVersion) return c.json({ error: 'edit_conflict' }, 409);
  const restoredBlocks = parseStoredBlocks(rev.draft_blocks);
  const template = restoredBlocks && ['article', 'landing', 'narrow'].includes(rev.template ?? '')
    ? rev.template
    : current.template;
  const saved = await c.env.DB.batch([
    c.env.DB
      .prepare(
        'INSERT INTO page_revisions (id, page_id, title, body, created_by, draft_blocks, template) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(randomToken(12), id, current.title, current.draft_body, user.id, current.draft_blocks, current.template),
    c.env.DB
      .prepare(
        `UPDATE pages SET title = ?, draft_body = ?, draft_blocks = ?, template = ?, content_version = content_version + 1,
                updated_at = unixepoch(), updated_by = ?,
                review_status = 'draft', submitted_by = NULL, publish_at = NULL
          WHERE id = ? AND content_version = ?`,
      )
      .bind(rev.title, rev.body, restoredBlocks ? rev.draft_blocks : null, template, user.id, id, expectedVersion),
  ]);
  if (!saved[1]?.meta.changes) return c.json({ error: 'edit_conflict' }, 409);
  await syncMediaUsage(c.env.DB, 'page', id, 'draft-studio', restoredBlocks ? mediaReferences(restoredBlocks) : []);
  await logAudit(c.env.DB, { actorId: user.id, action: 'page.restore', entity: 'page', entityId: id });
  return c.json({ ok: true, contentVersion: expectedVersion + 1 });
});

/** Draft preview for editors. Shows the draft as visitors would see it, and is never indexed. */
cmsRoutes.get('/pages/:id/preview', requirePermission('cms.read'), async (c) => {
  const page = await c.env.DB
    .prepare('SELECT title, slug, lang, template, draft_body, draft_blocks FROM pages WHERE id = ?')
    .bind(c.req.param('id'))
    .first<{ title: string; slug: string; lang: string; template: string; draft_body: string; draft_blocks: string | null }>();
  if (!page) return c.json({ error: 'not_found' }, 404);
  const lang: 'en' | 'hi' = page.lang === 'hi' ? 'hi' : 'en';
  const cfg = await loadPublishedConfig(c.env);
  const blocks = parseStoredBlocks(page.draft_blocks);
  const content = blocks
    ? await renderPageBlocks(c.env.DB, blocks, copyOf(cfg, lang), lang)
    : draftParagraphs(page.draft_body);
  const body = `<div class="preview-banner" role="status"><strong>Draft preview.</strong> Visitors cannot see this version until it is approved and published.</div>
    <header class="page-hero"><div class="wrap page-hero__inner"><h1>${escapeHtml(page.title)}</h1></div></header>
    <article class="wrap article article--editorial${page.template === 'narrow' ? ' narrow' : ''}">${content}</article>`;
  return c.html(
    await layout({
      env: c.env,
      lang,
      title: page.title,
      path: `/${page.slug}`,
      body,
      extraHead: '<meta name="robots" content="noindex">',
    }),
  );
});

/** Editor sends a draft for review. */
cmsRoutes.post('/pages/:id/submit', requirePermission('cms.write'), async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const result = await c.env.DB
    .prepare(
      `UPDATE pages SET review_status = 'in_review', submitted_by = ?, review_note = NULL
        WHERE id = ? AND review_status = 'draft' AND draft_body <> ''`,
    )
    .bind(user.id, id)
    .run();
  if (!result.meta.changes) return c.json({ error: 'cannot_submit' }, 409);
  await logAudit(c.env.DB, { actorId: user.id, action: 'page.submit', entity: 'page', entityId: id });
  await enqueueEvent(c.env.DB, 'content.submitted', { pageId: id, submittedBy: user.id });
  return c.json({ ok: true });
});

/** Approver returns a page to its author with a note. */
cmsRoutes.post('/pages/:id/reject', requirePermission('cms.publish'), async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const body = await c.req.json<{ note?: unknown }>().catch(() => null);
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 500) : '';
  if (!note) return c.json({ error: 'note_required' }, 400);
  const result = await c.env.DB
    .prepare(
      `UPDATE pages SET review_status = 'draft', submitted_by = NULL, review_note = ?, publish_at = NULL
        WHERE id = ? AND review_status IN ('in_review', 'scheduled')`,
    )
    .bind(note, id)
    .run();
  if (!result.meta.changes) return c.json({ error: 'not_in_review' }, 409);
  await logAudit(c.env.DB, { actorId: user.id, action: 'page.reject', entity: 'page', entityId: id });
  return c.json({ ok: true });
});

/** Remove the live version without deleting the draft or its revision history. */
cmsRoutes.post('/pages/:id/unpublish', requirePermission('cms.publish'), requireStepUp, async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const result = await c.env.DB.prepare(
    `UPDATE pages SET published_title = NULL, published_body = NULL, published_blocks = NULL,
            published_template = NULL, published_hero_media_id = NULL, published_seo_title = NULL,
            published_seo_description = NULL, published_seo_image_media_id = NULL, published_at = NULL,
            review_status = 'draft', submitted_by = NULL, publish_at = NULL
      WHERE id = ? AND published_at IS NOT NULL`,
  ).bind(id).run();
  if (!result.meta.changes) return c.json({ error: 'not_published_or_not_found' }, 409);
  await Promise.all([
    syncMediaUsage(c.env.DB, 'page', id, 'published-studio', []),
    syncMediaUsage(c.env.DB, 'page', id, 'published-seo', []),
    syncMediaUsage(c.env.DB, 'page', id, 'published-hero', []),
  ]);
  await logAudit(c.env.DB, { actorId: user.id, action: 'page.unpublish', entity: 'page', entityId: id });
  return c.json({ ok: true });
});

/**
 * Publish now. Approval rules: the page must be in review, and the approver must not be
 * the person who submitted it. Publishing is a sensitive action, so it needs step-up.
 */
cmsRoutes.post('/pages/:id/publish', requirePermission('cms.publish'), requireStepUp, async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const check = await approvalCheck(c.env.DB, id, user.id);
  if (check) return c.json({ error: check }, 409);
  const guarded = await c.env.DB
    .prepare('SELECT title, draft_body, draft_blocks, seo_title, seo_description FROM pages WHERE id = ?')
    .bind(id)
    .first<{ title: string; draft_body: string; draft_blocks: string | null; seo_title: string | null; seo_description: string | null }>();
  if (guarded && hasUnverifiedMarker(guarded.title, guarded.draft_body, guarded.draft_blocks, guarded.seo_title, guarded.seo_description)) {
    return c.json({ error: 'unverified_content' }, 409);
  }

  const result = await c.env.DB
    .prepare(
      `UPDATE pages SET published_title = title, published_body = draft_body, published_blocks = draft_blocks, published_template = template, published_hero_media_id = hero_media_id, published_seo_title = seo_title, published_seo_description = seo_description, published_seo_image_media_id = seo_image_media_id, published_at = unixepoch(),
              review_status = 'draft', submitted_by = NULL, publish_at = NULL
        WHERE id = ? AND review_status = 'in_review' AND draft_body <> ''`,
    )
    .bind(id)
    .run();
  if (!result.meta.changes) return c.json({ error: 'not_found_or_empty' }, 404);
  const publishedMedia = await c.env.DB.prepare('SELECT published_blocks, published_seo_image_media_id, published_hero_media_id FROM pages WHERE id = ?')
    .bind(id).first<{ published_blocks: string | null; published_seo_image_media_id: string | null; published_hero_media_id: string | null }>();
  const publishedBlocks = parseStoredBlocks(publishedMedia?.published_blocks ?? null) ?? [];
  await syncMediaUsage(c.env.DB, 'page', id, 'published-studio', publishedBlocks.flatMap((block, index) => block.type === 'image' ? [{ mediaId: block.mediaId, fieldKey: `block-${index}` }] : []));
  await syncMediaUsage(c.env.DB, 'page', id, 'published-seo', publishedMedia?.published_seo_image_media_id ? [{ mediaId: publishedMedia.published_seo_image_media_id, fieldKey: 'image' }] : []);
  await syncMediaUsage(c.env.DB, 'page', id, 'published-hero', publishedMedia?.published_hero_media_id ? [{ mediaId: publishedMedia.published_hero_media_id, fieldKey: 'image' }] : []);
  await logAudit(c.env.DB, { actorId: user.id, action: 'page.publish', entity: 'page', entityId: id });
  // Advisory only: publishing still succeeds. Staff see the warning and can create the other-language version.
  const counterpart = await c.env.DB
    .prepare('SELECT 1 AS found FROM pages WHERE slug = (SELECT slug FROM pages WHERE id = ?) AND lang <> (SELECT lang FROM pages WHERE id = ?) LIMIT 1')
    .bind(id, id)
    .first();
  return c.json({ ok: true, warnings: counterpart ? [] : ['no_counterpart'] });
});

/** Approve and schedule. The cron job publishes the page at publishAt. */
cmsRoutes.post('/pages/:id/schedule', requirePermission('cms.publish'), requireStepUp, async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const body = await c.req.json<{ publishAt?: unknown }>().catch(() => null);
  const when = typeof body?.publishAt === 'string' ? Date.parse(body.publishAt) : Number.NaN;
  const now = Date.now();
  if (Number.isNaN(when) || when < now + 60_000 || when > now + 366 * 86_400_000) {
    return c.json({ error: 'invalid_publish_time' }, 400);
  }
  const check = await approvalCheck(c.env.DB, id, user.id);
  if (check) return c.json({ error: check }, 409);
  const guarded = await c.env.DB
    .prepare('SELECT title, draft_body, draft_blocks, seo_title, seo_description FROM pages WHERE id = ?')
    .bind(id)
    .first<{ title: string; draft_body: string; draft_blocks: string | null; seo_title: string | null; seo_description: string | null }>();
  if (guarded && hasUnverifiedMarker(guarded.title, guarded.draft_body, guarded.draft_blocks, guarded.seo_title, guarded.seo_description)) {
    return c.json({ error: 'unverified_content' }, 409);
  }

  const result = await c.env.DB
    .prepare(
      `UPDATE pages SET review_status = 'scheduled', publish_at = ?
        WHERE id = ? AND review_status = 'in_review' AND draft_body <> ''`,
    )
    .bind(Math.floor(when / 1000), id)
    .run();
  if (!result.meta.changes) return c.json({ error: 'not_found_or_empty' }, 404);
  await logAudit(c.env.DB, {
    actorId: user.id,
    action: 'page.schedule',
    entity: 'page',
    entityId: id,
    detail: { publishAt: new Date(when).toISOString() },
  });
  return c.json({ ok: true });
});

/** Returns an error code if the page cannot be approved by this user, or null if it can. */
async function approvalCheck(db: D1Database, id: string, approverId: string): Promise<string | null> {
  const page = await db
    .prepare('SELECT review_status, submitted_by FROM pages WHERE id = ?')
    .bind(id)
    .first<{ review_status: string; submitted_by: string | null }>();
  if (!page) return 'not_found';
  if (page.review_status !== 'in_review') return 'needs_review';
  if (page.submitted_by === approverId) return 'self_approval_not_allowed';
  return null;
}

/** Soft-archive a page. Public rendering and default lists exclude archived pages.
 *  History and revisions are retained. Requires confirmation via step-up for safety. */
cmsRoutes.post('/pages/:id/archive', requirePermission('cms.publish'), requireStepUp, async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const result = await c.env.DB
    .prepare(
      `UPDATE pages
          SET archived_at = unixepoch(), archived_by = ?,
              review_status = 'draft', submitted_by = NULL, publish_at = NULL
        WHERE id = ? AND archived_at IS NULL`,
    )
    .bind(user.id, id)
    .run();
  if (!result.meta.changes) return c.json({ error: 'not_found_or_already_archived' }, 404);
  await logAudit(c.env.DB, { actorId: user.id, action: 'page.archive', entity: 'page', entityId: id });
  return c.json({ ok: true });
});

/** Restore an archived page. Returns it to draft so it must be re-reviewed before becoming public. */
cmsRoutes.post('/pages/:id/restore', requirePermission('cms.publish'), requireStepUp, async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const result = await c.env.DB
    .prepare(
      `UPDATE pages
          SET archived_at = NULL, restored_at = unixepoch(), restored_by = ?,
              review_status = 'draft', submitted_by = NULL, publish_at = NULL
        WHERE id = ? AND archived_at IS NOT NULL`,
    )
    .bind(user.id, id)
    .run();
  if (!result.meta.changes) return c.json({ error: 'not_found_or_not_archived' }, 404);
  await logAudit(c.env.DB, { actorId: user.id, action: 'page.restore', entity: 'page', entityId: id });
  return c.json({ ok: true });
});

cmsRoutes.get('/pages/:id/revisions', requirePermission('cms.read'), async (c) => {
  const rows = await c.env.DB
    .prepare('SELECT id, title, created_at, created_by FROM page_revisions WHERE page_id = ? ORDER BY created_at DESC LIMIT 50')
    .bind(c.req.param('id'))
    .all();
  return c.json({ revisions: rows.results });
});

cmsRoutes.get('/pages/:id/revisions/:revId', requirePermission('cms.read'), async (c) => {
  const revision = await c.env.DB
    .prepare('SELECT id, title, body, draft_blocks, template, created_at, created_by FROM page_revisions WHERE page_id = ? AND id = ?')
    .bind(c.req.param('id'), c.req.param('revId'))
    .first();
  if (!revision) return c.json({ error: 'not_found' }, 404);
  return c.json({ revision });
});

async function readPageInput(
  req: Request,
  opts: { requireSlug?: boolean } = { requireSlug: true },
): Promise<
  | { ok: true; slug: string; lang: 'en' | 'hi'; title: string; body: string }
  | { ok: false; error: string }
> {
  const data = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!data) return { ok: false, error: 'invalid_json' };

  const slug = typeof data.slug === 'string' ? data.slug : '';
  const lang = typeof data.lang === 'string' ? data.lang : '';
  const title = typeof data.title === 'string' ? data.title.trim() : '';
  const body = typeof data.body === 'string' ? data.body : '';

  if (opts.requireSlug && !isValidSlug(slug)) return { ok: false, error: 'invalid_slug' };
  if (opts.requireSlug && !isValidLang(lang)) return { ok: false, error: 'invalid_lang' };
  if (!title || title.length > MAX_TITLE) return { ok: false, error: 'invalid_title' };
  if (body.length > MAX_BODY) return { ok: false, error: 'body_too_long' };

  return { ok: true, slug, lang: lang as 'en' | 'hi', title, body };
}
