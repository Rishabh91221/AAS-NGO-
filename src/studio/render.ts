// Public rendering of a studio page. Feeds read approved records; everything is escaped.
import { escapeHtml } from '../lib/escape';
import { parseStoredBlocks, renderBlocks, type Block, type FeedSource } from './blocks';
import { fill, type Copy, type CopyKey } from '../site/copy';

const fmtNumber = (n: number) => Number(n).toLocaleString('en-IN');
const empty = (text: string) => `<p class="muted">${escapeHtml(text)}</p>`;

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

/**
 * Renders blocks in order. Static blocks use renderBlocks; feeds read approved records; a shared
 * section renders its published version. Only published sections are read, so an unapproved edit
 * never reaches a visitor. Sections cannot contain sections (depth limit and validation).
 */
export async function renderPageBlocks(db: D1Database, blocks: Block[], t: Copy, lang: string, depth = 0): Promise<string> {
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.type === 'feed') {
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
