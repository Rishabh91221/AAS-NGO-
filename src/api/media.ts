import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { randomToken } from '../lib/crypto';
import { clampText } from '../lib/validate';
import { logAudit } from '../audit';
import { requireCsrf } from '../security/csrf';
import { requirePermission, requireSession } from '../security/session';
import { detectImageMime, isSafeImageDimensions, readImageDimensions } from '../lib/images';
import { scanFile } from '../security/scan';
import { requireStepUp } from '../security/stepup';
import { listVariants, mediaPublicUrl, mediaSrcSet, registerDefaultVariants, VARIANT_KEYS, VARIANT_SPECS, type VariantKey } from '../media/variants';
import { isWebp, readWebpDimensions } from '../media/webp';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 30 * 1024 * 1024;

export const mediaRoutes = new Hono<AppEnv>();

/**
 * Upload a photo or short video. The file type is decided by its bytes (magic numbers), not its name.
 * Consent for publishing the media must be recorded before it can be stored.
 */
mediaRoutes.post('/', requireSession, requireCsrf, requirePermission('media.manage'), async (c) => {
  const form = await c.req.formData().catch(() => null);
  if (!form) return c.json({ error: 'invalid_form' }, 400);

  const raw: unknown = form.get('file');
  if (!raw || typeof raw === 'string' || typeof (raw as Blob).arrayBuffer !== 'function') {
    return c.json({ error: 'missing_file' }, 400);
  }
  const file = raw as Blob;
  const altEn = clampText(String(form.get('altEn') ?? ''), 240);
  const altHi = clampText(String(form.get('altHi') ?? ''), 240) || null;
  if (!altEn) return c.json({ error: 'alt_text_required' }, 400);
  if (form.get('consent') !== 'yes') return c.json({ error: 'consent_required' }, 400);

  const bytes = new Uint8Array(await file.arrayBuffer());
  const imageMime = detectImageMime(bytes);
  let mime: string | null = imageMime;
  if (imageMime) {
    mime = imageMime;
    if (file.size === 0 || file.size > MAX_IMAGE_BYTES) return c.json({ error: 'invalid_size' }, 400);
    if (!isSafeImageDimensions(readImageDimensions(bytes, imageMime))) return c.json({ error: 'invalid_image_dimensions' }, 400);
  } else {
    if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(4, 8)) === 'ftyp') mime = 'video/mp4';
    else if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) mime = 'video/webm';
    if (!mime) return c.json({ error: 'unsupported_file_type' }, 415);
    if (file.size === 0 || file.size > MAX_VIDEO_BYTES) return c.json({ error: 'invalid_size' }, 400);
  }

  const scan = await scanFile(c.env, bytes, 'image-upload', mime);
  if (scan.status === 'infected') return c.json({ error: 'malware_detected' }, 400);
  if (scan.status !== 'clean') return c.json({ error: 'scanner_unavailable' }, 503);

  const id = randomToken(12);
  const storageKey = `media/${id}`;
  await c.env.MEDIA.put(storageKey, bytes, {
    httpMetadata: { contentType: mime, cacheControl: 'public, max-age=60, s-maxage=60' },
    customMetadata: { assetId: id, uploadedBy: c.get('user').id },
  });
  try {
    await c.env.DB
      .prepare(
        `INSERT INTO media (id, storage_key, mime, size_bytes, alt_text_en, alt_text_hi, consent_recorded, uploaded_by)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
      )
      .bind(id, storageKey, mime, bytes.byteLength, altEn, altHi, c.get('user').id)
      .run();
  } catch (err) {
    // Avoid orphaned R2 objects when the relational record cannot be committed.
    await c.env.MEDIA.delete(storageKey).catch(() => undefined);
    throw err;
  }
  if (imageMime) {
    const dims = readImageDimensions(bytes, imageMime);
    try {
      await registerDefaultVariants(c.env.DB, id, dims?.width ?? null);
    } catch {
      // Variant registration is best-effort; original is already stored.
    }
  }
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'media.upload', entity: 'media', entityId: id });
  return c.json({
    id,
    url: mediaPublicUrl(c.env, id, 'original'),
    srcSet: mediaSrcSet(c.env, id, await listVariants(c.env.DB, id)),
    variants: await listVariants(c.env.DB, id),
  }, 201);
});

mediaRoutes.get('/', requireSession, requirePermission('media.manage'), async (c) => {
  const rows = await c.env.DB
    .prepare(
      `SELECT m.id, m.mime, m.size_bytes, m.alt_text_en, m.alt_text_hi, m.consent_revoked_at, m.created_at,
              COUNT(u.id) AS usage_count
         FROM media m LEFT JOIN media_usage u ON u.media_id = m.id
        GROUP BY m.id ORDER BY m.created_at DESC LIMIT 200`,
    )
    .all();
  return c.json({ media: rows.results });
});

/** Variant descriptors and public URLs for a single asset. */
mediaRoutes.get('/:id/variants', requireSession, requirePermission('media.manage'), async (c) => {
  const id = c.req.param('id');
  const exists = await c.env.DB.prepare('SELECT id FROM media WHERE id = ?').bind(id).first();
  if (!exists) return c.json({ error: 'not_found' }, 404);
  const variants = await listVariants(c.env.DB, id);
  return c.json({
    mediaId: id,
    originalUrl: mediaPublicUrl(c.env, id, 'original'),
    srcSet: mediaSrcSet(c.env, id, variants),
    variants: variants.map((v) => ({
      ...v,
      url: v.status === 'ready' ? mediaPublicUrl(c.env, id, v.variantKey) : null,
    })),
  });
});

/**
 * Stores one browser-made size (WebP) for an existing photo. The server checks the file is a real WebP,
 * that its header dimensions fit the size, and that it passes the same malware scan as an upload.
 * The original stays unchanged, and a size is only marked ready once its bytes are in R2.
 */
const VARIANT_MAX_BYTES = 2 * 1024 * 1024;
mediaRoutes.post('/:id/variants/:key', requireSession, requireCsrf, requirePermission('media.manage'), async (c) => {
  const id = c.req.param('id');
  const key = c.req.param('key') as VariantKey;
  if (!(VARIANT_KEYS as readonly string[]).includes(key)) return c.json({ error: 'invalid_variant' }, 400);

  const media = await c.env.DB
    .prepare('SELECT id FROM media WHERE id = ? AND consent_recorded = 1 AND consent_revoked_at IS NULL')
    .bind(id)
    .first();
  if (!media) return c.json({ error: 'not_found' }, 404);

  const form = await c.req.formData().catch(() => null);
  const raw: unknown = form?.get('file');
  if (!raw || typeof raw === 'string' || typeof (raw as Blob).arrayBuffer !== 'function') {
    return c.json({ error: 'missing_file' }, 400);
  }
  const file = raw as Blob;
  if (file.size === 0 || file.size > VARIANT_MAX_BYTES) return c.json({ error: 'invalid_size' }, 400);

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isWebp(bytes)) return c.json({ error: 'unsupported_file_type' }, 415);
  const dims = readWebpDimensions(bytes);
  const spec = VARIANT_SPECS[key as Exclude<VariantKey, 'original'>];
  if (!dims || dims.width < 1 || dims.height < 1 || dims.width > spec.width || !isSafeImageDimensions(dims)) {
    return c.json({ error: 'invalid_image_dimensions' }, 400);
  }

  const scan = await scanFile(c.env, bytes, 'image-variant', 'image/webp');
  if (scan.status === 'infected') return c.json({ error: 'malware_detected' }, 400);
  if (scan.status !== 'clean') return c.json({ error: 'scanner_unavailable' }, 503);

  const storageKey = `variants/${id}/${key}-${randomToken(8)}.webp`;
  const previous = await c.env.DB
    .prepare('SELECT storage_key FROM media_variants WHERE media_id = ? AND variant_key = ?')
    .bind(id, key)
    .first<{ storage_key: string | null }>();
  await c.env.MEDIA.put(storageKey, bytes, {
    httpMetadata: { contentType: 'image/webp', cacheControl: 'public, max-age=300, s-maxage=300' },
    customMetadata: { mediaId: id, variant: key },
  });
  const updated = await c.env.DB
    .prepare(
      `UPDATE media_variants SET storage_key = ?, width = ?, height = ?, format = 'webp', status = 'ready'
        WHERE media_id = ? AND variant_key = ?`,
    )
    .bind(storageKey, dims.width, dims.height, id, key)
    .run();
  if (!updated.meta.changes) {
    await c.env.DB
      .prepare(
        `INSERT INTO media_variants (id, media_id, variant_key, width, height, format, storage_key, status)
         VALUES (?, ?, ?, ?, ?, 'webp', ?, 'ready')`,
      )
      .bind(randomToken(12), id, key, dims.width, dims.height, storageKey)
      .run();
  }
  // Remove the replaced file only after the new one is recorded, so a size is never left pointing at nothing.
  if (previous?.storage_key && previous.storage_key !== storageKey) {
    await c.env.MEDIA.delete(previous.storage_key).catch(() => undefined);
  }
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'media.variant.store', entity: 'media', entityId: id });
  return c.json({ mediaId: id, variant: key, width: dims.width, height: dims.height, url: mediaPublicUrl(c.env, id, key) }, 201);
});

/** Update accessible metadata without replacing the stored binary. */
mediaRoutes.put('/:id/metadata', requireSession, requireCsrf, requirePermission('media.manage'), async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json<{ altEn?: unknown; altHi?: unknown }>().catch(() => null);
  const altEn = clampText(typeof body?.altEn === 'string' ? body.altEn : '', 240);
  const altHi = clampText(typeof body?.altHi === 'string' ? body.altHi : '', 240) || null;
  if (!altEn) return c.json({ error: 'alt_text_required' }, 400);
  const result = await c.env.DB.prepare('UPDATE media SET alt_text_en = ?, alt_text_hi = ? WHERE id = ?')
    .bind(altEn, altHi, id).run();
  if (!result.meta.changes) return c.json({ error: 'not_found' }, 404);
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'media.metadata.update', entity: 'media', entityId: id });
  return c.json({ ok: true });
});

/** Withdraw publishing consent. Existing references are retained for repair, but public delivery stops. */
mediaRoutes.post('/:id/revoke-consent', requireSession, requireCsrf, requirePermission('media.manage'), requireStepUp, async (c) => {
  const id = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT id, consent_revoked_at FROM media WHERE id = ?')
    .bind(id).first<{ id: string; consent_revoked_at: number | null }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.consent_revoked_at !== null) return c.json({ ok: true, alreadyRevoked: true });
  const usage = await c.env.DB.prepare('SELECT COUNT(*) AS count FROM media_usage WHERE media_id = ?')
    .bind(id).first<{ count: number }>();
  await c.env.DB.prepare('UPDATE media SET consent_revoked_at = unixepoch() WHERE id = ? AND consent_revoked_at IS NULL')
    .bind(id).run();
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'media.consent.revoke', entity: 'media', entityId: id, detail: { recordedUsageCount: usage?.count ?? 0 } });
  return c.json({ ok: true, affectedUsageCount: usage?.count ?? 0 });
});

/** Record an explicit reference so staff can see where an asset is used before replacing it. */
mediaRoutes.post('/:id/usage', requireSession, requireCsrf, requirePermission('media.manage'), async (c) => {
  const mediaId = c.req.param('id');
  const body = await c.req.json<{ entityType?: unknown; entityId?: unknown; fieldKey?: unknown }>().catch(() => null);
  const entityType = typeof body?.entityType === 'string' ? body.entityType : '';
  const entityId = typeof body?.entityId === 'string' ? body.entityId : '';
  const fieldKey = typeof body?.fieldKey === 'string' ? body.fieldKey.trim() : '';
  if (!['page', 'section', 'content_entry', 'project', 'site_config'].includes(entityType) || !entityId || entityId.length > 100 || !/^[a-zA-Z0-9_-]{1,80}$/.test(fieldKey)) {
    return c.json({ error: 'invalid_usage_reference' }, 400);
  }
  const media = await c.env.DB.prepare('SELECT id, consent_revoked_at FROM media WHERE id = ?').bind(mediaId).first<{ id: string; consent_revoked_at: number | null }>();
  if (!media) return c.json({ error: 'not_found' }, 404);
  if (media.consent_revoked_at !== null) return c.json({ error: 'media_consent_revoked' }, 409);
  const tables: Record<string, { table: string; id: string }> = {
    page: { table: 'pages', id: 'id' },
    section: { table: 'saved_sections', id: 'id' },
    content_entry: { table: 'content_entries', id: 'id' },
    project: { table: 'projects', id: 'id' },
    site_config: { table: 'site_config', id: 'id' },
  };
  const target = tables[entityType];
  if (!target) return c.json({ error: 'invalid_usage_reference' }, 400);
  const exists = await c.env.DB.prepare(`SELECT ${target.id} FROM ${target.table} WHERE ${target.id} = ?`).bind(entityId).first();
  if (!exists) return c.json({ error: 'usage_target_not_found' }, 404);
  const id = randomToken(12);
  await c.env.DB.prepare(
    `INSERT INTO media_usage(id, media_id, entity_type, entity_id, field_key) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(media_id, entity_type, entity_id, field_key) DO NOTHING`,
  ).bind(id, mediaId, entityType, entityId, fieldKey).run();
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'media.usage.add', entity: 'media', entityId: mediaId, detail: { entityType, fieldKey } });
  return c.json({ ok: true }, 201);
});

mediaRoutes.get('/:id/usage', requireSession, requirePermission('media.manage'), async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT id, entity_type, entity_id, field_key, created_at FROM media_usage WHERE media_id = ? ORDER BY created_at DESC`,
  ).bind(c.req.param('id')).all();
  return c.json({ usage: rows.results });
});

