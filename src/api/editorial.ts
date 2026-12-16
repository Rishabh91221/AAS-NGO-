// Stories and public profiles. Editors draft and submit. An approver who did not submit the
// record approves it or returns it with a note. The public site shows only approved records.
import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { randomToken } from '../lib/crypto';
import { logAudit } from '../audit';
import { requireCsrf } from '../security/csrf';
import { requirePermission, requireSession } from '../security/session';
import { requireStepUp } from '../security/stepup';
import {
  approveRecord,
  RESET_TO_DRAFT_SQL,
  REVIEW_ERROR_STATUS,
  returnRecord,
  submitRecord,
  type ReviewTable,
} from '../workflow/review';

export const editorialRoutes = new Hono<AppEnv>();
editorialRoutes.use('*', requireSession, requireCsrf);

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };
type Body = Record<string, unknown>;

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const optionalText = (v: unknown, max: number): string | null => {
  const t = text(v, max);
  return t === '' ? null : t;
};

/**
 * Keeps the snake_case columns (the shared review buttons read review_status) and adds camelCase
 * names (the module columns and edit forms read those). Empty values are '' in the camelCase names.
 */
function camel(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  for (const [k, v] of Object.entries(row)) {
    const ck = k.replace(/_([a-z])/g, (_, x: string) => x.toUpperCase());
    if (ck !== k) out[ck] = v ?? '';
  }
  return out;
}

/** A photo can be used only if it is in the library with recorded consent. */
async function mediaIsConsented(db: D1Database, id: string | null): Promise<boolean> {
  if (!id) return true;
  const row = await db.prepare('SELECT id FROM media WHERE id = ? AND consent_recorded = 1 AND consent_revoked_at IS NULL').bind(id).first();
  return row !== null;
}

interface StoryInput {
  slug: string;
  titleEn: string;
  titleHi: string | null;
  summaryEn: string;
  summaryHi: string | null;
  bodyEn: string;
  bodyHi: string | null;
  heroMediaId: string | null;
}

function parseStory(b: Body | null): Parsed<StoryInput> {
  if (!b) return { ok: false, error: 'invalid_body' };
  const slug = text(b.slug, 80).toLowerCase();
  if (!SLUG.test(slug)) return { ok: false, error: 'invalid_slug' };
  const titleEn = text(b.titleEn, 200);
  const summaryEn = text(b.summaryEn, 500);
  if (!titleEn || !summaryEn) return { ok: false, error: 'title_and_summary_required' };
  return {
    ok: true,
    value: {
      slug,
      titleEn,
      titleHi: optionalText(b.titleHi, 200),
      summaryEn,
      summaryHi: optionalText(b.summaryHi, 500),
      bodyEn: text(b.bodyEn, 20000),
      bodyHi: optionalText(b.bodyHi, 20000),
      heroMediaId: optionalText(b.heroMediaId, 64),
    },
  };
}

interface PersonInput {
  nameEn: string;
  nameHi: string | null;
  roleEn: string;
  roleHi: string | null;
  bioEn: string | null;
  bioHi: string | null;
  photoMediaId: string | null;
  sortOrder: number;
}

function parsePerson(b: Body | null): Parsed<PersonInput> {
  if (!b) return { ok: false, error: 'invalid_body' };
  // Consent is required. The table repeats the rule, so a profile cannot be stored without it.
  const consent = b.consentRecorded;
  if (!(consent === 1 || consent === '1' || consent === true)) return { ok: false, error: 'consent_required' };
  const nameEn = text(b.nameEn, 120);
  const roleEn = text(b.roleEn, 120);
  if (!nameEn || !roleEn) return { ok: false, error: 'name_and_role_required' };
  const sort = Math.trunc(Number(b.sortOrder));
  return {
    ok: true,
    value: {
      nameEn,
      nameHi: optionalText(b.nameHi, 120),
      roleEn,
      roleHi: optionalText(b.roleHi, 120),
      bioEn: optionalText(b.bioEn, 1000),
      bioHi: optionalText(b.bioHi, 1000),
      photoMediaId: optionalText(b.photoMediaId, 64),
      sortOrder: Number.isFinite(sort) ? Math.min(Math.max(sort, 0), 9999) : 0,
    },
  };
}

/** Send, approve and return, shared by both content types. Uses the same rules as every other reviewed table. */
function reviewRoutes(base: string, table: ReviewTable): void {
  editorialRoutes.post(`${base}/:id/submit`, requirePermission('cms.write'), async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const r = await submitRecord(c.env.DB, table, id, user.id);
    if (!r.ok) return c.json({ error: r.error }, REVIEW_ERROR_STATUS[r.error]);
    await logAudit(c.env.DB, { actorId: user.id, action: `${table}.submit`, entity: table, entityId: id });
    return c.json({ ok: true });
  });

  editorialRoutes.post(`${base}/:id/approve`, requirePermission('cms.publish'), requireStepUp, async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const r = await approveRecord(c.env.DB, table, id, user.id);
    if (!r.ok) return c.json({ error: r.error }, REVIEW_ERROR_STATUS[r.error]);
    await logAudit(c.env.DB, { actorId: user.id, action: `${table}.approve`, entity: table, entityId: id });
    return c.json({ ok: true });
  });

  editorialRoutes.post(`${base}/:id/return`, requirePermission('cms.publish'), async (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    // The shared admin screen sends the reason as "reason"; "note" is accepted too.
    const body = await c.req.json<{ note?: unknown; reason?: unknown }>().catch(() => null);
    const raw = typeof body?.reason === 'string' ? body.reason : typeof body?.note === 'string' ? body.note : '';
    const note = raw;
    const r = await returnRecord(c.env.DB, table, id, user.id, note);
    if (!r.ok) return c.json({ error: r.error }, REVIEW_ERROR_STATUS[r.error]);
    await logAudit(c.env.DB, { actorId: user.id, action: `${table}.return`, entity: table, entityId: id });
    return c.json({ ok: true });
  });
}

