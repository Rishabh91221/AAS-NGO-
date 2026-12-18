// Saved sections: reusable blocks placed on many pages. Editors draft and submit; an administrator
// who did not submit the section approves it with a step-up code. Pages show the published version.
import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { randomToken } from '../lib/crypto';
import { logAudit } from '../audit';
import { requireCsrf } from '../security/csrf';
import { requirePermission, requireSession } from '../security/session';
import { requireStepUp } from '../security/stepup';
import { checkApproval, approveRecord, returnRecord, REVIEW_ERROR_STATUS, submitRecord } from '../workflow/review';
import { mediaReferences, parseStoredBlocks, validateBlocks, type Block } from '../studio/blocks';
import { syncMediaUsage } from '../media/usage';

export const sectionRoutes = new Hono<AppEnv>();
sectionRoutes.use('*', requireSession, requireCsrf);

const NAME_MAX = 120;

interface SectionRow {
  id: string;
  name: string;
  lang: string;
  draft_blocks: string;
  published_blocks: string | null;
  published_at: number | null;
  review_status: 'draft' | 'submitted' | 'approved';
  review_note: string | null;
  updated_at: number;
  content_version: number;
}

const readSection = (db: D1Database, id: string) =>
  db
    .prepare(
      `SELECT id, name, lang, draft_blocks, published_blocks, published_at, review_status, review_note, updated_at,
              content_version
         FROM saved_sections WHERE id = ?`,
    )
    .bind(id)
    .first<SectionRow>();

async function validateSectionMedia(db: D1Database, blocks: Block[]): Promise<boolean> {
  for (const block of blocks) {
    if (block.type === 'image') {
      const media = await db.prepare("SELECT id FROM media WHERE id = ? AND mime LIKE 'image/%' AND consent_recorded = 1 AND consent_revoked_at IS NULL").bind(block.mediaId).first();
      if (!media) return false;
    }
    if (block.type === 'media-slider') {
      for (const slide of block.slides) {
        const media = await db.prepare(slide.type === 'image'
          ? "SELECT id FROM media WHERE id = ? AND mime LIKE 'image/%' AND consent_recorded = 1 AND consent_revoked_at IS NULL"
          : "SELECT id FROM media WHERE id = ? AND mime LIKE 'video/%' AND consent_recorded = 1 AND consent_revoked_at IS NULL"
        ).bind(slide.mediaId).first();
        if (!media) return false;
        if (slide.type === 'video' && slide.posterMediaId) {
          const poster = await db.prepare("SELECT id FROM media WHERE id = ? AND mime LIKE 'image/%' AND consent_recorded = 1 AND consent_revoked_at IS NULL").bind(slide.posterMediaId).first();
          if (!poster) return false;
        }
      }
    }
  }
  return true;
}

sectionRoutes.get('/', requirePermission('cms.read'), async (c) => {
  const rows = await c.env.DB
    .prepare(
      `SELECT id, name, lang, review_status, published_at, updated_at FROM saved_sections ORDER BY name COLLATE NOCASE`,
    )
    .all<{ id: string; name: string; lang: string; review_status: string; published_at: number | null; updated_at: number }>();
  return c.json({
    sections: rows.results.map((r) => ({
      id: r.id,
      name: r.name,
      lang: r.lang,
      reviewStatus: r.review_status,
      published: r.published_at !== null,
      updatedAt: r.updated_at,
    })),
  });
});

sectionRoutes.get('/:id', requirePermission('cms.read'), async (c) => {
  const row = await readSection(c.env.DB, c.req.param('id'));
  if (!row) return c.json({ error: 'not_found' }, 404);
  const blocks = parseStoredBlocks(row.draft_blocks, { allowShared: false }) ?? [];
  return c.json({
    section: {
      id: row.id,
      name: row.name,
      lang: row.lang,
      blocks,
      reviewStatus: row.review_status,
      reviewNote: row.review_note,
      published: row.published_at !== null,
      publishedAt: row.published_at,
      contentVersion: row.content_version,
    },
  });
});

