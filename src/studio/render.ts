// Public rendering of a studio page. Feeds read approved records; everything is escaped.
import { escapeHtml } from '../lib/escape';
import { parseStoredBlocks, renderBlocks, type Block, type FeedSource, type MediaSliderSlide } from './blocks';
import { fill, type Copy, type CopyKey } from '../site/copy';
import { mediaSrcSet, type VariantRecord } from '../media/variants';

const fmtNumber = (n: number) => Number(n).toLocaleString('en-IN');
const empty = (text: string) => `<p class="muted">${escapeHtml(text)}</p>`;

async function responsiveMediaSources(db: D1Database, blocks: Block[]): Promise<Map<string, string>> {
  const ids = new Set<string>();
  for (const block of blocks) {
    if (block.type === 'image') ids.add(block.mediaId);
    if (block.type === 'media-slider') {
      for (const slide of block.slides) {
        if (slide.type === 'image') ids.add(slide.mediaId);
      }
    }
  }
  if (!ids.size) return new Map();

  const placeholders = Array.from(ids, () => '?').join(', ');
  const rows = await db
    .prepare(
      `SELECT id, media_id AS mediaId, variant_key AS variantKey, width, height, format,
              storage_key AS storageKey, status
         FROM media_variants
        WHERE media_id IN (${placeholders}) AND status = 'ready'`,
    )
    .bind(...ids)
    .all<VariantRecord>();
  const grouped = new Map<string, VariantRecord[]>();
  for (const row of rows.results) {
    const list = grouped.get(row.mediaId) ?? [];
    list.push(row);
    grouped.set(row.mediaId, list);
  }
  return new Map(
    Array.from(ids, (id) => [id, mediaSrcSet({ PUBLIC_BASE_URL: '' }, id, grouped.get(id) ?? [])]),
  );
}

/** Governance kinds map to their wording keys. Unknown kinds show their stored name. */
const KIND_KEY: Record<string, CopyKey> = {
  board_meeting: 'kindBoardMeeting',
  resolution: 'kindResolution',
  policy: 'kindPolicy',
  annual_return: 'kindAnnualReturn',
};

async function attachmentLinks(db: D1Database, table: string, ownerId: string, t: Copy): Promise<string> {
  const rows = await db
    .prepare("SELECT id FROM attachments WHERE owner_table = ? AND owner_id = ? AND is_public = 1 AND scan_status = 'clean' ORDER BY created_at DESC")
    .bind(table, ownerId)
    .all<{ id: string }>();
  return rows.results
    .map((r) => ` <a href="/files/${escapeHtml(r.id)}">${escapeHtml(t.download)}</a>`)
    .join('');
}

