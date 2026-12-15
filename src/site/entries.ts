// Content entries as they appear on the public site, and as they appear in the CMS preview.
// Both paths use this module, so the preview cannot drift from the published page.
import { escapeHtml } from '../lib/escape';
import type { Env } from '../types';
import { layout } from './layout';

export type EntryLang = 'en' | 'hi';
export type PreviewViewport = 'desktop' | 'tablet' | 'mobile';

export const VIEWPORT_WIDTH: Record<PreviewViewport, string> = {
  desktop: '100%',
  tablet: '768px',
  mobile: '390px',
};

export function parseViewport(value: string | undefined): PreviewViewport {
  return value === 'tablet' || value === 'mobile' ? value : 'desktop';
}

export function parseLang(value: string | undefined): EntryLang {
  return value === 'hi' ? 'hi' : 'en';
}

interface EntryRow {
  id: string;
  type_id: string;
  slug: string;
  title: string;
  data_json: string;
  review_status: string;
  review_note: string | null;
  type_key: string;
  type_label: string;
}

interface FieldRow {
  key: string;
  label: string;
  kind: string;
}

function parseData(json: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(json || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** The article body: a title, then each field's label and value. Every value is escaped. */
export function renderEntryArticle(
  entry: { title: string; slug: string; typeLabel: string },
  fields: FieldRow[],
  data: Record<string, unknown>,
): { html: string; missing: string[] } {
  const missing: string[] = [];
  const items = fields
    .map((f) => {
      const raw = data[f.key];
      const empty = raw === undefined || raw === null || raw === '';
      if (empty) missing.push(f.label);
      const value = empty
        ? '<span class="muted">—</span>'
        : f.kind === 'boolean'
          ? raw === true || raw === 1 || raw === 'true' ? 'Yes' : 'No'
          : escapeHtml(String(raw));
      return `<div class="entry-field"><dt>${escapeHtml(f.label)}</dt><dd>${value}</dd></div>`;
    })
    .join('');
  const html = `<article class="prose entry">
      <p class="muted">${escapeHtml(entry.typeLabel)}</p>
      <h1>${escapeHtml(entry.title)}</h1>
      <dl class="entry-fields">${items || '<p class="muted">This entry has no fields.</p>'}</dl>
    </article>`;
  return { html, missing };
}

/** Public page for an approved entry. Returns null when the entry is not approved, so it is not found. */
export async function renderPublicEntry(env: Env, lang: EntryLang, typeKey: string, slug: string): Promise<string | null> {
  const entry = await env.DB
    .prepare(
      `SELECT e.id, e.type_id, e.slug, e.title, e.data_json, e.review_status, e.review_note,
              t.key AS type_key, t.label AS type_label
         FROM content_entries e JOIN content_types t ON t.id = e.type_id
        WHERE t.key = ? AND e.slug = ? AND e.review_status = 'approved'`,
    )
    .bind(typeKey, slug)
    .first<EntryRow>();
  if (!entry) return null;
  const fields = await env.DB
    .prepare('SELECT key, label, kind FROM content_fields WHERE type_id = ? ORDER BY position, key')
    .bind(entry.type_id)
    .all<FieldRow>();
  const data = parseData(entry.data_json);
  const { html } = renderEntryArticle({ title: entry.title, slug: entry.slug, typeLabel: entry.type_label }, fields.results ?? [], data);
  const summary = typeof data.summary === 'string' ? data.summary.slice(0, 160) : '';
  return layout({
    env,
    lang,
    title: entry.title,
    description: summary,
    path: `/entries/${entry.type_key}/${entry.slug}`,
    body: `<main class="container">${html}</main>`,
  });
}

/**
 * CMS preview of a draft entry, in the public layout, framed at the chosen width.
 * It is marked as a draft and kept out of search. It never changes the entry or its status.
 */
export async function renderEntryPreview(
  env: Env,
  entryId: string,
  lang: EntryLang,
  viewport: PreviewViewport,
): Promise<string | null> {
  const entry = await env.DB
    .prepare(
      `SELECT e.id, e.type_id, e.slug, e.title, e.data_json, e.review_status, e.review_note,
              t.key AS type_key, t.label AS type_label
         FROM content_entries e JOIN content_types t ON t.id = e.type_id WHERE e.id = ?`,
    )
    .bind(entryId)
    .first<EntryRow>();
  if (!entry) return null;
  const fields = await env.DB
    .prepare('SELECT key, label, kind FROM content_fields WHERE type_id = ? ORDER BY position, key')
    .bind(entry.type_id)
    .all<FieldRow>();
  const data = parseData(entry.data_json);
  const { html, missing } = renderEntryArticle({ title: entry.title, slug: entry.slug, typeLabel: entry.type_label }, fields.results ?? [], data);
  const banner = `<div role="status" class="preview-banner">PREVIEW — ${escapeHtml(entry.review_status)} · ${escapeHtml(viewport)} · ${lang === 'hi' ? 'हिन्दी' : 'English'} · Not published. Do not share this URL.</div>`;
  const warnings = missing.length
    ? `<aside class="card preview-warning"><strong>Missing fields:</strong> ${missing.map((m) => escapeHtml(m)).join(', ')}</aside>`
    : '';
  const review = entry.review_note ? `<p class="muted"><strong>Review note:</strong> ${escapeHtml(entry.review_note)}</p>` : '';
  // Search preview: the same title and description the public page would send to search engines.
  const summary = typeof data.summary === 'string' ? data.summary.slice(0, 160) : '';
  const seo = `<aside class="card preview-seo" aria-label="Search preview"><p class="muted">Search result preview</p><p class="seo-title">${escapeHtml(entry.title)}</p><p class="seo-description">${escapeHtml(summary || 'No summary yet: search engines will show the start of the page.')}</p></aside>`;
  const framed = `<main class="container"><div class="preview-frame" style="max-width:${VIEWPORT_WIDTH[viewport]};margin:0 auto">${banner}${warnings}${seo}${html}${review}</div></main>`;
  const viewportMeta = viewport === 'mobile'
    ? '<meta name="viewport" content="width=390, initial-scale=1">'
    : viewport === 'tablet'
      ? '<meta name="viewport" content="width=768, initial-scale=1">'
      : '<meta name="viewport" content="width=device-width, initial-scale=1">';
  return layout({
    env,
    lang,
    title: `[Preview] ${entry.title}`,
    description: 'Authenticated draft preview. Not for public indexing.',
    path: `/entries/${entry.type_key}/${entry.slug}`,
    body: framed,
    extraHead: `${viewportMeta}<meta name="robots" content="noindex,nofollow,noarchive">`,
  });
}
