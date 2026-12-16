// End to end, as the team will run it before go-live: a landing page built from a saved section,
// the section submitted and approved with a step-up code, the page published, and the public page checked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv, withStudioVersion } from './helpers';
import { base32Decode, hotp } from '../src/security/totp';

const PASSWORD = 'a-long-test-passphrase-1';
let db: ReturnType<typeof createTestDb>;
let env: Record<string, unknown>;

beforeEach(async () => {
  // Only the Date clock is faked, so each step-up code belongs to a new 30-second step.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.now());
  db = createTestDb();
  env = testEnv(db);
  await seedUser(db, { email: 'admin@aas.test', name: 'Admin', password: PASSWORD, roles: ['admin'] });
  await seedUser(db, { email: 'editor@aas.test', name: 'Editor', password: PASSWORD, roles: ['editor'] });
});

afterEach(() => vi.useRealTimers());

const req = (path: string, init: RequestInit = {}) => app.request(path, init, env as never);
const jsonReq = (path: string, body: unknown, extra: Record<string, string> = {}) =>
  req(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body) });
const putJson = async (path: string, body: unknown, auth: Record<string, string>) =>
  req(path, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(await withStudioVersion(db, path, body)) });

interface Session {
  auth: Record<string, string>;
  secret?: string;
}