mediaRoutes.delete('/:id/usage/:usageId', requireSession, requireCsrf, requirePermission('media.manage'), async (c) => {
  const result = await c.env.DB.prepare('DELETE FROM media_usage WHERE id = ? AND media_id = ?')
    .bind(c.req.param('usageId'), c.req.param('id')).run();
  if (!result.meta.changes) return c.json({ error: 'not_found' }, 404);
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'media.usage.remove', entity: 'media', entityId: c.req.param('id') });
  return c.json({ ok: true });
});

/** Permanently delete an orphaned asset. References and step-up protect against unsafe deletion. */
mediaRoutes.delete('/:id', requireSession, requireCsrf, requirePermission('media.manage'), requireStepUp, async (c) => {
  const id = c.req.param('id');
  const media = await c.env.DB
    .prepare('SELECT id, storage_key FROM media WHERE id = ?')
    .bind(id)
    .first<{ id: string; storage_key: string }>();
  if (!media) return c.json({ error: 'not_found' }, 404);

  const usage = await c.env.DB.prepare('SELECT COUNT(*) AS count FROM media_usage WHERE media_id = ?')
    .bind(id).first<{ count: number }>();
  if ((usage?.count ?? 0) > 0) return c.json({ error: 'media_in_use', message: 'Remove all recorded usage references before deleting this media.' }, 409);

  const variants = await c.env.DB
    .prepare('SELECT storage_key FROM media_variants WHERE media_id = ? AND storage_key IS NOT NULL')
    .bind(id)
    .all<{ storage_key: string }>();
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM media_usage WHERE media_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM media_variants WHERE media_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM media WHERE id = ?').bind(id),
  ]);

  await c.env.MEDIA.delete(media.storage_key).catch(() => undefined);
  await Promise.all(variants.results.map((variant) => c.env.MEDIA.delete(variant.storage_key).catch(() => undefined)));
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'media.delete', entity: 'media', entityId: id });
  return c.json({ ok: true });
});

