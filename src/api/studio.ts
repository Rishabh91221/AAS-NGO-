// Visual Website Studio: load and save a page's blocks. Saving is a draft change, so the
// page goes back through review exactly as a text edit would.
import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { randomToken } from '../lib/crypto';
import { logAudit } from '../audit';
import { requireCsrf } from '../security/csrf';
import { requirePermission, requireSession } from '../security/session';
import { blocksToText, legacyBlocksFromText, mediaReferences, parseStoredBlocks, TEMPLATES, validateBlocks, type Template } from '../studio/blocks';
import { syncMediaUsage } from '../media/usage';
import { LIVE_PREVIEW_HEADERS, renderLivePreview, type PreviewLang } from '../studio/live-preview';

export const studioRoutes = new Hono<AppEnv>();
studioRoutes.use('*', requireSession, requireCsrf);

studioRoutes.get('/pages/:id', requirePermission('cms.read'), async (c) => {
  const page = await c.env.DB
    .prepare(
      `SELECT id, slug, lang, title, draft_body, draft_blocks, template, review_status, review_note, publish_at, published_at,
              content_version
         FROM pages WHERE id = ?`,
    )
    .bind(c.req.param('id'))
    .first<{ draft_body: string; draft_blocks: string | null } & Record<string, unknown>>();
  if (!page) return c.json({ error: 'not_found' }, 404);

  const { draft_body, draft_blocks, ...meta } = page;
  // A page that has never been edited in the studio opens with its text as paragraphs.
  const blocks = parseStoredBlocks(draft_blocks) ?? legacyBlocksFromText(draft_body ?? '');
  return c.json({ page: { ...meta, blocks } });
});

studioRoutes.put('/pages/:id/blocks', requirePermission('cms.write'), async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as { blocks?: unknown; template?: unknown; expectedVersion?: unknown } | null;
  if (typeof body?.expectedVersion !== 'number' || !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
    return c.json({ error: 'invalid_version' }, 400);
  }
  const expectedVersion = body.expectedVersion;
  const result = validateBlocks(body?.blocks);
  if (!result.ok) return c.json({ error: result.error }, 400);

  const requested = body?.template;
  if (requested !== undefined && !(TEMPLATES as readonly string[]).includes(String(requested))) {
    return c.json({ error: 'invalid_template' }, 400);
  }

  // Photos must exist and have recorded consent for publication.
  for (const block of result.blocks) {
    if (block.type === 'image') {
      const media = await c.env.DB
        .prepare("SELECT id, mime FROM media WHERE id = ? AND mime LIKE 'image/%' AND consent_recorded = 1 AND consent_revoked_at IS NULL")
        .bind(block.mediaId).first();
      if (!media) return c.json({ error: 'invalid_media' }, 400);
    }
    if (block.type === 'media-slider') {
      for (const slide of block.slides) {
        if (slide.type === 'image') {
          const media = await c.env.DB.prepare("SELECT id FROM media WHERE id = ? AND mime LIKE 'image/%' AND consent_recorded = 1 AND consent_revoked_at IS NULL").bind(slide.mediaId).first();
          if (!media) return c.json({ error: 'invalid_media' }, 400);
        } else {
          const media = await c.env.DB.prepare("SELECT id FROM media WHERE id = ? AND mime LIKE 'video/%' AND consent_recorded = 1 AND consent_revoked_at IS NULL").bind(slide.mediaId).first();
          if (!media) return c.json({ error: 'invalid_media' }, 400);
          if (slide.posterMediaId) {
            const poster = await c.env.DB.prepare("SELECT id FROM media WHERE id = ? AND mime LIKE 'image/%' AND consent_recorded = 1 AND consent_revoked_at IS NULL").bind(slide.posterMediaId).first();
            if (!poster) return c.json({ error: 'invalid_media' }, 400);
          }
        }
      }
    }
  }

  const user = c.get('user');
  const current = await c.env.DB
    .prepare('SELECT lang, template, content_version FROM pages WHERE id = ?')
    .bind(id)
    .first<{ lang: string; template: string; content_version: number }>();
  if (!current) return c.json({ error: 'not_found' }, 404);
  if (current.content_version !== expectedVersion) return c.json({ error: 'edit_conflict' }, 409);

  // A shared section must be approved and in the same language as the page.
  for (const block of result.blocks) {
    if (block.type !== 'shared') continue;
    const section = await c.env.DB
      .prepare('SELECT id FROM saved_sections WHERE id = ? AND lang = ? AND published_blocks IS NOT NULL')
      .bind(block.sectionId, current.lang)
      .first();
    if (!section) return c.json({ error: 'invalid_section' }, 400);
  }
  const template: Template = requested === undefined ? (current.template as Template) : (requested as Template);

  // The page's plain text includes the text of the saved sections it places, so a page made only
  // of sections still has content (and can be published). Only published section text is used.
  const sharedTexts: string[] = [];
  for (const block of result.blocks) {
    if (block.type !== 'shared') continue;
    const row = await c.env.DB
      .prepare('SELECT published_blocks FROM saved_sections WHERE id = ?')
      .bind(block.sectionId)
      .first<{ published_blocks: string | null }>();
    const inner = parseStoredBlocks(row?.published_blocks ?? null, { allowShared: false });
    if (inner) sharedTexts.push(blocksToText(inner));
  }
  const text = [blocksToText(result.blocks), ...sharedTexts].filter(Boolean).join('\n\n');
  if (!text) return c.json({ error: 'empty_page' }, 400);

  const saved = await c.env.DB.batch([
    c.env.DB
      .prepare(
        `INSERT INTO page_revisions (id, page_id, title, body, created_by, draft_blocks, template)
         SELECT ?, id, title, draft_body, ?, draft_blocks, template
           FROM pages WHERE id = ? AND content_version = ?`,
      )
      .bind(randomToken(12), user.id, id, expectedVersion),
    c.env.DB
      .prepare(
        `UPDATE pages SET draft_blocks = ?, draft_body = ?, template = ?, content_version = content_version + 1,
                updated_at = unixepoch(), updated_by = ?,
                review_status = 'draft', submitted_by = NULL, publish_at = NULL
          WHERE id = ? AND content_version = ?`,
      )
      .bind(JSON.stringify(result.blocks), text, template, user.id, id, expectedVersion),
  ]);
  if (!saved[1]?.meta.changes) return c.json({ error: 'edit_conflict' }, 409);
  await syncMediaUsage(c.env.DB, 'page', id, 'draft-studio', mediaReferences(result.blocks));
  await logAudit(c.env.DB, {
    actorId: user.id,
    action: 'page.save_blocks',
    entity: 'page',
    entityId: id,
    detail: { blocks: result.blocks.length },
  });
  return c.json({ ok: true, blocks: result.blocks.length, contentVersion: expectedVersion + 1 });
});