/** Each feed is a fixed query over approved records. Unapproved records never reach a visitor. */
async function renderFeed(db: D1Database, source: FeedSource, t: Copy): Promise<string> {
  switch (source) {
    case 'impact': {
      const rows = await db
        .prepare(
          `SELECT label, value_number, unit, period_start, period_end, source_note FROM impact_metrics
            WHERE review_status = 'approved' ORDER BY period_end DESC, label LIMIT 40`,
        )
        .all<{ label: string; value_number: number; unit: string | null; period_start: string; period_end: string; source_note: string }>();
      if (rows.results.length === 0) return empty(t.impactEmpty);
      const body = rows.results
        .map(
          (r) =>
            `<tr><td>${escapeHtml(r.label)}</td><td>${escapeHtml(fmtNumber(r.value_number))}${r.unit ? ` ${escapeHtml(r.unit)}` : ''}</td>` +
            `<td>${escapeHtml(fill(t.periodRange, { from: r.period_start, to: r.period_end }))}</td><td>${escapeHtml(r.source_note)}</td></tr>`,
        )
        .join('');
      return `<div class="table-wrap"><table class="table"><thead><tr><th>${escapeHtml(t.measure)}</th><th>${escapeHtml(t.value)}</th><th>${escapeHtml(t.period)}</th><th>${escapeHtml(t.source)}</th></tr></thead><tbody>${body}</tbody></table></div>`;
    }
    case 'activities': {
      const rows = await db
        .prepare(
          `SELECT title, category, activity_date, location, participants FROM activities
            WHERE review_status = 'approved' ORDER BY activity_date DESC LIMIT 40`,
        )
        .all<{ title: string; category: string; activity_date: string; location: string | null; participants: number }>();
      if (rows.results.length === 0) return empty(t.activitiesEmpty);
      return `<ul class="feed-list">${rows.results
        .map(
          (r) =>
            `<li><strong>${escapeHtml(r.title)}</strong>, ${escapeHtml(r.activity_date)}` +
            `${r.location ? `, ${escapeHtml(r.location)}` : ''} · ${escapeHtml(fmtNumber(r.participants))} ${escapeHtml(t.participants)}</li>`,
        )
        .join('')}</ul>`;
    }
    case 'reports': {
      const rows = await db
        .prepare(
          `SELECT id, title, period_start, period_end FROM reports
            WHERE review_status = 'approved' AND EXISTS (
              SELECT 1 FROM attachments a WHERE a.owner_table = 'reports' AND a.owner_id = reports.id AND a.is_public = 1 AND a.scan_status = 'clean'
            ) ORDER BY period_end DESC LIMIT 40`,
        )
        .all<{ id: string; title: string; period_start: string; period_end: string }>();
      if (rows.results.length === 0) return empty(t.reportsEmpty);
      const items = await Promise.all(
        rows.results.map(
          async (r) =>
            `<li><strong>${escapeHtml(r.title)}</strong> (${escapeHtml(fill(t.periodRange, { from: r.period_start, to: r.period_end }))})` +
            `${await attachmentLinks(db, 'reports', r.id, t)}</li>`,
        ),
      );
      return `<ul class="feed-list">${items.join('')}</ul>`;
    }
    case 'transparency': {
      // Conflict declarations are never published through a feed.
      const rows = await db
        .prepare(
          `SELECT id, kind, title, meeting_date FROM governance_items
            WHERE review_status = 'approved' AND kind <> 'conflict_declaration' ORDER BY meeting_date DESC, title LIMIT 60`,
        )
        .all<{ id: string; kind: string; title: string; meeting_date: string | null }>();
      if (rows.results.length === 0) return empty(t.governanceEmpty);
      const items = await Promise.all(
        rows.results.map(
          async (r) => {
            const kindKey = KIND_KEY[r.kind];
            const kind = kindKey ? t[kindKey] : r.kind.replace(/_/g, ' ');
            return (
              `<li><strong>${escapeHtml(r.title)}</strong> (${escapeHtml(kind)}${
                r.meeting_date ? `, ${escapeHtml(r.meeting_date)}` : ''
              })${await attachmentLinks(db, 'governance_items', r.id, t)}</li>`
            );
          },
        ),
      );
      return `<ul class="feed-list">${items.join('')}</ul>`;
    }
  }
}

/**
 * Renders a list of live feed blocks on its own, for listing pages such as /impact.
 * Each feed reads approved records only.
 */
export async function renderFeeds(db: D1Database, sources: FeedSource[], t: Copy): Promise<string> {
  const parts: string[] = [];
  for (const source of sources) parts.push(await renderFeed(db, source, t));
  return parts.join('');
}

