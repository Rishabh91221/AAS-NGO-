// After a publish: a public page is fresh within a minute, and the sitemap lists only published pages.
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, testEnv } from './helpers';

let db: ReturnType<typeof createTestDb>;
let env: Record<string, unknown>;
const req = (path: string, init: RequestInit = {}) => app.request(path, init, env as never);

beforeEach(() => {
  db = createTestDb();
  env = testEnv(db);
});

async function addPage(id: string, slug: string, published: boolean) {
  await db
    .prepare(
      `INSERT INTO pages (id, slug, lang, title, draft_body, published_title, published_body, published_at)
       VALUES (?, ?, 'en', ?, 'draft', ?, 'published text', ?)`,
    )
    .bind(id, slug, slug, published ? slug : null, published ? 1 : null)
    .run();
}

describe('publishing: cache and sitemap', () => {
  it('serves public pages with a one-minute cache, so a publish shows within a minute', async () => {
    await addPage('p1', 'annual-report', true);
    const res = await req('/s/en/annual-report');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=60');
  });

  it('lists published pages in the sitemap and leaves out unpublished ones', async () => {
    await addPage('p1', 'annual-report', true);
    await addPage('p2', 'draft-only', false);
    const xml = await (await req('/sitemap.xml')).text();
    expect(xml).toContain('/s/en/annual-report');
    expect(xml).not.toContain('/s/en/draft-only');
  });
});
