/**
 * Authenticated draft preview.
 *
 * Flow:
 * 1. Staff with cms.read requests a preview token for a page / content entry.
 * 2. Server stores a short-lived token hash in D1 + KV, returns a one-time URL.
 * 3. Public /preview/:token route validates the token, renders the *draft* body
 *    with the real public layout, and marks the token consumed (or lets it expire).
 * 4. Tokens never grant publish rights; they only reveal draft HTML to holders of the URL.
 * 5. Response headers prevent caching and indexing.
 */

import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { randomToken, sha256Hex } from '../lib/crypto';
import { logAudit } from '../audit';
import { requireCsrf } from '../security/csrf';
import { requirePermission, requireSession } from '../security/session';
import { escapeHtml } from '../lib/escape';
import { layout } from '../site/layout';
import { parseViewport, renderEntryPreview } from '../site/entries';
import { parseStoredBlocks } from '../studio/blocks';
import { renderPageBlocks } from '../studio/render';
import { loadPublishedConfig, copyOf } from '../site/config';

const PREVIEW_TTL_SECONDS = 15 * 60; // 15 minutes

export const previewAdminRoutes = new Hono<AppEnv>();
previewAdminRoutes.use('*', requireSession, requireCsrf);

previewAdminRoutes.post('/token', requirePermission('cms.read'), async (c) => {
  const body = await c.req.json<{
    entityType?: unknown;
    entityId?: unknown;
    locale?: unknown;
    viewport?: unknown;
  }>().catch(() => null);

  const entityType = typeof body?.entityType === 'string' ? body.entityType : '';
  const entityId = typeof body?.entityId === 'string' ? body.entityId.trim() : '';
  const locale = body?.locale === 'hi' ? 'hi' : 'en';
  const viewport = ['desktop', 'tablet', 'mobile'].includes(String(body?.viewport))
    ? (String(body?.viewport) as 'desktop' | 'tablet' | 'mobile')
    : 'desktop';

  if (!['page', 'content_entry', 'section'].includes(entityType) || !entityId || entityId.length > 80) {
    return c.json({ error: 'invalid_entity' }, 400);
  }

  // Confirm the entity exists and the caller can see it.
  if (entityType === 'page') {
    const page = await c.env.DB.prepare('SELECT id FROM pages WHERE id = ?').bind(entityId).first();
    if (!page) return c.json({ error: 'not_found' }, 404);
  } else if (entityType === 'content_entry') {
    const entry = await c.env.DB.prepare('SELECT id FROM content_entries WHERE id = ?').bind(entityId).first();
    if (!entry) return c.json({ error: 'not_found' }, 404);
  }

  const rawToken = randomToken(24);
  const tokenHash = await sha256Hex(rawToken);
  const id = randomToken(12);
  const expiresAt = Math.floor(Date.now() / 1000) + PREVIEW_TTL_SECONDS;
  const user = c.get('user');

  await c.env.DB.prepare(
    `INSERT INTO preview_tokens (id, token_hash, entity_type, entity_id, locale, viewport, issued_by, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(id, tokenHash, entityType, entityId, locale, viewport, user.id, expiresAt).run();

  // Mirror in KV for fast validation (optional; D1 is authoritative).
  await c.env.KV.put(`preview:${tokenHash}`, JSON.stringify({ entityType, entityId, locale, viewport, expiresAt }), {
    expirationTtl: PREVIEW_TTL_SECONDS,
  });

  await logAudit(c.env.DB, {
    actorId: user.id,
    action: 'preview.issue',
    entity: entityType,
    entityId,
    detail: { viewport, locale, expiresAt },
  });

  const base = c.env.PUBLIC_BASE_URL.replace(/\/$/, '');
  return c.json({
    token: rawToken,
    url: `${base}/preview/${rawToken}`,
    expiresAt,
    viewport,
    locale,
  }, 201);
});

/** Public (token-gated) preview renderer. */
export const publicPreviewRoutes = new Hono<AppEnv>();

publicPreviewRoutes.get('/:token', async (c) => {
  const raw = c.req.param('token');
  if (!raw || raw.length < 16 || raw.length > 64) return c.notFound();
  const tokenHash = await sha256Hex(raw);

  const row = await c.env.DB
    .prepare(
      `SELECT id, entity_type, entity_id, locale, viewport, expires_at, consumed_at
         FROM preview_tokens WHERE token_hash = ?`,
    )
    .bind(tokenHash)
    .first<{
      id: string;
      entity_type: string;
      entity_id: string;
      locale: string;
      viewport: string;
      expires_at: number;
      consumed_at: number | null;
    }>();

  if (!row) return c.notFound();
  const now = Math.floor(Date.now() / 1000);
  if (row.expires_at < now) return c.html(previewExpiredHtml(), 410, noStoreHeaders());

  // Single use: the first view claims the token in one conditional update. Any later view,
  // including a refresh, finds it already claimed and sees the expired page.
  const claim = await c.env.DB
    .prepare('UPDATE preview_tokens SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL AND expires_at >= ?')
    .bind(now, row.id, now)
    .run();
  if (!claim.meta.changes) return c.html(previewExpiredHtml(), 410, noStoreHeaders());

  if (row.entity_type === 'page') {
    const html = await renderPagePreview(c.env, row.entity_id, row.locale as 'en' | 'hi', row.viewport);
    if (!html) return c.notFound();
    return c.html(html, 200, noStoreHeaders());
  }

  if (row.entity_type === 'content_entry') {
    const html = await renderEntryPreview(c.env, row.entity_id, row.locale as 'en' | 'hi', parseViewport(row.viewport));
    if (!html) return c.notFound();
    return c.html(html, 200, noStoreHeaders());
  }

  return c.html(previewUnsupportedHtml(row.entity_type), 200, noStoreHeaders());
});

function noStoreHeaders(): Record<string, string> {
  return {
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    'Pragma': 'no-cache',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'X-Content-Type-Options': 'nosniff',
  };
}

function previewExpiredHtml(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Preview expired</title></head>
<body style="font-family:system-ui;padding:2rem"><h1>Preview link expired</h1>
<p>Request a new preview from the CMS. Links are valid for 15 minutes.</p></body></html>`;
}

function previewUnsupportedHtml(type: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Preview</title></head>
<body style="font-family:system-ui;padding:2rem"><h1>Preview</h1>
<p>Preview for <code>${escapeHtml(type)}</code> is not yet rendered in full layout. Use the page preview path.</p></body></html>`;
}

async function renderPagePreview(
  env: import('../types').Env,
  pageId: string,
  lang: 'en' | 'hi',
  viewport: string,
): Promise<string | null> {
  const page = await env.DB
    .prepare(
      `SELECT id, slug, lang, title, draft_body, draft_blocks, template,
              published_title, published_body, published_blocks, published_at, review_status, archived_at
         FROM pages WHERE id = ?`,
    )
    .bind(pageId)
    .first<{
      id: string;
      slug: string;
      lang: string;
      title: string;
      draft_body: string;
      draft_blocks: string | null;
      template: string | null;
      published_title: string | null;
      published_body: string | null;
      published_blocks: string | null;
      published_at: number | null;
      review_status: string;
      archived_at: number | null;
    }>();
  if (!page) return null;

  const title = page.title || page.published_title || 'Untitled';
  const blocks = parseStoredBlocks(page.draft_blocks);
  let content: string;
  if (blocks) {
    const t = await loadPublishedConfig(env).then((cfg) => copyOf(cfg, lang));
    content = await renderPageBlocks(env.DB, blocks, t, lang);
  } else {
    content = (page.draft_body || '')
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => `<p>${escapeHtml(p)}</p>`)
      .join('');
  }

  const banner = `
    <div role="status" style="background:#1e3a5f;color:#fff;padding:0.6rem 1rem;font:600 0.9rem/1.4 system-ui;position:sticky;top:0;z-index:100">
      PREVIEW — ${escapeHtml(page.review_status)}${page.archived_at ? ' (archived)' : ''} —
      ${escapeHtml(viewport)} · ${lang === 'hi' ? 'हिन्दी' : 'English'} · Not published ·
      <span style="font-weight:400">Do not share this URL publicly</span>
    </div>`;

  const viewportMeta =
    viewport === 'mobile'
      ? '<meta name="viewport" content="width=390, initial-scale=1">'
      : viewport === 'tablet'
        ? '<meta name="viewport" content="width=768, initial-scale=1">'
        : '<meta name="viewport" content="width=device-width, initial-scale=1">';

  // Re-use public layout when possible; fall back to a minimal shell that still uses site CSS.
  try {
    const html = await layout({
      env,
      lang,
      title: `[Preview] ${title}`,
      description: 'Authenticated draft preview — not for public indexing.',
      path: `/${page.slug}`,
      body: `${banner}<article class="prose">${content}</article>`,
      extraHead: `${viewportMeta}<meta name="robots" content="noindex,nofollow,noarchive">`,
    });
    return html;
  } catch {
    return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">${viewportMeta}
<title>[Preview] ${escapeHtml(title)}</title>
<link rel="stylesheet" href="/site.css">
<meta name="robots" content="noindex,nofollow"></head>
<body>${banner}<main class="container"><article class="prose">${content}</article></main></body></html>`;
  }
}

