// CMS editing: search and share details, draft preview, and restoring earlier revisions.
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv, withStudioVersion } from './helpers';
import { base32Decode, hotp } from '../src/security/totp';
import { publishScheduledPages } from '../src/scheduled';

const PASSWORD = 'a-long-test-passphrase-1';
let db: ReturnType<typeof createTestDb>;
let env: Record<string, unknown>;

beforeEach(async () => {
  db = createTestDb();
  env = testEnv(db);
  await seedUser(db, { email: 'editor@aas.test', name: 'Editor', password: PASSWORD, roles: ['editor'] });
});

const req = (path: string, init: RequestInit = {}) => app.request(path, init, env as never);
const jsonReq = async (path: string, body: unknown, extra: Record<string, string> = {}) =>
  req(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(await withStudioVersion(db, path, body)) });
const jsonPut = async (path: string, body: unknown, extra: Record<string, string> = {}) =>
  req(path, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(await withStudioVersion(db, path, body)) });

/** Editors have no MFA enrolment, so login returns a full session. */
async function editorAuth(): Promise<Record<string, string>> {
  const res = await jsonReq('/api/auth/login', { email: 'editor@aas.test', password: PASSWORD, turnstileToken: 'x' });
  const body = (await res.json()) as { csrfToken: string };
  const cookie = (res.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
  return { Cookie: cookie, 'X-CSRF-Token': body.csrfToken };
}

async function insertPage(id: string, over: Partial<Record<string, string | number | null>> = {}) {
  const row = { slug: 'about', lang: 'en', title: 'About us', draft_body: 'Our story.', ...over };
  await db
    .prepare('INSERT INTO pages (id, slug, lang, title, draft_body) VALUES (?, ?, ?, ?, ?)')
    .bind(id, row.slug, row.lang, row.title, row.draft_body)
    .run();
}

describe('search and share details', () => {
  it('refuses a title or description that is too long', async () => {
    await insertPage('p1');
    const auth = await editorAuth();
    const longTitle = await jsonPut('/api/cms/pages/p1', { title: 'T', body: 'B', seoTitle: 'x'.repeat(71) }, auth);
    expect(longTitle.status).toBe(400);
    expect(((await longTitle.json()) as { error: string }).error).toBe('seo_title_too_long');
    const longDesc = await jsonPut('/api/cms/pages/p1', { title: 'T', body: 'B', seoDescription: 'x'.repeat(161) }, auth);
    expect(((await longDesc.json()) as { error: string }).error).toBe('seo_description_too_long');
  });

  it('a published page carries its description and share tags to the public', async () => {
    const past = Math.floor(Date.now() / 1000) - 60;
    await db
      .prepare(
        `INSERT INTO pages (id, slug, lang, title, draft_body, seo_title, seo_description, review_status, publish_at)
         VALUES ('p2', 'about', 'en', 'About us', 'Our story.', 'About AAS | Our story', 'Who we are and what we do.', 'scheduled', ?)`,
      )
      .bind(past)
      .run();
    expect(await publishScheduledPages(env as never, new Date())).toBe(1);
    const html = await (await req('/s/en/about')).text();
    expect(html).toContain('<meta name="description" content="Who we are and what we do.">');
    expect(html).toContain('og:title');
    expect(html).toContain('About AAS | Our story');
  });

  it('a draft with search details is not public until published', async () => {
    await insertPage('p3');
    const auth = await editorAuth();
    await jsonPut('/api/cms/pages/p3', { title: 'About us', body: 'Draft text.', seoDescription: 'Draft only.' }, auth);
    expect((await req('/s/en/about')).status).toBe(404);
  });
});

describe('draft preview', () => {
  it('shows the draft to an editor, marked as a draft and kept out of search engines', async () => {
    await insertPage('p4', { draft_body: 'A paragraph that only the draft has.' });
    const auth = await editorAuth();
    const res = await req('/api/cms/pages/p4/preview', { headers: auth });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('A paragraph that only the draft has.');
    expect(html).toContain('Draft preview.');
    expect(html).toContain('noindex');
  });

  it('is not available to anyone who is not signed in', async () => {
    await insertPage('p5');
    const res = await req('/api/cms/pages/p5/preview');
    expect(res.status).not.toBe(200);
  });
});

describe('version history', () => {
  it('snapshots and restores Studio blocks with their page template', async () => {
    await db
      .prepare(
        'INSERT INTO pages (id, slug, lang, title, draft_body, draft_blocks, template) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .bind('p-blocks', 'blocks', 'en', 'Block page', 'Old block text', '[{"type":"heading","level":2,"text":"Old block text"}]', 'landing')
      .run();
    const auth = await editorAuth();
    const saved = await jsonPut('/api/cms/pages/p-blocks', { title: 'Text page', body: 'Replaced blocks.' }, auth);
    expect(saved.status).toBe(200);
    const revisions = await req('/api/cms/pages/p-blocks/revisions', { headers: auth });
    const { revisions: items } = await revisions.json() as { revisions: { id: string }[] };
    expect(items).toHaveLength(1);

    const preview = await req(`/api/cms/pages/p-blocks/revisions/${items[0]!.id}`, { headers: auth });
    const { revision } = await preview.json() as { revision: { draft_blocks: string; template: string } };
    expect(JSON.parse(revision.draft_blocks)).toEqual([{ type: 'heading', level: 2, text: 'Old block text' }]);
    expect(revision.template).toBe('landing');

    const restored = await jsonReq(`/api/cms/pages/p-blocks/restore/${items[0]!.id}`, {}, auth);
    expect(restored.status).toBe(200);
    const page = await db
      .prepare('SELECT draft_blocks, template FROM pages WHERE id = ?')
      .bind('p-blocks')
      .first<{ draft_blocks: string; template: string }>();
    expect(JSON.parse(page!.draft_blocks)).toEqual([{ type: 'heading', level: 2, text: 'Old block text' }]);
    expect(page!.template).toBe('landing');
  });

  it('restores an earlier revision into the draft and keeps the current draft as a revision', async () => {
    await insertPage('p6', { draft_body: 'Current text.' });
    await db
      .prepare(`INSERT INTO page_revisions (id, page_id, title, body) VALUES ('r1', 'p6', 'Old title', 'Old text.')`)
      .run();
    const auth = await editorAuth();
    const res = await jsonReq('/api/cms/pages/p6/restore/r1', {}, auth);
    expect(res.status).toBe(200);
    const page = await db.prepare('SELECT title, draft_body, review_status FROM pages WHERE id = ?').bind('p6').first<{ title: string; draft_body: string; review_status: string }>();
    expect(page?.draft_body).toBe('Old text.');
    expect(page?.title).toBe('Old title');
    expect(page?.review_status).toBe('draft');
    const count = await db.prepare('SELECT COUNT(*) AS n FROM page_revisions WHERE page_id = ?').bind('p6').first<{ n: number }>();
    expect(count?.n).toBe(2);
  });

  it('does not restore a revision that belongs to another page', async () => {
    await insertPage('p7');
    await insertPage('p8', { slug: 'contact' });
    await db.prepare(`INSERT INTO page_revisions (id, page_id, title, body) VALUES ('r2', 'p8', 'T', 'B')`).run();
    const res = await jsonReq('/api/cms/pages/p7/restore/r2', {}, await editorAuth());
    expect(res.status).toBe(404);
  });
});