/** Password-only session (editors). */
async function plainSession(email: string): Promise<Session> {
  const login = await jsonReq('/api/auth/login', { email, password: PASSWORD, turnstileToken: 'x' });
  const cookie = (login.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
  const me = (await (await req('/api/auth/me', { headers: { Cookie: cookie } })).json()) as { csrfToken: string };
  return { auth: { Cookie: cookie, 'X-CSRF-Token': me.csrfToken } };
}

/** Administrator with two-factor sign-in enrolled. */
async function adminSession(email: string): Promise<Session> {
  const first = await jsonReq('/api/auth/login', { email, password: PASSWORD, turnstileToken: 'x' });
  const { challengeToken } = (await first.json()) as { challengeToken: string };
  const enroll = await jsonReq('/api/auth/mfa/enroll', { challengeToken });
  const { secret } = (await enroll.json()) as { secret: string };
  const code = await hotp(base32Decode(secret), Math.floor(Date.now() / 1000 / 30));
  const confirm = await jsonReq('/api/auth/mfa/enroll/confirm', { challengeToken, code });
  const cookie = (confirm.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
  const { csrfToken } = (await confirm.json()) as { csrfToken: string };
  return { secret, auth: { Cookie: cookie, 'X-CSRF-Token': csrfToken } };
}

/** Moves the clock on one 30-second step, then confirms the current code. A code is never reused. */
async function stepUp(s: Session) {
  vi.setSystemTime(Date.now() + 30_000);
  const code = await hotp(base32Decode(s.secret!), Math.floor(Date.now() / 1000 / 30));
  const res = await jsonReq('/api/auth/step-up', { code }, s.auth);
  expect(res.status).toBe(200);
}

const SECTION_BLOCKS = [
  { type: 'cards', items: [{ title: 'Ration kits', text: 'Winter ration for 200 families.' }] },
];

const LANDING_BLOCKS = (sectionId: string) => [
  { type: 'hero', title: 'Winter care drive', text: 'Warm clothes and ration for families this season.', label: 'Support', href: '/support' },
  { type: 'shared', sectionId },
];

describe('phase 2 end to end: landing page with a saved section', () => {
  /** Creates a section, submits it, and has an administrator approve it. Sections must be approved before a page can place them. */
  async function approvedSection(editor: Session, admin: Session, blocks: unknown[] = SECTION_BLOCKS, name = 'Winter support') {
    const res = await jsonReq('/api/sections', { name, lang: 'en', blocks }, editor.auth);
    expect(res.status).toBe(201);
    const id = ((await res.json()) as { id: string }).id;
    expect((await jsonReq(`/api/sections/${id}/submit`, {}, editor.auth)).status).toBe(200);
    await stepUp(admin);
    expect((await jsonReq(`/api/sections/${id}/approve`, {}, admin.auth)).status).toBe(200);
    return id;
  }

  async function draftLandingPage(editor: Session, blocks: unknown[]) {
    const created = await jsonReq('/api/cms/pages', { slug: 'winter-drive', lang: 'en', title: 'Winter drive', body: 'Draft' }, editor.auth);
    expect(created.status).toBe(201);
    const pageId = ((await created.json()) as { id: string }).id;
    const placed = await putJson(`/api/studio/pages/${pageId}/blocks`, { blocks, template: 'landing' }, editor.auth);
    expect(placed.status).toBe(200);
    return pageId;
  }

  it('rejects stale Studio saves for pages and saved sections without overwriting the newer draft', async () => {
    const editor = await plainSession('editor@aas.test');
    const created = await jsonReq('/api/cms/pages', { slug: 'version-check', lang: 'en', title: 'Version check', body: 'Draft' }, editor.auth);
    const pageId = ((await created.json()) as { id: string }).id;
    const pagePath = `/api/studio/pages/${pageId}/blocks`;
    const pageDetail = await req(`/api/studio/pages/${pageId}`, { headers: editor.auth });
    const pageVersion = ((await pageDetail.json()) as { page: { content_version: number } }).page.content_version;
    const currentPage = [{ type: 'heading', level: 2, text: 'Current page draft' }];
    expect((await putJson(pagePath, { blocks: currentPage, expectedVersion: pageVersion }, editor.auth)).status).toBe(200);
    const stalePage = await putJson(pagePath, {
      blocks: [{ type: 'heading', level: 2, text: 'Stale page draft' }],
      expectedVersion: pageVersion,
    }, editor.auth);
    expect(stalePage.status).toBe(409);
    expect(((await stalePage.json()) as { error: string }).error).toBe('edit_conflict');
    const pageRow = await db.prepare('SELECT draft_blocks FROM pages WHERE id = ?').bind(pageId).first<{ draft_blocks: string }>();
    expect(pageRow?.draft_blocks).toContain('Current page draft');

    const sectionCreated = await jsonReq('/api/sections', {
      name: 'Version check section',
      lang: 'en',
      blocks: currentPage,
    }, editor.auth);
    const sectionId = ((await sectionCreated.json()) as { id: string }).id;
    const sectionPath = `/api/sections/${sectionId}`;
    const sectionDetail = await req(sectionPath, { headers: editor.auth });
    const sectionVersion = ((await sectionDetail.json()) as { section: { contentVersion: number } }).section.contentVersion;
    expect((await putJson(sectionPath, { blocks: currentPage, expectedVersion: sectionVersion }, editor.auth)).status).toBe(200);
    const staleSection = await putJson(sectionPath, {
      blocks: [{ type: 'heading', level: 2, text: 'Stale section draft' }],
      expectedVersion: sectionVersion,
    }, editor.auth);
    expect(staleSection.status).toBe(409);
    expect(((await staleSection.json()) as { error: string }).error).toBe('edit_conflict');
    const sectionRow = await db.prepare('SELECT draft_blocks FROM saved_sections WHERE id = ?').bind(sectionId).first<{ draft_blocks: string }>();
    expect(sectionRow?.draft_blocks).toContain('Current page draft');
  });

  it('builds, approves with a code, publishes, and shows the approved section on the public page', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin = await adminSession('admin@aas.test');

    // 1. Editor creates a saved section, submits it, and the administrator approves it with a code.
    const sectionId = await approvedSection(editor, admin);

    // 2. Editor builds the landing page around the approved section and submits it.
    const pageId = await draftLandingPage(editor, LANDING_BLOCKS(sectionId));
    expect((await jsonReq(`/api/cms/pages/${pageId}/submit`, {}, editor.auth)).status).toBe(200);
    expect((await req('/s/en/winter-drive')).status).toBe(404); // not public until published

    // 3. Administrator publishes the page with a fresh code.
    await stepUp(admin);
    expect((await jsonReq(`/api/cms/pages/${pageId}/publish`, {}, admin.auth)).status).toBe(200);

    // 4. The public page shows the hero and the approved section, in the landing frame.
    const page = await req('/s/en/winter-drive');
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('Winter care drive');
    expect(html).toContain('Ration kits');
    expect(html).toContain('class="landing"');
  });

  it('a page made only of a saved section can be saved and published', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin = await adminSession('admin@aas.test');
    const sectionId = await approvedSection(editor, admin);
    const pageId = await draftLandingPage(editor, [{ type: 'shared', sectionId }]);
    expect((await jsonReq(`/api/cms/pages/${pageId}/submit`, {}, editor.auth)).status).toBe(200);
    await stepUp(admin);
    expect((await jsonReq(`/api/cms/pages/${pageId}/publish`, {}, admin.auth)).status).toBe(200);
    expect(await (await req('/s/en/winter-drive')).text()).toContain('Ration kits');
  });

  it('an unapproved section cannot be placed on a page', async () => {
    const editor = await plainSession('editor@aas.test');
    const created = await jsonReq('/api/sections', { name: 'Draft only', lang: 'en', blocks: SECTION_BLOCKS }, editor.auth);
    const sectionId = ((await created.json()) as { id: string }).id;
    const page = await jsonReq('/api/cms/pages', { slug: 'winter-drive', lang: 'en', title: 'Winter drive', body: 'Draft' }, editor.auth);
    const pageId = ((await page.json()) as { id: string }).id;
    const res = await putJson(`/api/studio/pages/${pageId}/blocks`, { blocks: [{ type: 'shared', sectionId }], template: 'landing' }, editor.auth);
    expect(res.status).toBe(400);
  });

  it('a later edit to the section does not reach visitors until it is approved again', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin = await adminSession('admin@aas.test');
    const sectionId = await approvedSection(editor, admin);
    const pageId = await draftLandingPage(editor, LANDING_BLOCKS(sectionId));
    await jsonReq(`/api/cms/pages/${pageId}/submit`, {}, editor.auth);
    await stepUp(admin);
    await jsonReq(`/api/cms/pages/${pageId}/publish`, {}, admin.auth);

    // Editor changes the section text. It returns to draft; visitors still see the approved version.
    const edited = [{ type: 'cards', items: [{ title: 'Blankets', text: 'Unreviewed edit.' }] }];
    expect((await putJson(`/api/sections/${sectionId}`, { blocks: edited }, editor.auth)).status).toBe(200);
    const before = await (await req('/s/en/winter-drive')).text();
    expect(before).toContain('Ration kits');
    expect(before).not.toContain('Unreviewed edit.');

    // Re-approval publishes the change.
    await jsonReq(`/api/sections/${sectionId}/submit`, {}, editor.auth);
    await stepUp(admin);
    expect((await jsonReq(`/api/sections/${sectionId}/approve`, {}, admin.auth)).status).toBe(200);
    expect(await (await req('/s/en/winter-drive')).text()).toContain('Blankets');
  });

  it('refuses a section approval by the person who submitted it', async () => {
    const admin = await adminSession('admin@aas.test');
    const created = await jsonReq('/api/sections', { name: 'Own', lang: 'en', blocks: SECTION_BLOCKS }, admin.auth);
    const sectionId = ((await created.json()) as { id: string }).id;
    await jsonReq(`/api/sections/${sectionId}/submit`, {}, admin.auth);
    await stepUp(admin);
    const res = await jsonReq(`/api/sections/${sectionId}/approve`, {}, admin.auth);
    expect(res.status).not.toBe(200);
  });

  it('a published page at slug "home" replaces the built-in homepage', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin = await adminSession('admin@aas.test');
    const created = await jsonReq('/api/cms/pages', { slug: 'home', lang: 'en', title: 'Welcome home', body: 'Draft' }, editor.auth);
    const pageId = ((await created.json()) as { id: string }).id;
    await putJson(`/api/studio/pages/${pageId}/blocks`, { blocks: [{ type: 'hero', title: 'Our new homepage' }], template: 'landing' }, editor.auth);
    await jsonReq(`/api/cms/pages/${pageId}/submit`, {}, editor.auth);
    await stepUp(admin);
    expect((await jsonReq(`/api/cms/pages/${pageId}/publish`, {}, admin.auth)).status).toBe(200);
    const html = await (await req('/s/en')).text();
    expect(html).toContain('Our new homepage');
    expect(html).not.toContain('Building stronger communities');
  });
});