async function renderMediaSlider(
  db: D1Database,
  block: Extract<Block, { type: 'media-slider' }>,
  srcSets: Map<string, string>,
): Promise<string> {
  const valid: MediaSliderSlide[] = [];
  for (const slide of block.slides) {
    if (slide.type === 'image') {
      const media = await db.prepare("SELECT id FROM media WHERE id = ? AND mime LIKE 'image/%' AND consent_recorded = 1 AND consent_revoked_at IS NULL").bind(slide.mediaId).first<{ id: string }>();
      if (media) valid.push(slide);
      continue;
    }
    const media = await db.prepare("SELECT id FROM media WHERE id = ? AND mime LIKE 'video/%' AND consent_recorded = 1 AND consent_revoked_at IS NULL").bind(slide.mediaId).first<{ id: string }>();
    if (!media) continue;
    if (slide.posterMediaId) {
      const poster = await db.prepare("SELECT id FROM media WHERE id = ? AND mime LIKE 'image/%' AND consent_recorded = 1 AND consent_revoked_at IS NULL").bind(slide.posterMediaId).first<{ id: string }>();
      if (!poster) valid.push({ type: 'video', mediaId: slide.mediaId, ...(slide.caption ? { caption: slide.caption } : {}) });
      else valid.push(slide);
    } else {
      valid.push(slide);
    }
  }
  if (valid.length === 0) return '';
  const label = valid.some((slide) => slide.type === 'video') ? 'Media slider' : 'Image slider';
  const slides = (await Promise.all(valid.map(async (slide, index) => {
    if (slide.type === 'image') {
      const srcSet = srcSets.get(slide.mediaId) ?? '';
      return `<figure class="media-slider__slide${index === 0 ? ' is-active' : ''}" role="group" aria-roledescription="slide" aria-label="${index + 1} of ${valid.length}"><img src="/media/${slide.mediaId}"${srcSet ? ` srcset="${escapeHtml(srcSet)}" sizes="(max-width: 768px) 100vw, 1200px"` : ''} alt="${escapeHtml(slide.alt)}" loading="${index === 0 ? 'eager' : 'lazy'}" decoding="async">${slide.caption ? `<figcaption>${escapeHtml(slide.caption)}</figcaption>` : ''}</figure>`;
    }
    return `<figure class="media-slider__slide${index === 0 ? ' is-active' : ''}" role="group" aria-roledescription="slide" aria-label="${index + 1} of ${valid.length}"><video muted loop playsinline${slide.posterMediaId ? ` poster="/media/${slide.posterMediaId}"` : ''} preload="metadata" aria-label="${slide.caption ? escapeHtml(slide.caption) : 'Short video'}"><source src="/media/${slide.mediaId}"></video>${slide.caption ? `<figcaption>${escapeHtml(slide.caption)}</figcaption>` : ''}</figure>`;
  }))).join('');
  const dots = block.dots ? `<div class="media-slider__dots" role="tablist" aria-label="Choose slide">${valid.map((_, i) => `<button type="button" role="tab" aria-label="Go to slide ${i + 1}" aria-selected="${i === 0 ? 'true' : 'false'}" data-slide="${i}"${i === 0 ? ' tabindex="0"' : ' tabindex="-1"' }></button>`).join('')}</div>` : '';
  const arrows = block.arrows ? '<button type="button" class="media-slider__arrow media-slider__arrow--prev" data-slider-prev aria-label="Previous slide">&#8249;</button><button type="button" class="media-slider__arrow media-slider__arrow--next" data-slider-next aria-label="Next slide">&#8250;</button>' : '';
  return `<section class="media-slider media-slider--${block.size}" data-media-slider data-autoplay="${block.autoplay ? 'true' : 'false'}" data-interval="${block.interval}" tabindex="0" role="region" aria-roledescription="carousel" aria-label="${label}"><div class="media-slider__stage">${slides}</div>${arrows}${dots}</section>`;
}

/**
 * Renders blocks in order. Static blocks use renderBlocks; feeds read approved records; a shared
 * section renders its published version. Only published sections are read, so an unapproved edit
 * never reaches a visitor. Sections cannot contain sections (depth limit and validation).
 */
export async function renderPageBlocks(db: D1Database, blocks: Block[], t: Copy, lang: string, depth = 0): Promise<string> {
  const parts: string[] = [];
  const srcSets = await responsiveMediaSources(db, blocks);
  for (const block of blocks) {
    if (block.type === 'media-slider') {
      parts.push(await renderMediaSlider(db, block, srcSets));
    } else if (block.type === 'image') {
      const srcSet = srcSets.get(block.mediaId) ?? '';
      parts.push(
        `<figure class="studio-image"><img src="/media/${block.mediaId}"${srcSet ? ` srcset="${escapeHtml(srcSet)}" sizes="(max-width: 768px) 100vw, 960px"` : ''} alt="${escapeHtml(block.alt)}" loading="lazy" decoding="async">${
          block.caption ? `<figcaption>${escapeHtml(block.caption)}</figcaption>` : ''
        }</figure>`,
      );
    } else if (block.type === 'feed') {
      parts.push(await renderFeed(db, block.source, t));
    } else if (block.type === 'shared') {
      if (depth > 0) continue;
      const row = await db
        .prepare('SELECT published_blocks FROM saved_sections WHERE id = ? AND lang = ? AND published_blocks IS NOT NULL')
        .bind(block.sectionId, lang)
        .first<{ published_blocks: string }>();
      const inner = row ? parseStoredBlocks(row.published_blocks, { allowShared: false }) : null;
      if (inner) parts.push(await renderPageBlocks(db, inner, t, lang, depth + 1));
    } else {
      parts.push(renderBlocks([block]));
    }
  }
  return parts.join('');
}
