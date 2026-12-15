// Schema.org data on public pages: stories are NewsArticles, listed events are Events. Parsed from the HTML.
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, testEnv } from './helpers';

let db: ReturnType<typeof createTestDb>;
let env: Record<string, unknown>;
beforeEach(() => {
  db = createTestDb();
  env = testEnv(db);
});

function ldBlocks(html: string): Record<string, unknown>[] {
  return [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]!) as Record<string, unknown>);
}

describe('page structured data', () => {
  it('describes an approved story as a NewsArticle, and an unapproved story is not shown at all', async () => {
    db.raw.exec(`
      INSERT INTO users (id, email, name, password_hash) VALUES ('u1', 'ed@aas.test', 'Ed', 'x');
      INSERT INTO stories (id, slug, title_en, summary_en, body_en, review_status, updated_at)
        VALUES ('s1', 'camp-day', 'Camp <day> story', 'A summary.', 'Body text.', 'approved', 1767225600);
      INSERT INTO stories (id, slug, title_en, summary_en, body_en, review_status)
        VALUES ('s2', 'draft-story', 'Draft', 'Hidden.', 'Hidden body.', 'draft');
    `);
    const res = await app.request('/s/en/stories/camp-day', {}, env as never);
    expect(res.status).toBe(200);
    const html = await res.text();
    const article = ldBlocks(html).find((b) => b['@type'] === 'NewsArticle');
    expect(article).toBeDefined();
    expect(article!['headline']).toBe('Camp <day> story');
    expect(article!['inLanguage']).toBe('en');
    expect(article!['datePublished']).toBe('2026-01-01T00:00:00.000Z');

    expect((await app.request('/s/en/stories/draft-story', {}, env as never)).status).toBe(404);
  });

  it('lists published events as Event data, and keeps "</script>" in a title from ending the block', async () => {
    db.raw.exec(`
      INSERT INTO events (id, slug, title_en, description_en, venue, starts_at, status)
        VALUES ('e1', 'health-camp', 'Health </script><b>camp</b>', 'Free checkup.', 'Naini Bridge', 1767225600, 'published');
      INSERT INTO events (id, slug, title_en, description_en, starts_at, status)
        VALUES ('e2', 'not-yet', 'Draft event', 'Hidden.', 1767225600, 'draft');
    `);
    const res = await app.request('/s/en/events', {}, env as never);
    const html = await res.text();
    const graph = ldBlocks(html).find((b) => Array.isArray(b['@graph'])) as { '@graph': Record<string, unknown>[] } | undefined;
    expect(graph).toBeDefined();
    expect(graph!['@graph']).toHaveLength(1);
    const event = graph!['@graph'][0]!;
    expect(event['@type']).toBe('Event');
    expect(event['name']).toBe('Health </script><b>camp</b>');
    expect((event['location'] as { name: string }).name).toBe('Naini Bridge');
    // The raw title must not appear unescaped inside the script block.
    expect(html.match(/<\/script>/g)?.length).toBeGreaterThan(0);
    expect(html).not.toContain('Health </script>');
  });
});