/**
 * Public delivery: only media with recorded consent is served. A ready variant is served when requested;
 * otherwise the original is served, so a missing size never produces a broken image.
 */
export async function serveMedia(env: AppEnv['Bindings'], id: string, variant?: string): Promise<Response> {
  const row = await env.DB
    .prepare('SELECT storage_key, mime FROM media WHERE id = ? AND consent_recorded = 1 AND consent_revoked_at IS NULL')
    .bind(id)
    .first<{ storage_key: string; mime: string }>();
  if (!row) return new Response('not found', { status: 404 });

  if (variant && (VARIANT_KEYS as readonly string[]).includes(variant)) {
    const ready = await env.DB
      .prepare(`SELECT storage_key FROM media_variants WHERE media_id = ? AND variant_key = ? AND status = 'ready' AND storage_key IS NOT NULL`)
      .bind(id, variant)
      .first<{ storage_key: string }>();
    if (ready) {
      const object = await env.MEDIA.get(ready.storage_key);
      if (object) return mediaResponse(object.body, 'image/webp', 300);
    }
  }
  const object = await env.MEDIA.get(row.storage_key);
  if (!object) return new Response('not found', { status: 404 });
  return mediaResponse(object.body, row.mime, 60);
}

function mediaResponse(body: ReadableStream | null, contentType: string, maxAge: number): Response {
  return new Response(body, {
    headers: {
      'Content-Type': contentType,
      'Cache-Control': `public, max-age=${maxAge}, s-maxage=${maxAge}`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
