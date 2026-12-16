// Stories and public profiles: consent, the approval workflow, and what the public can see.
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv } from './helpers';
import { base32Decode, hotp } from '../src/security/totp';
import { publishScheduledPages } from '../src/scheduled';

const PASSWORD = 'a-long-test-passphrase-1';
let db: ReturnType<typeof createTestDb>;
let env: Record<string, unknown>;

beforeEach(async () => {
  db = createTestDb();
  env = testEnv(db);
  await seedUser(db, { email: 'admin@aas.test', name: 'Admin', password: PASSWORD, roles: ['admin'] });
  await seedUser(db, { email: 'editor@aas.test', name: 'Editor', password: PASSWORD, roles: ['editor'] });
});

const req = (path: string, init: RequestInit = {}) => app.request(path, init, env as never);
const jsonReq = (path: string, body: unknown, extra: Record<string, string> = {}) =>
  req(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body) });
const jsonPut = (path: string, body: unknown, extra: Record<string, string> = {}) =>
  req(path, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body) });

/** Signs in and enrols MFA. Returns the auth headers and the secret for step-up. */
async function session(email: string) {
  const first = await jsonReq('/api/auth/login', { email, password: PASSWORD, turnstileToken: 'x' });
  const login = (await first.clone().json()) as { user?: unknown; csrfToken?: string; challengeToken?: string };
  // Roles without MFA enrolment get a full session at login.
  if (login.user) {
    const cookie = (first.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
    return { secret: '', auth: { Cookie: cookie, 'X-CSRF-Token': login.csrfToken ?? '' } as Record<string, string> };
  }
  const { challengeToken } = login as { challengeToken: string };
  const enroll = await jsonReq('/api/auth/mfa/enroll', { challengeToken });
  const { secret } = (await enroll.json()) as { secret: string };
  const code = await hotp(base32Decode(secret), Math.floor(Date.now() / 1000 / 30));
  const confirm = await jsonReq('/api/auth/mfa/enroll/confirm', { challengeToken, code });
  const cookie = (confirm.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
  const { csrfToken } = (await confirm.json()) as { csrfToken: string };
  return { secret, auth: { Cookie: cookie, 'X-CSRF-Token': csrfToken } as Record<string, string> };
}

/** Completes step-up with the next code (the enrolment code is already used). */
async function stepUp(s: { secret: string; auth: Record<string, string> }) {
  const code = await hotp(base32Decode(s.secret), Math.floor(Date.now() / 1000 / 30) + 1);
  return jsonReq('/api/auth/step-up', { code }, s.auth);
}

async function addConsentedMedia(id: string) {
  await db
    .prepare(
      `INSERT INTO media (id, storage_key, mime, size_bytes, alt_text_en, consent_recorded) VALUES (?, ?, 'image/jpeg', 100, 'A child at a learning centre', 1)`,
    )
    .bind(id, `key-${id}`)
    .run();
}

const storyBody = (over: Record<string, unknown> = {}) => ({
  slug: 'learning-centre-opens',
  titleEn: 'A learning centre opens',
  summaryEn: 'Children now have a place to study after school.',
  bodyEn: 'First paragraph.\n\nSecond paragraph.',
  ...over,
});

describe('stories: approval before anything is public', () => {
  it('hides a draft, shows it only after a different approver approves it', async () => {
    const editor = await session('editor@aas.test');
    const created = await jsonReq('/api/editorial/stories', storyBody(), editor.auth);
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    expect((await req('/s/en/stories/learning-centre-opens')).status).toBe(404);
    expect((await req('/s/en/stories')).status).toBe(200);
    expect(await (await req('/s/en/stories')).text()).not.toContain('A learning centre opens');

    expect((await jsonReq(`/api/editorial/stories/${id}/submit`, {}, editor.auth)).status).toBe(200);

    const admin = await session('admin@aas.test');
    // Approval needs a fresh authenticator code.
    const noStepUp = await jsonReq(`/api/editorial/stories/${id}/approve`, {}, admin.auth);
    expect(noStepUp.status).toBe(403);
    expect(((await noStepUp.json()) as { error: string }).error).toBe('step_up_required');
    expect((await stepUp(admin)).status).toBe(200);
    expect((await jsonReq(`/api/editorial/stories/${id}/approve`, {}, admin.auth)).status).toBe(200);

    const page = await req('/s/en/stories/learning-centre-opens');
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('A learning centre opens');
  });

  it('an editor cannot approve, and nobody approves their own submission', async () => {
    const editor = await session('editor@aas.test');
    const { id } = (await (await jsonReq('/api/editorial/stories', storyBody(), editor.auth)).json()) as { id: string };
    await jsonReq(`/api/editorial/stories/${id}/submit`, {}, editor.auth);
    const asEditor = await jsonReq(`/api/editorial/stories/${id}/approve`, {}, editor.auth);
    expect(asEditor.status).toBe(403);
  });

  it('returns an approved story to draft when it is edited, so the change is reviewed', async () => {
    const editor = await session('editor@aas.test');
    const { id } = (await (await jsonReq('/api/editorial/stories', storyBody(), editor.auth)).json()) as { id: string };
    await jsonReq(`/api/editorial/stories/${id}/submit`, {}, editor.auth);
    const admin = await session('admin@aas.test');
    await stepUp(admin);
    await jsonReq(`/api/editorial/stories/${id}/approve`, {}, admin.auth);
    expect((await req('/s/en/stories/learning-centre-opens')).status).toBe(200);

    const edited = await jsonPut(`/api/editorial/stories/${id}`, storyBody({ titleEn: 'Changed title' }), editor.auth);
    expect(edited.status).toBe(200);
    expect((await req('/s/en/stories/learning-centre-opens')).status).toBe(404);
    const row = await db.prepare('SELECT review_status FROM stories WHERE id = ?').bind(id).first<{ review_status: string }>();
    expect(row?.review_status).toBe('draft');
  });

  it('rejects an unsafe address and a duplicate address', async () => {
    const editor = await session('editor@aas.test');
    const bad = await jsonReq('/api/editorial/stories', storyBody({ slug: 'Not Valid!' }), editor.auth);
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe('invalid_slug');
    expect((await jsonReq('/api/editorial/stories', storyBody(), editor.auth)).status).toBe(201);
    const dup = await jsonReq('/api/editorial/stories', storyBody(), editor.auth);
    expect(dup.status).toBe(409);
  });

  it('refuses a hero photo that is not in the consented library', async () => {
    const editor = await session('editor@aas.test');
    const res = await jsonReq('/api/editorial/stories', storyBody({ heroMediaId: 'no-such-photo' }), editor.auth);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('media_not_consented');
  });
});

describe('people: consent is required', () => {
  const person = (over: Record<string, unknown> = {}) => ({
    nameEn: 'Asha Verma',
    roleEn: 'Board member',
    consentRecorded: '1',
    ...over,
  });

  it('refuses a profile without recorded consent', async () => {
    const editor = await session('editor@aas.test');
    const res = await jsonReq('/api/editorial/people', person({ consentRecorded: '0' }), editor.auth);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('consent_required');
  });

  it('shows an approved profile on the public page, and keeps unapproved profiles off it', async () => {
    const editor = await session('editor@aas.test');
    const created = (await (await jsonReq('/api/editorial/people', person(), editor.auth)).json()) as { id: string };
    await jsonReq('/api/editorial/people', person({ nameEn: 'Ravi Kumar' }), editor.auth);
    await jsonReq(`/api/editorial/people/${created.id}/submit`, {}, editor.auth);
    const admin = await session('admin@aas.test');
    await stepUp(admin);
    await jsonReq(`/api/editorial/people/${created.id}/approve`, {}, admin.auth);

    const html = await (await req('/s/en/people')).text();
    expect(html).toContain('Asha Verma');
    expect(html).not.toContain('Ravi Kumar');
  });

  it('a profile photo must be consented media', async () => {
    const editor = await session('editor@aas.test');
    const res = await jsonReq('/api/editorial/people', person({ photoMediaId: 'missing' }), editor.auth);
    expect(res.status).toBe(400);
    await addConsentedMedia('photo-ok');
    const ok = await jsonReq('/api/editorial/people', person({ photoMediaId: 'photo-ok' }), editor.auth);
    expect(ok.status).toBe(201);
  });
});

describe('hero photos on pages', () => {
  it('a scheduled publish copies the chosen hero photo live', async () => {
    await addConsentedMedia('hero-photo-1');
    const past = Math.floor(Date.now() / 1000) - 60;
    await db
      .prepare(
        `INSERT INTO pages (id, slug, lang, title, draft_body, hero_media_id, review_status, publish_at)
         VALUES ('p1', 'about', 'en', 'About us', 'Our story.', 'hero-photo-1', 'scheduled', ?)`,
      )
      .bind(past)
      .run();
    const published = await publishScheduledPages(env as never, new Date());
    expect(published).toBe(1);
    const row = await db
      .prepare('SELECT published_hero_media_id AS hero FROM pages WHERE id = ?')
      .bind('p1')
      .first<{ hero: string | null }>();
    expect(row?.hero).toBe('hero-photo-1');
  });

  it('the public page shows the consented photo behind the heading', async () => {
    await addConsentedMedia('hero-photo-2');
    await db
      .prepare(
        `INSERT INTO pages (id, slug, lang, title, draft_body, published_title, published_body, published_hero_media_id, published_at, review_status)
         VALUES ('p2', 'about', 'en', 'About us', 'Our story.', 'About us', 'Our story.', 'hero-photo-2', unixepoch(), 'draft')`,
      )
      .run();
    const html = await (await req('/s/en/about')).text();
    expect(html).toContain('/media/hero-photo-2');
    expect(html).toContain('page-hero--image');
  });
});

describe('returning a record for changes', () => {
  it('accepts the reason the admin screen sends, and sends the record back to draft', async () => {
    const editor = await session('editor@aas.test');
    const { id } = (await (await jsonReq('/api/editorial/stories', storyBody({ slug: 'return-test' }), editor.auth)).json()) as { id: string };
    await jsonReq(`/api/editorial/stories/${id}/submit`, {}, editor.auth);
    const admin = await session('admin@aas.test');
    await stepUp(admin);
    const res = await jsonReq(`/api/editorial/stories/${id}/return`, { reason: 'Please add a photo caption.' }, admin.auth);
    expect(res.status).toBe(200);
    const row = await db.prepare('SELECT review_status, review_note FROM stories WHERE id = ?').bind(id).first<{ review_status: string; review_note: string }>();
    expect(row?.review_status).toBe('draft');
    expect(row?.review_note).toBe('Please add a photo caption.');
  });
});

describe('the admin list carries what the shared screens read', () => {
  it('lists review_status for the action buttons and camelCase names for the columns', async () => {
    const editor = await session('editor@aas.test');
    await jsonReq('/api/editorial/stories', storyBody({ slug: 'list-check' }), editor.auth);
    const res = await req('/api/editorial/stories', { headers: editor.auth });
    const { stories } = (await res.json()) as { stories: Record<string, unknown>[] };
    const story = stories.find((x) => x.slug === 'list-check');
    expect(story?.review_status).toBe('draft');
    expect(story?.reviewStatus).toBe('draft');
    expect(story?.titleEn).toBe('A learning centre opens');
  });
});
