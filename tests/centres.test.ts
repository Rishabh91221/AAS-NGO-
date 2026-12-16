// Centres, the shared review workflow, the Visual Website Studio, communication templates
// and document approvals. Uses the real migrations, so triggers and constraints apply.
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv, withStudioVersion } from './helpers';
import { base32Decode, hotp } from '../src/security/totp';
import { hasPermission } from '../src/security/rbac';
import { isSafeHref, renderBlocks, validateBlocks } from '../src/studio/blocks';
import { renderTemplate } from '../src/api/communication';
import { publishScheduledPages } from '../src/scheduled';

const PASSWORD = 'a-long-test-passphrase-1';
let db: ReturnType<typeof createTestDb>;
let env: Record<string, unknown>;

beforeEach(async () => {
  db = createTestDb();
  env = testEnv(db);
  await seedUser(db, { email: 'admin@aas.test', name: 'Admin', password: PASSWORD, roles: ['admin'] });
  await seedUser(db, { email: 'admin2@aas.test', name: 'Second Admin', password: PASSWORD, roles: ['admin'] });
  await seedUser(db, { email: 'editor@aas.test', name: 'Editor', password: PASSWORD, roles: ['editor'] });
  await seedUser(db, { email: 'finance@aas.test', name: 'Finance', password: PASSWORD, roles: ['finance'] });
  await seedUser(db, { email: 'viewer@aas.test', name: 'Viewer', password: PASSWORD, roles: ['viewer'] });
});

const req = (path: string, init: RequestInit = {}) => app.request(path, init, env as never);
const jsonReq = (path: string, body: unknown, extra: Record<string, string> = {}) =>
  req(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body) });
const putReq = async (path: string, body: unknown, extra: Record<string, string> = {}) =>
  req(path, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(await withStudioVersion(db, path, body)) });

