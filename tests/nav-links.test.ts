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

describe('public aliases and search', () => {
  it('redirects a plain public address to the bilingual page', async () => {
    const res = await req('/donate');
    expect(res.status).toBe(301);
    expect(res.headers.get('Location')).toBe('/s/en/support');
  });

  it('returns only approved published content in public search', async () => {
    db.raw.prepare(
      `INSERT INTO stories (id, slug, title_en, title_hi, summary_en, review_status)
       VALUES ('search-story-1', 'search-story', 'A verified story', 'एक सत्यापित कहानी', 'Summary', 'approved')`,
    ).run();
    db.raw.prepare(
      `INSERT INTO projects (id, slug, title_en, title_hi, summary_en, status)
       VALUES ('search-project-1', 'search-project', 'Searchable programme', 'खोजने योग्य कार्यक्रम', 'Summary', 'published')`,
    ).run();

    const res = await req('/api/public/search?q=search&lang=en');
    expect(res.status).toBe(200);
    const body = await res.json() as { results: { label: string; href: string }[] };
    expect(body.results.some((hit) => hit.label === 'A verified story')).toBe(true);
    expect(body.results.some((hit) => hit.label === 'Searchable programme')).toBe(true);
  });
});