// ---- Media picker: only photos with recorded consent ----
editorialRoutes.get('/media', requirePermission('cms.read'), async (c) => {
  const rows = await c.env.DB
    .prepare('SELECT id, alt_text_en FROM media WHERE consent_recorded = 1 AND consent_revoked_at IS NULL ORDER BY created_at DESC LIMIT 300')
    .all<{ id: string; alt_text_en: string }>();
  return c.json({ media: rows.results.map((r) => ({ id: r.id, label: r.alt_text_en })) });
});

// ---- Stories ----
editorialRoutes.get('/stories', requirePermission('cms.read'), async (c) => {
  const rows = await c.env.DB.prepare('SELECT * FROM stories ORDER BY updated_at DESC LIMIT 300').all<Record<string, unknown>>();
  return c.json({ stories: rows.results.map(camel) });
});

editorialRoutes.post('/stories', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const parsed = parseStory(await c.req.json<Body>().catch(() => null));
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);
  const v = parsed.value;
  if (!(await mediaIsConsented(c.env.DB, v.heroMediaId))) return c.json({ error: 'media_not_consented' }, 400);
  const id = randomToken(12);
  try {
    await c.env.DB
      .prepare(
        `INSERT INTO stories (id, slug, title_en, title_hi, summary_en, summary_hi, body_en, body_hi, hero_media_id, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, v.slug, v.titleEn, v.titleHi, v.summaryEn, v.summaryHi, v.bodyEn, v.bodyHi, v.heroMediaId, user.id)
      .run();
  } catch (err) {
    if (String(err).includes('UNIQUE')) return c.json({ error: 'slug_taken' }, 409);
    throw err;
  }
  await logAudit(c.env.DB, { actorId: user.id, action: 'story.create', entity: 'story', entityId: id });
  return c.json({ ok: true, id }, 201);
});

editorialRoutes.put('/stories/:id', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const parsed = parseStory(await c.req.json<Body>().catch(() => null));
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);
  const v = parsed.value;
  if (!(await mediaIsConsented(c.env.DB, v.heroMediaId))) return c.json({ error: 'media_not_consented' }, 400);
  try {
    const result = await c.env.DB
      .prepare(
        `UPDATE stories SET slug = ?, title_en = ?, title_hi = ?, summary_en = ?, summary_hi = ?, body_en = ?, body_hi = ?,
                hero_media_id = ?, updated_at = unixepoch(), ${RESET_TO_DRAFT_SQL}
          WHERE id = ?`,
      )
      .bind(v.slug, v.titleEn, v.titleHi, v.summaryEn, v.summaryHi, v.bodyEn, v.bodyHi, v.heroMediaId, id)
      .run();
    if (!result.meta.changes) return c.json({ error: 'not_found' }, 404);
  } catch (err) {
    if (String(err).includes('UNIQUE')) return c.json({ error: 'slug_taken' }, 409);
    throw err;
  }
  // Editing an approved story returns it to draft, so it leaves the public site until approved again.
  await logAudit(c.env.DB, { actorId: user.id, action: 'story.update', entity: 'story', entityId: id });
  return c.json({ ok: true });
});
reviewRoutes('/stories', 'stories');

// ---- People (public profiles) ----
editorialRoutes.get('/people', requirePermission('cms.read'), async (c) => {
  const rows = await c.env.DB
    .prepare('SELECT * FROM public_profiles ORDER BY sort_order, name_en LIMIT 300')
    .all<Record<string, unknown>>();
  return c.json({ people: rows.results.map(camel) });
});

editorialRoutes.post('/people', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const parsed = parsePerson(await c.req.json<Body>().catch(() => null));
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);
  const v = parsed.value;
  if (!(await mediaIsConsented(c.env.DB, v.photoMediaId))) return c.json({ error: 'media_not_consented' }, 400);
  const id = randomToken(12);
  await c.env.DB
    .prepare(
      `INSERT INTO public_profiles (id, name_en, name_hi, role_en, role_hi, bio_en, bio_hi, photo_media_id, consent_recorded, sort_order, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    )
    .bind(id, v.nameEn, v.nameHi, v.roleEn, v.roleHi, v.bioEn, v.bioHi, v.photoMediaId, v.sortOrder, user.id)
    .run();
  await logAudit(c.env.DB, { actorId: user.id, action: 'person.create', entity: 'person', entityId: id });
  return c.json({ ok: true, id }, 201);
});

editorialRoutes.put('/people/:id', requirePermission('cms.write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const parsed = parsePerson(await c.req.json<Body>().catch(() => null));
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);
  const v = parsed.value;
  if (!(await mediaIsConsented(c.env.DB, v.photoMediaId))) return c.json({ error: 'media_not_consented' }, 400);
  const result = await c.env.DB
    .prepare(
      `UPDATE public_profiles SET name_en = ?, name_hi = ?, role_en = ?, role_hi = ?, bio_en = ?, bio_hi = ?,
              photo_media_id = ?, sort_order = ?, updated_at = unixepoch(), ${RESET_TO_DRAFT_SQL}
        WHERE id = ?`,
    )
    .bind(v.nameEn, v.nameHi, v.roleEn, v.roleHi, v.bioEn, v.bioHi, v.photoMediaId, v.sortOrder, id)
    .run();
  if (!result.meta.changes) return c.json({ error: 'not_found' }, 404);
  await logAudit(c.env.DB, { actorId: user.id, action: 'person.update', entity: 'person', entityId: id });
  return c.json({ ok: true });
});
reviewRoutes('/people', 'public_profiles');