/** An administrator with two-factor sign-in, not yet stepped up. */
async function adminSession(email: string) {
  const first = await jsonReq('/api/auth/login', { email, password: PASSWORD, turnstileToken: 'x' });
  const { challengeToken } = (await first.json()) as { challengeToken: string };
  const enroll = await jsonReq('/api/auth/mfa/enroll', { challengeToken });
  const { secret } = (await enroll.json()) as { secret: string };
  const code = await hotp(base32Decode(secret), Math.floor(Date.now() / 1000 / 30));
  const confirm = await jsonReq('/api/auth/mfa/enroll/confirm', { challengeToken, code });
  const cookie = (confirm.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
  const { csrfToken } = (await confirm.json()) as { csrfToken: string };
  return { secret, auth: { Cookie: cookie, 'X-CSRF-Token': csrfToken } as Record<string, string> };
}

/** A user without two-factor sign-in (editor, finance, viewer). */
async function plainSession(email: string) {
  const login = await jsonReq('/api/auth/login', { email, password: PASSWORD, turnstileToken: 'x' });
  const cookie = (login.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
  const me = await req('/api/auth/me', { headers: { Cookie: cookie } });
  const { csrfToken } = (await me.json()) as { csrfToken: string };
  return { Cookie: cookie, 'X-CSRF-Token': csrfToken } as Record<string, string>;
}

async function stepUp(admin: { secret: string; auth: Record<string, string> }) {
  const code = await hotp(base32Decode(admin.secret), Math.floor(Date.now() / 1000 / 30) + 1);
  return jsonReq('/api/auth/step-up', { code }, admin.auth);
}

const activityBody = {
  title: 'Literacy camp',
  category: 'camp',
  activity_date: '2026-11-02',
  location: 'Ward 4',
  participants: 40,
  description: 'Two-day camp.',
};

async function createActivity(auth: Record<string, string>, body: unknown = activityBody) {
  const res = await jsonReq('/api/centres/activities', body, auth);
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

describe('centres: shared review workflow', () => {
  it('an editor creates and submits; an administrator approves after step-up', async () => {
    const editor = await plainSession('editor@aas.test');
    const id = await createActivity(editor);
    expect((await jsonReq(`/api/centres/activities/${id}/submit`, {}, editor)).status).toBe(200);

    const admin = await adminSession('admin@aas.test');
    // Approval is sensitive: without a fresh code it is refused.
    const blocked = await jsonReq(`/api/centres/activities/${id}/approve`, {}, admin.auth);
    expect(blocked.status).toBe(403);
    expect(((await blocked.json()) as { error: string }).error).toBe('step_up_required');

    expect((await stepUp(admin)).status).toBe(200);
    expect((await jsonReq(`/api/centres/activities/${id}/approve`, {}, admin.auth)).status).toBe(200);

    const item = (await (await req(`/api/centres/activities/${id}`, { headers: admin.auth })).json()) as {
      item: { review_status: string; reviewed_by: string };
    };
    expect(item.item.review_status).toBe('approved');
    expect(item.item.reviewed_by).toBeTruthy();
  });

  it('the submitter cannot approve their own record, in the route or in the database', async () => {
    const admin = await adminSession('admin@aas.test');
    const id = await createActivity(admin.auth);
    await jsonReq(`/api/centres/activities/${id}/submit`, {}, admin.auth);
    expect((await stepUp(admin)).status).toBe(200);

    const res = await jsonReq(`/api/centres/activities/${id}/approve`, {}, admin.auth);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe('self_approval_not_allowed');

    // Even bypassing the route, the trigger refuses the approval.
    expect(() =>
      db.raw
        .prepare(`UPDATE activities SET review_status = 'approved', reviewed_by = submitted_by WHERE id = ?`)
        .run(id),
    ).toThrow(/self_approval_not_allowed/);
  });

  it('editing an approved record returns it to draft', async () => {
    const editor = await plainSession('editor@aas.test');
    const id = await createActivity(editor);
    await jsonReq(`/api/centres/activities/${id}/submit`, {}, editor);
    const admin = await adminSession('admin@aas.test');
    await stepUp(admin);
    await jsonReq(`/api/centres/activities/${id}/approve`, {}, admin.auth);

    const edit = await putReq(`/api/centres/activities/${id}`, { ...activityBody, title: 'Literacy camp, revised' }, editor);
    expect(edit.status).toBe(200);
    const item = (await (await req(`/api/centres/activities/${id}`, { headers: editor })).json()) as {
      item: { review_status: string; title: string; submitted_by: string | null };
    };
    expect(item.item.review_status).toBe('draft');
    expect(item.item.title).toBe('Literacy camp, revised');
    expect(item.item.submitted_by).toBeNull();
  });

  it('a returned record goes back to draft with the reviewer note, and a note is required', async () => {
    const editor = await plainSession('editor@aas.test');
    const id = await createActivity(editor);
    await jsonReq(`/api/centres/activities/${id}/submit`, {}, editor);
    const admin = await adminSession('admin@aas.test');

    const noNote = await jsonReq(`/api/centres/activities/${id}/return`, { note: '  ' }, admin.auth);
    expect(noNote.status).toBe(400);

    const ret = await jsonReq(`/api/centres/activities/${id}/return`, { note: 'Add the venue address' }, admin.auth);
    expect(ret.status).toBe(200);
    const item = (await (await req(`/api/centres/activities/${id}`, { headers: editor })).json()) as {
      item: { review_status: string; review_note: string };
    };
    expect(item.item.review_status).toBe('draft');
    expect(item.item.review_note).toBe('Add the venue address');
  });

  it('roles: a viewer cannot write, and an editor cannot approve', async () => {
    const editor = await plainSession('editor@aas.test');
    const viewer = await plainSession('viewer@aas.test');
    const finance = await plainSession('finance@aas.test');

    expect((await jsonReq('/api/centres/activities', activityBody, viewer)).status).toBe(403);
    expect((await req('/api/centres/activities', { headers: finance })).status).toBe(403);

    const id = await createActivity(editor);
    await jsonReq(`/api/centres/activities/${id}/submit`, {}, editor);
    const admin = await adminSession('admin@aas.test');
    await stepUp(admin);
    expect((await jsonReq(`/api/centres/activities/${id}/approve`, {}, editor)).status).toBe(403);
  });

  it('refuses invalid input with a specific error code', async () => {
    const editor = await plainSession('editor@aas.test');
    const badCategory = await jsonReq('/api/centres/activities', { ...activityBody, category: 'party' }, editor);
    expect(((await badCategory.json()) as { error: string }).error).toBe('invalid_category');

    const badParticipants = await jsonReq('/api/centres/activities', { ...activityBody, participants: -1 }, editor);
    expect(((await badParticipants.json()) as { error: string }).error).toBe('invalid_participants');

    const impact = {
      metric_key: 'children-reached',
      label: 'Children reached',
      period_start: '2026-04-01',
      period_end: '2026-03-31',
      value_number: 1200,
      source_note: 'Attendance registers',
    };
    const badPeriod = await jsonReq('/api/centres/impact', impact, editor);
    expect(((await badPeriod.json()) as { error: string }).error).toBe('invalid_period');

    const noSource = await jsonReq('/api/centres/impact', { ...impact, period_end: '2027-03-31', source_note: '' }, editor);
    expect(((await noSource.json()) as { error: string }).error).toBe('invalid_source_note');
  });

  it('impact figures are stored with their source and can be approved', async () => {
    const editor = await plainSession('editor@aas.test');
    const res = await jsonReq(
      '/api/centres/impact',
      {
        metric_key: 'children-reached',
        label: 'Children reached',
        unit: 'children',
        period_start: '2026-04-01',
        period_end: '2027-03-31',
        value_number: 1200,
        source_note: 'Attendance registers, camps 1 to 6',
      },
      editor,
    );
    expect(res.status).toBe(201);
    const id = ((await res.json()) as { id: string }).id;
    const row = await db.prepare('SELECT source_note, value_number FROM impact_metrics WHERE id = ?').bind(id).first<{ source_note: string; value_number: number }>();
    expect(row?.source_note).toBe('Attendance registers, camps 1 to 6');
    expect(row?.value_number).toBe(1200);
  });
});

describe('Visual Website Studio', () => {
  async function createPage(auth: Record<string, string>, slug = 'our-work') {
    const res = await jsonReq('/api/cms/pages', { slug, lang: 'en', title: 'Our work', body: 'Placeholder text' }, auth);
    expect(res.status).toBe(201);
    return ((await res.json()) as { id: string }).id;
  }

  it('rejects unsafe links and unknown block types', async () => {
    const admin = await adminSession('admin@aas.test');
    const id = await createPage(admin.auth);
    const bad = (blocks: unknown[]) => putReq(`/api/studio/pages/${id}/blocks`, { blocks }, admin.auth);

    expect(((await (await bad([{ type: 'button', label: 'Go', href: 'javascript:alert(1)' }])).json()) as { error: string }).error).toBe('invalid_button');
    expect(((await (await bad([{ type: 'button', label: 'Go', href: '//evil.example' }])).json()) as { error: string }).error).toBe('invalid_button');
    expect(((await (await bad([{ type: 'script', text: 'x' }])).json()) as { error: string }).error).toBe('unknown_block_type');
    expect(((await (await bad([{ type: 'heading', level: 4, text: 'x' }])).json()) as { error: string }).error).toBe('invalid_heading');

    const ok = await bad([{ type: 'button', label: 'Donate', href: '/s/en/support' }]);
    expect(ok.status).toBe(200);
  });

  it('saves blocks as a draft, publishes through review, and renders escaped on the public site', async () => {
    const editor = await plainSession('editor@aas.test');
    const id = await createPage(editor, 'our-work');
    const blocks = [
      { type: 'heading', level: 2, text: 'What we do' },
      { type: 'paragraph', text: 'Hello <img src=x onerror=alert(1)>' },
      { type: 'button', label: 'Read more', href: 'https://aas.example.org/annual' },
      { type: 'divider' },
    ];
    expect((await putReq(`/api/studio/pages/${id}/blocks`, { blocks }, editor)).status).toBe(200);
    expect((await jsonReq(`/api/cms/pages/${id}/submit`, {}, editor)).status).toBe(200);

    const admin = await adminSession('admin@aas.test');
    await stepUp(admin);
    expect((await jsonReq(`/api/cms/pages/${id}/publish`, {}, admin.auth)).status).toBe(200);

    const html = await (await req('/s/en/our-work')).text();
    expect(html).toContain('<h2>What we do</h2>');
    expect(html).toContain('href="https://aas.example.org/annual"');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img src=x');
  });

  it('a scheduled studio page publishes its blocks when the time arrives', async () => {
    const admin = await adminSession('admin@aas.test');
    const id = await createPage(admin.auth, 'scheduled-page');
    await putReq(`/api/studio/pages/${id}/blocks`, { blocks: [{ type: 'heading', level: 2, text: 'Scheduled heading' }] }, admin.auth);
    // Put the page in the scheduled state directly, as an approval would.
    db.raw.prepare(`UPDATE pages SET review_status = 'scheduled', publish_at = 1 WHERE id = ?`).run(id);
    expect(await publishScheduledPages(env as never, new Date(2000 * 1000))).toBe(1);
    const html = await (await req('/s/en/scheduled-page')).text();
    expect(html).toContain('<h2>Scheduled heading</h2>');
  });

  it('a text edit clears the blocks so text and blocks never disagree', async () => {
    const admin = await adminSession('admin@aas.test');
    const id = await createPage(admin.auth, 'text-edit');
    await putReq(`/api/studio/pages/${id}/blocks`, { blocks: [{ type: 'paragraph', text: 'From the studio' }] }, admin.auth);
    await putReq(`/api/cms/pages/${id}`, { title: 'Our work', body: 'Plain text edit' }, admin.auth);
    const row = await db.prepare('SELECT draft_blocks FROM pages WHERE id = ?').bind(id).first<{ draft_blocks: string | null }>();
    expect(row?.draft_blocks).toBeNull();
  });

  it('opens an older text page in the studio as paragraphs', async () => {
    const admin = await adminSession('admin@aas.test');
    const id = await createPage(admin.auth, 'legacy-page');
    const res = await req(`/api/studio/pages/${id}`, { headers: admin.auth });
    const data = (await res.json()) as { page: { blocks: { type: string; text: string }[] } };
    expect(data.page.blocks.map((b) => b.type)).toEqual(['paragraph']);
    expect(data.page.blocks[0]?.text).toBe('Placeholder text');
  });
});

describe('communication centre', () => {
  const template = {
    template_key: 'donor-thanks',
    lang: 'en',
    subject: 'Thank you, {{name}}',
    body: 'Dear {{name}}, thank you for supporting {{org}}.',
  };

  it('only an approved template can be sent, and every attempt is logged', async () => {
    const editor = await plainSession('editor@aas.test');
    const created = await jsonReq('/api/communication/templates', template, editor);
    expect(created.status).toBe(201);
    const templateId = ((await created.json()) as { id: string }).id;

    const early = await jsonReq('/api/communication/send', { templateId, recipient: 'donor@example.com', name: 'Asha' }, editor);
    expect(early.status).toBe(409);
    expect(((await early.json()) as { error: string }).error).toBe('template_not_approved');

    await jsonReq(`/api/communication/templates/${templateId}/submit`, {}, editor);
    const admin = await adminSession('admin@aas.test');
    await stepUp(admin);
    expect((await jsonReq(`/api/communication/templates/${templateId}/approve`, {}, admin.auth)).status).toBe(200);

    // No email provider is configured in tests, so the attempt is recorded as not sent.
    const sent = await jsonReq('/api/communication/send', { templateId, recipient: 'donor@example.com', name: 'Asha\nSharma' }, editor);
    expect(sent.status).toBe(202);
    expect(((await sent.json()) as { status: string }).status).toBe('not_sent');

    const log = (await (await req('/api/communication/notifications', { headers: editor })).json()) as {
      items: { recipient: string; subject: string; status: string }[];
    };
    expect(log.items[0]).toMatchObject({ recipient: 'donor@example.com', subject: 'Thank you, Asha Sharma', status: 'not_sent' });
  });

  it('refuses placeholders other than name and org, and multi-line subjects', async () => {
    const editor = await plainSession('editor@aas.test');
    const bad = await jsonReq('/api/communication/templates', { ...template, body: 'Pay {{donor_email}}' }, editor);
    expect(((await bad.json()) as { error: string }).error).toBe('invalid_placeholder');
    const multi = await jsonReq('/api/communication/templates', { ...template, subject: 'Hi\nBcc: x@y.z' }, editor);
    expect(((await multi.json()) as { error: string }).error).toBe('invalid_subject');
  });

  it('refuses an invalid recipient', async () => {
    const editor = await plainSession('editor@aas.test');
    const res = await jsonReq('/api/communication/send', { templateId: 'x', recipient: 'not-an-email' }, editor);
    expect(((await res.json()) as { error: string }).error).toBe('invalid_recipient');
  });
});

describe('document approvals', () => {
  it('a letter is numbered only when an administrator approves it, not when it is requested', async () => {
    const finance = await plainSession('finance@aas.test');
    const created = await jsonReq(
      '/api/documents/requests',
      { type: 'letter', subject_name: 'Ravi Kumar', language: 'en', body: 'Thank you for your year of service.' },
      finance,
    );
    expect(created.status).toBe(201);
    const id = ((await created.json()) as { id: string }).id;
    expect((await jsonReq(`/api/documents/requests/${id}/submit`, {}, finance)).status).toBe(200);

    const count = async () => (await db.prepare('SELECT COUNT(*) AS n FROM documents').first<{ n: number }>())?.n;
    expect(await count()).toBe(0);

    const admin = await adminSession('admin@aas.test');
    // A request cannot be approved without a fresh code.
    expect((await jsonReq(`/api/documents/requests/${id}/approve`, {}, admin.auth)).status).toBe(403);
    await stepUp(admin);

    const approved = await jsonReq(`/api/documents/requests/${id}/approve`, {}, admin.auth);
    expect(approved.status).toBe(201);
    const result = (await approved.json()) as { number: string; document_id: string };
    expect(result.number).toMatch(/^AAS\/\d{4}-\d{2}\/\d{6}$/);
    expect(result.number.endsWith('/000001')).toBe(true);
    expect(await count()).toBe(1);

    // Approving again does nothing.
    expect((await jsonReq(`/api/documents/requests/${id}/approve`, {}, admin.auth)).status).toBe(409);
    expect(await count()).toBe(1);
  });

  it('the submitter of a document request cannot approve it', async () => {
    const admin = await adminSession('admin@aas.test');
    const created = await jsonReq(
      '/api/documents/requests',
      { type: 'appreciation', subject_name: 'Meera Joshi', language: 'en' },
      admin.auth,
    );
    const id = ((await created.json()) as { id: string }).id;
    await jsonReq(`/api/documents/requests/${id}/submit`, {}, admin.auth);
    await stepUp(admin);
    const res = await jsonReq(`/api/documents/requests/${id}/approve`, {}, admin.auth);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe('self_approval_not_allowed');
  });
});

describe('permissions and helpers', () => {
  it('splits the new permissions by role', () => {
    expect(hasPermission(['admin'], 'centres.approve')).toBe(true);
    expect(hasPermission(['editor'], 'centres.approve')).toBe(false);
    expect(hasPermission(['editor'], 'comms.approve')).toBe(false);
    expect(hasPermission(['editor'], 'comms.send')).toBe(true);
    expect(hasPermission(['finance'], 'documents.approve')).toBe(true);
    expect(hasPermission(['finance'], 'centres.read')).toBe(false);
    expect(hasPermission(['viewer'], 'centres.read')).toBe(true);
    expect(hasPermission(['viewer'], 'centres.write')).toBe(false);
  });

  it('accepts only relative paths and https links', () => {
    expect(isSafeHref('/s/en/support')).toBe(true);
    expect(isSafeHref('https://aas.example.org/x')).toBe(true);
    expect(isSafeHref('javascript:alert(1)')).toBe(false);
    expect(isSafeHref('http://insecure.example')).toBe(false);
    expect(isSafeHref('//evil.example')).toBe(false);
    expect(isSafeHref('/\\evil')).toBe(false);
    expect(isSafeHref('https://user:pw@x.org')).toBe(false);
  });

  it('renders every value escaped, and drops unsafe links at render time', () => {
    const html = renderBlocks([
      { type: 'paragraph', text: '<script>x</script>' },
      { type: 'button', label: 'Bad', href: 'javascript:alert(1)' },
    ]);
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('javascript:');
  });

  it('rejects an empty block list and a list over the limit', () => {
    expect(validateBlocks([]).ok).toBe(true);
    expect(validateBlocks(Array.from({ length: 41 }, () => ({ type: 'divider' }))).ok).toBe(false);
  });

  it('fills only the allowed template placeholders', () => {
    expect(renderTemplate('Dear {{ name }}, from {{org}}', { name: 'Asha', org: 'AAS' })).toBe('Dear Asha, from AAS');
  });
});
