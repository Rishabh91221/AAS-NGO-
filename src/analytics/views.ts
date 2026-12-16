// Page views are counted in KV and written to D1 in batches, not once per visit.
//
// Why shards: Cloudflare KV allows roughly one write per second to a single key. A popular page would
// exceed that, so each view increments one of SHARDS keys chosen at random. The flush sums the shards.
//
// Why a flush: the scheduled Worker (every five minutes) moves the counts into analytics_content_daily
// with one D1 upsert per page per day, then deletes the KV shards it read.
//
// Limits (also documented in docs/ANALYTICS.md):
// - KV has no atomic increment, so two views at the same instant can count as one.
// - A view arriving between the flush's read and delete of its shard is lost; the window is small.
// - Overview figures lag by up to one flush interval (five minutes).
// - No visitor identifiers are stored. The per-IP throttle in the route is held in KV only, as before.
import type { Env } from '../types';

export const VIEW_KEY_PREFIX = 'ana:v1:';
export const VIEW_SHARDS = 10;
const MAX_KEYS_PER_FLUSH = 5000;

export function viewKey(day: string, locale: string, slug: string, shard: number): string {
  return `${VIEW_KEY_PREFIX}${day}:${locale}:${slug}:${shard}`;
}

export function randomShard(): number {
  return Math.floor(Math.random() * VIEW_SHARDS);
}

/** Parses "ana:v1:YYYY-MM-DD:locale:slug:shard". Returns null for anything else. */
export function parseViewKey(name: string): { day: string; locale: string; slug: string } | null {
  if (!name.startsWith(VIEW_KEY_PREFIX)) return null;
  const parts = name.slice(VIEW_KEY_PREFIX.length).split(':');
  if (parts.length !== 4) return null;
  const [day, locale, slug, shard] = parts as [string, string, string, string];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^(en|hi)$/.test(locale) || !/^\d+$/.test(shard)) return null;
  return { day, locale, slug };
}

/** Moves counted views from KV into D1, then removes the KV shards that were written. */
export async function flushContentViews(env: Env): Promise<{ pages: number; views: number }> {
  const groups = new Map<string, { day: string; locale: string; slug: string; views: number; keys: string[] }>();
  let cursor: string | undefined;
  let seen = 0;
  do {
    const page = await env.KV.list({ prefix: VIEW_KEY_PREFIX, cursor, limit: 1000 });
    for (const key of page.keys) {
      if (seen++ >= MAX_KEYS_PER_FLUSH) break;
      const parsed = parseViewKey(key.name);
      if (!parsed) continue;
      const value = Number((await env.KV.get(key.name)) ?? '0');
      const groupKey = `${parsed.day}|${parsed.locale}|${parsed.slug}`;
      const group = groups.get(groupKey) ?? { ...parsed, views: 0, keys: [] };
      group.views += Number.isFinite(value) ? value : 0;
      group.keys.push(key.name);
      groups.set(groupKey, group);
    }
    cursor = page.list_complete || seen >= MAX_KEYS_PER_FLUSH ? undefined : page.cursor;
  } while (cursor);

  let pages = 0;
  let views = 0;
  for (const group of groups.values()) {
    // Write to D1 first. If that fails, the shards stay in KV and the next flush retries them.
    if (group.views > 0) {
      await env.DB.prepare(
        `INSERT INTO analytics_content_daily(day, slug, locale, views) VALUES (?, ?, ?, ?)
         ON CONFLICT(day, slug, locale) DO UPDATE SET views = views + excluded.views`,
      )
        .bind(group.day, group.slug, group.locale, group.views)
        .run();
      pages += 1;
      views += group.views;
    }
    for (const name of group.keys) await env.KV.delete(name);
  }
  return { pages, views };
}
