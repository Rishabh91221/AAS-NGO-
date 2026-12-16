// Scheduled work run by the Worker cron trigger (see wrangler.toml [triggers]).
import type { Env } from './types';
import { logAudit } from './audit';
import { syncMediaUsage } from './media/usage';
import { parseStoredBlocks } from './studio/blocks';
import { hasUnverifiedMarker } from './site/publish-guard';

/** Publishes approved pages whose publish time has passed. Returns how many were published. */
export async function publishScheduledPages(env: Env, now: Date = new Date()): Promise<number> {
  const ts = Math.floor(now.getTime() / 1000);
  const due = await env.DB
    .prepare(`SELECT id, title, draft_body, draft_blocks, seo_title, seo_description FROM pages WHERE review_status = 'scheduled' AND publish_at <= ? AND draft_body <> ''`)
    .bind(ts)
    .all<{ id: string; title: string; draft_body: string; draft_blocks: string | null; seo_title: string | null; seo_description: string | null }>();

  let published = 0;
  for (const row of due.results) {
    // Never publish text that still carries a verification marker. Return the page to draft for review.
    if (hasUnverifiedMarker(row.title, row.draft_body, row.draft_blocks, row.seo_title, row.seo_description)) {
      await env.DB
        .prepare(
          `UPDATE pages SET review_status = 'draft', submitted_by = NULL, publish_at = NULL,
                  review_note = 'Scheduled publish blocked: unverified placeholder text remains.'
            WHERE id = ? AND review_status = 'scheduled'`,
        )
        .bind(row.id)
        .run();
      await logAudit(env.DB, { actorId: null, action: 'page.scheduled_publish_blocked', entity: 'page', entityId: row.id });
      continue;
    }
    const result = await env.DB
      .prepare(
        `UPDATE pages SET published_title = title, published_body = draft_body, published_blocks = draft_blocks, published_template = template, published_hero_media_id = hero_media_id, published_seo_title = seo_title, published_seo_description = seo_description, published_seo_image_media_id = seo_image_media_id, published_at = ?,
                review_status = 'draft', submitted_by = NULL, publish_at = NULL
          WHERE id = ? AND review_status = 'scheduled'`,
      )
      .bind(ts, row.id)
      .run();
    if (result.meta.changes) {
      published += 1;
      const live = await env.DB.prepare('SELECT published_blocks, published_seo_image_media_id, published_hero_media_id FROM pages WHERE id = ?')
        .bind(row.id).first<{ published_blocks: string | null; published_seo_image_media_id: string | null; published_hero_media_id: string | null }>();
      const blocks = parseStoredBlocks(live?.published_blocks ?? null) ?? [];
      await syncMediaUsage(env.DB, 'page', row.id, 'published-studio', blocks.flatMap((block, index) => block.type === 'image' ? [{ mediaId: block.mediaId, fieldKey: `block-${index}` }] : []));
      await syncMediaUsage(env.DB, 'page', row.id, 'published-seo', live?.published_seo_image_media_id ? [{ mediaId: live.published_seo_image_media_id, fieldKey: 'image' }] : []);
      await syncMediaUsage(env.DB, 'page', row.id, 'published-hero', live?.published_hero_media_id ? [{ mediaId: live.published_hero_media_id, fieldKey: 'image' }] : []);
      await logAudit(env.DB, { actorId: null, action: 'page.scheduled_publish', entity: 'page', entityId: row.id });
    }
  }
  return published;
}
