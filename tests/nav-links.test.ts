// Links to CMS pages that are still drafts must not appear on the public site,
// because they would lead to a 404. They appear once the page is published.
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, testEnv } from './helpers';

const db = createTestDb();
const env = testEnv(db);
const req = (path: string) => app.request(path, {}, env as never);

function setPublished(slug: string, lang: string, on: boolean) {
  db.raw
    .prepare('UPDATE pages SET published_at = ?, published_title = title, published_body = draft_body WHERE slug = ? AND lang = ?')
    .run(on ? 1700000000 : null, slug, lang);
}

describe('public links to unpublished pages', () => {
  beforeEach(() => {
    setPublished('transparency', 'en', false);
  });

  it('leaves out a footer link to a draft page', async () => {
    const html = await (await req('/s/en/events')).text();
    expect(html).not.toContain('href="/s/en/transparency"');
    // Links to code routes are unaffected.
    expect(html).toContain('href="/s/en/events"');
  });

  it('shows the link again once the page is published', async () => {
    setPublished('transparency', 'en', true);
    const html = await (await req('/s/en/events')).text();
    expect(html).toContain('href="/s/en/transparency"');
  });
});