sectionRoutes.post('/', requirePermission('cms.write'), async (c) => {
  const body = (await c.req.json().catch(() => null)) as { name?: unknown; lang?: unknown; blocks?: unknown } | null;
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const lang = body?.lang === 'hi' ? 'hi' : body?.lang === 'en' ? 'en' : null;
  if (!name || name.length > NAME_MAX || !lang) return c.json({ error: 'invalid_section' }, 400);
  const blocks = validateBlocks(body?.blocks ?? [], { allowShared: false });
  if (!blocks.ok) return c.json({ error: blocks.error }, 400);
  if (blocks.blocks.length === 0) return c.json({ error: 'empty_section' }, 400);
  if (!await validateSectionMedia(c.env.DB, blocks.blocks)) return c.json({ error: 'invalid_media' }, 400);

  const id = randomToken(12);
  const user = c.get('user');
  await c.env.DB
    .prepare(
      `INSERT INTO saved_sections (id, name, lang, draft_blocks, updated_by) VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(id, name, lang, JSON.stringify(blocks.blocks), user.id)
    .run();
  await syncMediaUsage(c.env.DB, 'section', id, 'draft-studio', mediaReferences(blocks.blocks));
  await logAudit(c.env.DB, { actorId: user.id, action: 'section.create', entity: 'section', entityId: id });
  return c.json({ id }, 201);
});

sectionRoutes.put('/:id', requirePermission('cms.write'), async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as { name?: unknown; blocks?: unknown; expectedVersion?: unknown } | null;
  if (typeof body?.expectedVersion !== 'number' || !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
    return c.json({ error: 'invalid_version' }, 400);
  }
  const expectedVersion = body.expectedVersion;
  const name = body?.name === undefined ? null : typeof body.name === 'string' ? body.name.trim() : '';
  if (name !== null && (!name || name.length > NAME_MAX)) return c.json({ error: 'invalid_section' }, 400);
  const blocks = validateBlocks(body?.blocks, { allowShared: false });
  if (!blocks.ok) return c.json({ error: blocks.error }, 400);
  if (blocks.blocks.length === 0) return c.json({ error: 'empty_section' }, 400);
  if (!await validateSectionMedia(c.env.DB, blocks.blocks)) return c.json({ error: 'invalid_media' }, 400);

  const user = c.get('user');
  const current = await readSection(c.env.DB, id);
  if (!current) return c.json({ error: 'not_found' }, 404);
  if (current.content_version !== expectedVersion) return c.json({ error: 'edit_conflict' }, 409);
  // Any edit returns the section to draft. The published version stays live until a new approval.
  const result = await c.env.DB
    .prepare(
      `UPDATE saved_sections SET draft_blocks = ?, name = COALESCE(?, name), content_version = content_version + 1,
              review_status = 'draft',
              submitted_by = NULL, reviewed_by = NULL, review_note = NULL, updated_at = unixepoch(), updated_by = ?
        WHERE id = ? AND content_version = ?`,
    )
    .bind(JSON.stringify(blocks.blocks), name, user.id, id, expectedVersion)
    .run();
  if (!result.meta.changes) return c.json({ error: 'edit_conflict' }, 409);
  await syncMediaUsage(c.env.DB, 'section', id, 'draft-studio', mediaReferences(blocks.blocks));
  await logAudit(c.env.DB, { actorId: user.id, action: 'section.save', entity: 'section', entityId: id });
  return c.json({ ok: true, contentVersion: expectedVersion + 1 });
});

sectionRoutes.post('/:id/submit', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const result = await submitRecord(c.env.DB, 'saved_sections', c.req.param('id'), user.id);
  if (!result.ok) return c.json({ error: result.error }, REVIEW_ERROR_STATUS[result.error]);
  await logAudit(c.env.DB, { actorId: user.id, action: 'section.submit', entity: 'section', entityId: c.req.param('id') });
  return c.json({ ok: true });
});

sectionRoutes.post('/:id/approve', requirePermission('cms.publish'), requireStepUp, async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const check = await checkApproval(c.env.DB, 'saved_sections', id, user.id);
  if (!check.ok) return c.json({ error: check.error }, REVIEW_ERROR_STATUS[check.error]);
  const row = await readSection(c.env.DB, id);
  if (!row || !parseStoredBlocks(row.draft_blocks, { allowShared: false })) return c.json({ error: 'invalid_section' }, 409);

  const approved = await approveRecord(c.env.DB, 'saved_sections', id, user.id);
  if (!approved.ok) return c.json({ error: approved.error }, REVIEW_ERROR_STATUS[approved.error]);
  const copied = await c.env.DB
    .prepare(
      `UPDATE saved_sections SET published_blocks = draft_blocks, published_at = unixepoch()
        WHERE id = ? AND review_status = 'approved'`,
    )
    .bind(id)
    .run();
  if (!copied.meta.changes) return c.json({ error: 'changed_during_approval' }, 409);
  const publishedBlocks = row ? parseStoredBlocks(row.draft_blocks, { allowShared: false }) ?? [] : [];
  await syncMediaUsage(c.env.DB, 'section', id, 'published-studio', mediaReferences(publishedBlocks));
  await logAudit(c.env.DB, { actorId: user.id, action: 'section.publish', entity: 'section', entityId: id });
  return c.json({ ok: true });
});

sectionRoutes.post('/:id/return', requirePermission('cms.publish'), async (c) => {
  const user = c.get('user');
  const body = (await c.req.json().catch(() => null)) as { note?: unknown } | null;
  const note = typeof body?.note === 'string' ? body.note : '';
  const result = await returnRecord(c.env.DB, 'saved_sections', c.req.param('id'), user.id, note);
  if (!result.ok) return c.json({ error: result.error }, REVIEW_ERROR_STATUS[result.error]);
  await logAudit(c.env.DB, { actorId: user.id, action: 'section.return', entity: 'section', entityId: c.req.param('id') });
  return c.json({ ok: true });
});