/**
 * Live preview of UNSAVED studio blocks. Returns the real public layout as HTML.
 * Nothing is stored. A page id is optional and only used to pick up its hero image.
 */
studioRoutes.post('/render', requirePermission('cms.read'), async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    blocks?: unknown; template?: unknown; lang?: unknown; title?: unknown; slug?: unknown; pageId?: unknown;
  } | null;
  const result = validateBlocks(body?.blocks);
  if (!result.ok) return c.json({ error: result.error }, 400);

  const template = String(body?.template ?? 'article');
  if (!(TEMPLATES as readonly string[]).includes(template)) return c.json({ error: 'invalid_template' }, 400);
  const lang: PreviewLang = body?.lang === 'hi' ? 'hi' : 'en';
  const title = typeof body?.title === 'string' ? body.title.slice(0, 200) : '';
  const slug = typeof body?.slug === 'string' && /^[a-z0-9-]{1,80}$/.test(body.slug) ? body.slug : 'preview';

  let hero: { id: string; alt: string } | undefined;
  if (typeof body?.pageId === 'string' && body.pageId.length <= 80) {
    const row = await c.env.DB
      .prepare(
        `SELECT p.hero_media_id AS hero_id, m.alt_text_en AS alt_en, m.alt_text_hi AS alt_hi
           FROM pages p LEFT JOIN media m ON m.id = p.hero_media_id WHERE p.id = ?`,
      )
      .bind(body.pageId)
      .first<{ hero_id: string | null; alt_en: string | null; alt_hi: string | null }>();
    if (row?.hero_id) hero = { id: row.hero_id, alt: (lang === 'hi' ? row.alt_hi : row.alt_en) ?? '' };
  }

  const html = await renderLivePreview(c.env, { lang, title, slug, template: template as Template, blocks: result.blocks, hero });
  return c.html(html, 200, LIVE_PREVIEW_HEADERS);
});
