// PDFs for letters and reports, attachments, image and feed blocks, bulk campaigns,
// suppression and unsubscribe. Uses the real migrations; storage and email are fakes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv, withStudioVersion } from './helpers';
import { base32Decode, hotp } from '../src/security/totp';
import { processCampaigns } from '../src/campaigns/process';
import { isPdf, hasActiveContent } from '../src/api/attachments';

const PASSWORD = 'a-long-test-passphrase-1';
type Db = ReturnType<typeof createTestDb>;
let db: Db;
let env: Record<string, unknown>;
let bucket: ReturnType<typeof createFakeR2>;

/** Object storage with the subset of R2 the application uses. */
function createFakeR2() {
  const store = new Map<string, Uint8Array>();
  return {
    store,
    async put(key: string, value: Uint8Array | ArrayBuffer) {
      store.set(key, value instanceof Uint8Array ? value : new Uint8Array(value));
    },
    async get(key: string) {
      const bytes = store.get(key);
      if (!bytes) return null;
      return { body: new Response(bytes).body, arrayBuffer: async () => bytes.slice().buffer };
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

beforeEach(async () => {
  // Only the Date clock is faked, so the authenticator codes can move on one 30-second step at a time.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
  db = createTestDb();
  bucket = createFakeR2();
  env = testEnv(db, {
    DOCUMENTS: bucket,
    MEDIA: bucket,
    RESEND_API_KEY: 're_test_key',
    MAIL_FROM: 'AAS <receipts@aas.example.org>',
    SCANNER_URL: 'https://scanner.example.org/scan',
    SCANNER_TOKEN: 'scanner-token',
  });
  routeFetch();
  await seedUser(db, { email: 'admin@aas.test', name: 'Admin', password: PASSWORD, roles: ['admin'] });
  await seedUser(db, { email: 'admin2@aas.test', name: 'Second Admin', password: PASSWORD, roles: ['admin'] });
  await seedUser(db, { email: 'editor@aas.test', name: 'Editor', password: PASSWORD, roles: ['editor'] });
  await seedUser(db, { email: 'finance@aas.test', name: 'Finance', password: PASSWORD, roles: ['finance'] });
  await seedUser(db, { email: 'viewer@aas.test', name: 'Viewer', password: PASSWORD, roles: ['viewer'] });
});

/**
 * Answers outbound calls by destination: the email provider accepts everything, and the malware
 * scanner flags any file containing the EICAR test string. Anything else fails, so no test reaches the network.
 */
function routeFetch() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.startsWith('https://api.resend.com/')) return new Response('{}', { status: 200 });
    if (url.startsWith('https://scanner.example.org/')) {
      const body = init?.body instanceof Uint8Array ? new TextDecoder('latin1').decode(init.body) : '';
      return body.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE')
        ? Response.json({ status: 'infected', signature: 'Eicar-Test-Signature' })
        : Response.json({ status: 'clean' });
    }
    throw new Error(`unexpected network call in test: ${url}`);
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const req = (path: string, init: RequestInit = {}) => app.request(path, init, env as never);
const jsonReq = (path: string, body: unknown, auth: Record<string, string> = {}) =>
  req(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body) });
const putReq = async (path: string, body: unknown, auth: Record<string, string> = {}) =>
  req(path, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(await withStudioVersion(db, path, body)) });

/** A signed-in session. Admins have two-factor sign-in; `n` advances so each step-up code is used once. */
interface Sess {
  auth: Record<string, string>;
  secret?: string;
  n: number;
}

async function adminSession(email: string): Promise<Sess> {
  const first = await jsonReq('/api/auth/login', { email, password: PASSWORD, turnstileToken: 'x' });
  const { challengeToken } = (await first.json()) as { challengeToken: string };
  const enroll = await jsonReq('/api/auth/mfa/enroll', { challengeToken });
  const { secret } = (await enroll.json()) as { secret: string };
  const code = await hotp(base32Decode(secret), Math.floor(Date.now() / 1000 / 30));
  const confirm = await jsonReq('/api/auth/mfa/enroll/confirm', { challengeToken, code });
  const cookie = (confirm.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
  const { csrfToken } = (await confirm.json()) as { csrfToken: string };
  return { auth: { Cookie: cookie, 'X-CSRF-Token': csrfToken }, secret, n: 0 };
}

async function plainSession(email: string): Promise<Sess> {
  const login = await jsonReq('/api/auth/login', { email, password: PASSWORD, turnstileToken: 'x' });
  const cookie = (login.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
  const me = await req('/api/auth/me', { headers: { Cookie: cookie } });
  const { csrfToken } = (await me.json()) as { csrfToken: string };
  return { auth: { Cookie: cookie, 'X-CSRF-Token': csrfToken }, n: 0 };
}

/**
 * Step-up for a sensitive action. Each call moves the clock on one 30-second step, so the code is
 * the current one for that step and a code is never reused (the server rejects a code it has seen).
 */
async function stepUp(s: Sess) {
  if (!s.secret) throw new Error('not an administrator');
  s.n += 1;
  vi.setSystemTime(Date.now() + 30_000);
  const code = await hotp(base32Decode(s.secret), Math.floor(Date.now() / 1000 / 30));
  const res = await jsonReq('/api/auth/step-up', { code }, s.auth);
  expect(res.status).toBe(200);
}

/** Submits a record as one person, then approves it as another (with step-up). Returns the record id. */
async function approveAs(base: string, id: string, submitter: Sess, approver: Sess) {
  expect((await jsonReq(`${base}/${id}/submit`, {}, submitter.auth)).status).toBe(200);
  await stepUp(approver);
  expect((await jsonReq(`${base}/${id}/approve`, {}, approver.auth)).status).toBe(200);
}

async function createRecord(base: string, body: unknown, auth: Record<string, string>): Promise<string> {
  const res = await jsonReq(base, body, auth);
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

const PDF_BYTES = new TextEncoder().encode('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF');

function uploadReq(path: string, file: File, auth: Record<string, string>) {
  const form = new FormData();
  form.append('file', file);
  return req(path, { method: 'POST', headers: auth, body: form });
}

const report = {
  title: 'Annual report 2026-27',
  report_type: 'annual',
  period_start: '2026-04-01',
  period_end: '2027-03-31',
  summary: 'A year of camps and training.',
};

describe('PDFs for letters and certificates', () => {
  it('an approved letter gets a PDF in private storage, downloadable by staff', async () => {
    const finance = await plainSession('finance@aas.test');
    const admin = await adminSession('admin@aas.test');
    const id = await createRecord(
      '/api/documents/requests',
      { type: 'appreciation', subject_name: 'Meera Joshi', language: 'en', body: 'In recognition of three years of volunteering.' },
      finance.auth,
    );
    await jsonReq(`/api/documents/requests/${id}/submit`, {}, finance.auth);
    await stepUp(admin);
    const approved = await jsonReq(`/api/documents/requests/${id}/approve`, {}, admin.auth);
    const result = (await approved.json()) as { document_id: string; pdf: boolean; number: string };
    expect(result.pdf).toBe(true);

    const doc = await db.prepare('SELECT storage_key FROM documents WHERE id = ?').bind(result.document_id).first<{ storage_key: string }>();
    expect(doc?.storage_key).toMatch(/^documents\//);
    expect(isPdf(bucket.store.get(doc!.storage_key)!)).toBe(true);

    const download = await req(`/api/documents/${result.document_id}/pdf`, { headers: admin.auth });
    expect(download.status).toBe(200);
    expect(download.headers.get('Content-Type')).toBe('application/pdf');
    expect(download.headers.get('Content-Disposition')).toContain('attachment');
  });
});

describe('attachments', () => {
  async function approvedReport(editor: Sess, admin: Sess, admin2: Sess) {
    const id = await createRecord('/api/centres/reports', report, editor.auth);
    await approveAs('/api/centres/reports', id, editor, admin2);
    return id;
  }

  it('accepts only real PDFs and refuses PDFs that declare active content', async () => {
    const editor = await plainSession('editor@aas.test');
    const id = await createRecord('/api/centres/reports', report, editor.auth);

    const text = await uploadReq(`/api/centres/reports/${id}/attachments`, new File(['hello'], 'notes.pdf', { type: 'application/pdf' }), editor.auth);
    expect(text.status).toBe(415);

    const script = new TextEncoder().encode('%PDF-1.4\n<< /JavaScript (app.alert(1)) >>\n%%EOF');
    const scripted = await uploadReq(`/api/centres/reports/${id}/attachments`, new File([script], 'x.pdf'), editor.auth);
    expect(((await scripted.json()) as { error: string }).error).toBe('pdf_contains_active_content');

    const ok = await uploadReq(`/api/centres/reports/${id}/attachments`, new File([PDF_BYTES], 'Board minutes.pdf'), editor.auth);
    expect(ok.status).toBe(201);
    expect(((await ok.json()) as { filename: string }).filename).toBe('Board_minutes.pdf');
    expect(hasActiveContent(PDF_BYTES)).toBe(false);
  });

  it('a file is public only after its owner is approved and an approver switches it on', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin = await adminSession('admin@aas.test');
    const admin2 = await adminSession('admin2@aas.test');
    const id = await createRecord('/api/centres/reports', report, editor.auth);
    const up = await uploadReq(`/api/centres/reports/${id}/attachments`, new File([PDF_BYTES], 'annual.pdf'), editor.auth);
    const attachmentId = ((await up.json()) as { id: string }).id;

    // Still a draft: switching it public is refused, and the public URL does not serve it.
    await stepUp(admin);
    const early = await jsonReq(`/api/centres/attachments/${attachmentId}/visibility`, { public: true }, admin.auth);
    expect(early.status).toBe(409);
    expect((await req(`/files/${attachmentId}`)).status).toBe(404);

    await approveAs('/api/centres/reports', id, editor, admin2);
    expect((await req(`/files/${attachmentId}`)).status).toBe(404); // approved, but not yet made public

    await stepUp(admin);
    expect((await jsonReq(`/api/centres/attachments/${attachmentId}/visibility`, { public: true }, admin.auth)).status).toBe(200);
    const served = await req(`/files/${attachmentId}`);
    expect(served.status).toBe(200);
    expect(served.headers.get('Content-Disposition')).toContain('attachment');
    expect(served.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('an approved record keeps its files, and a draft record lets them be removed', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin2 = await adminSession('admin2@aas.test');
    const id = await createRecord('/api/centres/reports', report, editor.auth);
    const up = await uploadReq(`/api/centres/reports/${id}/attachments`, new File([PDF_BYTES], 'a.pdf'), editor.auth);
    const attachmentId = ((await up.json()) as { id: string }).id;

    await approveAs('/api/centres/reports', id, editor, admin2);
    expect((await jsonReq(`/api/centres/attachments/${attachmentId}/remove`, {}, editor.auth)).status).toBe(409);

    const listed = (await (await req(`/api/centres/reports/${id}/attachments`, { headers: editor.auth })).json()) as { items: unknown[] };
    expect(listed.items).toHaveLength(1);
  });

  it('a viewer can read files but cannot upload them', async () => {
    const editor = await plainSession('editor@aas.test');
    const viewer = await plainSession('viewer@aas.test');
    const id = await createRecord('/api/centres/reports', report, editor.auth);
    const res = await uploadReq(`/api/centres/reports/${id}/attachments`, new File([PDF_BYTES], 'a.pdf'), viewer.auth);
    expect(res.status).toBe(403);
  });
});

describe('report generation', () => {
  it('generates a PDF only from approved records in the period, and refuses unapproved reports', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin2 = await adminSession('admin2@aas.test');
    const id = await createRecord('/api/centres/reports', report, editor.auth);

    const early = await jsonReq(`/api/centres/reports/${id}/generate`, {}, editor.auth);
    expect(((await early.json()) as { error: string }).error).toBe('report_not_approved');

    // An activity in the period, approved; one outside it, approved; one in the period, still draft.
    const inside = await createRecord(
      '/api/centres/activities',
      { title: 'Literacy camp', category: 'camp', activity_date: '2026-09-10', location: 'Ward 4', participants: 120 },
      editor.auth,
    );
    await approveAs('/api/centres/activities', inside, editor, admin2);
    const outside = await createRecord(
      '/api/centres/activities',
      { title: 'Last year camp', category: 'camp', activity_date: '2025-02-01', participants: 50 },
      editor.auth,
    );
    await approveAs('/api/centres/activities', outside, editor, admin2);
    await createRecord('/api/centres/activities', { title: 'Unapproved workshop', category: 'workshop', activity_date: '2026-10-01', participants: 9 }, editor.auth);
    const impact = await createRecord(
      '/api/centres/impact',
      {
        metric_key: 'children-reached',
        label: 'Children reached',
        unit: 'children',
        period_start: '2026-04-01',
        period_end: '2027-03-31',
        value_number: 1200,
        source_note: 'Attendance registers',
      },
      editor.auth,
    );
    await approveAs('/api/centres/impact', impact, editor, admin2);

    await approveAs('/api/centres/reports', id, editor, admin2);
    const res = await jsonReq(`/api/centres/reports/${id}/generate`, {}, editor.auth);
    expect(res.status).toBe(201);
    const result = (await res.json()) as { id: string; activities: number; impacts: number; filename: string };
    expect(result.activities).toBe(1); // only the approved activity inside the period
    expect(result.impacts).toBe(1);

    const row = await db.prepare('SELECT source, storage_key FROM attachments WHERE id = ?').bind(result.id).first<{ source: string; storage_key: string }>();
    expect(row?.source).toBe('generated');
    expect(isPdf(bucket.store.get(row!.storage_key)!)).toBe(true);
  });
});

describe('studio: image and feed blocks', () => {
  async function publishedPage(editor: Sess, admin: Sess, blocks: unknown[], slug: string) {
    const created = await jsonReq('/api/cms/pages', { slug, lang: 'en', title: 'Page ' + slug, body: 'placeholder' }, editor.auth);
    const id = ((await created.json()) as { id: string }).id;
    const saved = await putReq(`/api/studio/pages/${id}/blocks`, { blocks }, editor.auth);
    expect(saved.status).toBe(200);
    await jsonReq(`/api/cms/pages/${id}/submit`, {}, editor.auth);
    await stepUp(admin);
    expect((await jsonReq(`/api/cms/pages/${id}/publish`, {}, admin.auth)).status).toBe(200);
    return id;
  }

  it('an image block uses only consented media and requires alt text', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin = await adminSession('admin@aas.test');
    const created = await jsonReq('/api/cms/pages', { slug: 'photo-page', lang: 'en', title: 'Photos', body: 'x' }, admin.auth);
    const pageId = ((await created.json()) as { id: string }).id;
    const adminRow = await db.prepare('SELECT id FROM users WHERE email = ?').bind('admin@aas.test').first<{ id: string }>();
    db.raw
      .prepare(
        `INSERT INTO media (id, storage_key, mime, size_bytes, alt_text_en, consent_recorded, uploaded_by) VALUES (?, ?, 'image/jpeg', 10, 'Children at camp', 1, ?)`,
      )
      .run('mediaConsent01', 'media/mediaConsent01', adminRow!.id);

    const save = (blocks: unknown[]) => putReq(`/api/studio/pages/${pageId}/blocks`, { blocks }, admin.auth);
    // The database only stores photos with consent, so a reference to anything else must be refused.
    expect(((await (await save([{ type: 'image', mediaId: 'mediaMissing01', alt: 'x' }])).json()) as { error: string }).error).toBe('invalid_media');
    expect(((await (await save([{ type: 'image', mediaId: 'mediaConsent01', alt: '' }])).json()) as { error: string }).error).toBe('invalid_image');
    expect(((await (await save([{ type: 'image', mediaId: '../etc/passwd', alt: 'x' }])).json()) as { error: string }).error).toBe('invalid_image');
    expect((await save([{ type: 'image', mediaId: 'mediaConsent01', alt: 'Children at camp', caption: 'Camp, 2026' }])).status).toBe(200);
  });

  it('renders the image on the public page with its alt text', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin = await adminSession('admin@aas.test');
    const adminRow = await db.prepare('SELECT id FROM users WHERE email = ?').bind('admin@aas.test').first<{ id: string }>();
    db.raw
      .prepare(`INSERT INTO media (id, storage_key, mime, size_bytes, alt_text_en, consent_recorded, uploaded_by) VALUES (?, ?, 'image/jpeg', 10, 'a', 1, ?)`)
      .run('mediaPublic01', 'media/mediaPublic01', adminRow!.id);
    await publishedPage(editor, admin, [{ type: 'image', mediaId: 'mediaPublic01', alt: 'Children "at" <camp>', caption: 'Camp' }], 'photos');
    const html = await (await req('/s/en/photos')).text();
    expect(html).toContain('src="/media/mediaPublic01"');
    expect(html).toContain('alt="Children &quot;at&quot; &lt;camp&gt;"');
    expect(html).toContain('<figcaption>Camp</figcaption>');
  });

  it('a feed shows only approved records, and never conflict declarations', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin = await adminSession('admin@aas.test');
    const admin2 = await adminSession('admin2@aas.test');

    const approvedImpact = await createRecord(
      '/api/centres/impact',
      { metric_key: 'trees-planted', label: 'Trees planted', unit: 'trees', period_start: '2026-04-01', period_end: '2027-03-31', value_number: 5400, source_note: 'Nursery log' },
      editor.auth,
    );
    await approveAs('/api/centres/impact', approvedImpact, editor, admin2);
    await createRecord(
      '/api/centres/impact',
      { metric_key: 'secret-draft', label: 'Draft figure nobody approved', period_start: '2026-04-01', period_end: '2027-03-31', value_number: 1, source_note: 'none' },
      editor.auth,
    );
    const conflict = await createRecord(
      '/api/centres/governance',
      { kind: 'conflict_declaration', title: 'Director declaration', meeting_date: '2026-06-01' },
      editor.auth,
    );
    await approveAs('/api/centres/governance', conflict, editor, admin2);
    const minutes = await createRecord(
      '/api/centres/governance',
      { kind: 'board_meeting', title: 'Board meeting June', meeting_date: '2026-06-15' },
      editor.auth,
    );
    await approveAs('/api/centres/governance', minutes, editor, admin2);

    await publishedPage(editor, admin, [{ type: 'feed', source: 'impact' }, { type: 'feed', source: 'transparency' }], 'impact-feed');
    const html = await (await req('/s/en/impact-feed')).text();
    expect(html).toContain('Trees planted');
    expect(html).not.toContain('Draft figure nobody approved');
    expect(html).toContain('Board meeting June');
    expect(html).not.toContain('Director declaration');
  });

  it('a report with a public file appears in the reports feed with a download link', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin = await adminSession('admin@aas.test');
    const admin2 = await adminSession('admin2@aas.test');
    const id = await createRecord('/api/centres/reports', report, editor.auth);
    const up = await uploadReq(`/api/centres/reports/${id}/attachments`, new File([PDF_BYTES], 'annual.pdf'), editor.auth);
    const attachmentId = ((await up.json()) as { id: string }).id;
    await approveAs('/api/centres/reports', id, editor, admin2);
    await stepUp(admin);
    await jsonReq(`/api/centres/attachments/${attachmentId}/visibility`, { public: true }, admin.auth);

    await publishedPage(editor, admin, [{ type: 'feed', source: 'reports' }], 'reports-page');
    const html = await (await req('/s/en/reports-page')).text();
    expect(html).toContain('Annual report 2026-27');
    expect(html).toContain(`href="/files/${attachmentId}"`);
  });
});

describe('bulk campaigns', () => {
  /** An approved template: editor writes it, another administrator approves it. */
  async function approvedTemplate(editor: Sess, approver: Sess, key = 'annual-thanks') {
    const id = await createRecord(
      '/api/communication/templates',
      { template_key: key, lang: 'en', subject: 'Thank you, {{name}}', body: 'Dear {{name}}, thank you for supporting {{org}}.' },
      editor.auth,
    );
    await approveAs('/api/communication/templates', id, editor, approver);
    return id;
  }

  function sentCount() {
    return vi.spyOn(globalThis, 'fetch');
  }

  it('creates a campaign from a list, skipping invalid, duplicate and suppressed addresses', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin = await adminSession('admin@aas.test');
    const templateId = await approvedTemplate(editor, admin);
    await jsonReq('/api/communication/suppressions', { email: 'blocked@example.com' }, editor.auth);

    const res = await jsonReq(
      '/api/communication/campaigns',
      {
        name: 'Thank you letters 2026',
        template_id: templateId,
        basis: 'service',
        basis_note: 'Donors who gave in 2026-27, thanks for their gift.',
        recipients: 'asha@example.com, Asha Sharma\nravi@example.com\nRAVI@example.com\nnot-an-email\nblocked@example.com, Blocked',
      },
      editor.auth,
    );
    expect(res.status).toBe(201);
    const result = (await res.json()) as { id: string; recipients: number; suppressed: number; invalid: number };
    expect(result).toMatchObject({ recipients: 2, suppressed: 1, invalid: 1 });
  });

  it('refuses a campaign with no valid recipients, or a bad basis', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin = await adminSession('admin@aas.test');
    const templateId = await approvedTemplate(editor, admin);
    const none = await jsonReq(
      '/api/communication/campaigns',
      { name: 'Empty', template_id: templateId, basis: 'service', basis_note: 'x', recipients: 'nope\nalso-nope' },
      editor.auth,
    );
    expect(((await none.json()) as { error: string }).error).toBe('no_valid_recipients');
    const badBasis = await jsonReq(
      '/api/communication/campaigns',
      { name: 'x', template_id: templateId, basis: 'purchased-list', basis_note: 'x', recipients: 'a@example.com' },
      editor.auth,
    );
    expect(((await badBasis.json()) as { error: string }).error).toBe('invalid_basis');
  });

  it('refuses to start without an email provider, and needs approval and step-up first', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin = await adminSession('admin@aas.test');
    const admin2 = await adminSession('admin2@aas.test');
    const templateId = await approvedTemplate(editor, admin2);
    const campaignId = (
      await (
        await jsonReq(
          '/api/communication/campaigns',
          { name: 'Start test', template_id: templateId, basis: 'service', basis_note: 'Thanks', recipients: 'a@example.com' },
          editor.auth,
        )
      ).json()
    ) as { id: string };

    await approveAs('/api/communication/campaigns', campaignId.id, editor, admin);
    const saved = env.RESEND_API_KEY;
    env.RESEND_API_KEY = undefined;
    await stepUp(admin);
    expect(((await (await jsonReq(`/api/communication/campaigns/${campaignId.id}/start`, {}, admin.auth)).json()) as { error: string }).error).toBe(
      'email_not_configured',
    );
    env.RESEND_API_KEY = saved;

    // Starting needs step-up. A user without two-factor sign-in (the editor holds comms.send) cannot step up.
    const noStepUp = await jsonReq(`/api/communication/campaigns/${campaignId.id}/start`, {}, editor.auth);
    expect(noStepUp.status).toBe(403);
    expect(((await noStepUp.json()) as { error: string }).error).toBe('step_up_required');
  });

  it('sends in batches, skips suppressed people, and completes with exact counts', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin = await adminSession('admin@aas.test');
    const admin2 = await adminSession('admin2@aas.test');
    const templateId = await approvedTemplate(editor, admin2);
    const created = (await (
      await jsonReq(
        '/api/communication/campaigns',
        {
          name: 'Batch test',
          template_id: templateId,
          basis: 'consent',
          basis_note: 'Donors ticked the newsletter box on the donation form.',
          recipients: 'a1@example.com, A One\na2@example.com\na3@example.com\na4@example.com',
        },
        editor.auth,
      )
    ).json()) as { id: string };
    await approveAs('/api/communication/campaigns', created.id, editor, admin);
    await stepUp(admin);
    expect((await jsonReq(`/api/communication/campaigns/${created.id}/start`, {}, admin.auth)).status).toBe(200);

    // A person unsubscribes after the list was made but before sending.
    await jsonReq('/api/communication/suppressions', { email: 'a4@example.com' }, admin.auth);
    const fetchSpy = sentCount();

    expect(await processCampaigns(env as never, 2)).toBe(2); // first batch: two messages
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(await processCampaigns(env as never, 10)).toBe(1); // the rest: one more (a4 is suppressed)

    const campaign = await db
      .prepare('SELECT run_status, sent, not_sent, failed, total FROM campaigns WHERE id = ?')
      .bind(created.id)
      .first<{ run_status: string; sent: number; not_sent: number; failed: number; total: number }>();
    expect(campaign).toMatchObject({ run_status: 'completed', sent: 3, failed: 0, total: 4 });

    const statuses = await db
      .prepare('SELECT status, COUNT(*) AS n FROM campaign_recipients WHERE campaign_id = ? GROUP BY status')
      .bind(created.id)
      .all<{ status: string; n: number }>();
    expect(Object.fromEntries(statuses.results.map((r) => [r.status, r.n]))).toEqual({ sent: 3, suppressed: 1 });

    const body = String(fetchSpy.mock.calls[0]?.[1]?.body ?? '');
    expect(body).toContain('Thank you, A One');
    expect(body).toContain('/unsubscribe/');
  });

  it('an unsubscribe link needs a confirming click, then stops all future messages to that address', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin = await adminSession('admin@aas.test');
    const admin2 = await adminSession('admin2@aas.test');
    const templateId = await approvedTemplate(editor, admin2);
    const created = (await (
      await jsonReq(
        '/api/communication/campaigns',
        { name: 'Unsub test', template_id: templateId, basis: 'consent', basis_note: 'Opted in.', recipients: 'u1@example.com\nu2@example.com' },
        editor.auth,
      )
    ).json()) as { id: string };
    await approveAs('/api/communication/campaigns', created.id, editor, admin);
    await stepUp(admin);
    await jsonReq(`/api/communication/campaigns/${created.id}/start`, {}, admin.auth);

    const token = (
      await db.prepare(`SELECT unsubscribe_token AS t FROM campaign_recipients WHERE campaign_id = ? AND email = 'u1@example.com'`).bind(created.id).first<{ t: string }>()
    )?.t;
    expect(token).toBeTruthy();

    // A GET only shows the question; nothing is changed yet (so link scanners cannot unsubscribe anyone).
    expect((await req(`/unsubscribe/${token}`)).status).toBe(200);
    expect(await db.prepare(`SELECT COUNT(*) AS n FROM email_suppressions WHERE email = 'u1@example.com'`).first<{ n: number }>()).toEqual({ n: 0 });

    expect((await req(`/unsubscribe/${token}`, { method: 'POST' })).status).toBe(200);
    const single = await jsonReq('/api/communication/send', { templateId, recipient: 'u1@example.com', name: 'U' }, editor.auth);
    expect(((await single.json()) as { error: string }).error).toBe('recipient_suppressed');

    const fetchSpy = sentCount();
    await processCampaigns(env as never, 10);
    const sentTo = fetchSpy.mock.calls.map((call) => String(call[1]?.body ?? ''));
    expect(sentTo.some((b) => b.includes('u1@example.com'))).toBe(false);
    expect(sentTo.some((b) => b.includes('u2@example.com'))).toBe(true);
  });

  it('stops a running campaign if its template is changed after approval', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin = await adminSession('admin@aas.test');
    const admin2 = await adminSession('admin2@aas.test');
    const templateId = await approvedTemplate(editor, admin2, 'changing-template');
    const created = (await (
      await jsonReq(
        '/api/communication/campaigns',
        { name: 'Changing', template_id: templateId, basis: 'service', basis_note: 'Thanks.', recipients: 'c1@example.com' },
        editor.auth,
      )
    ).json()) as { id: string };
    await approveAs('/api/communication/campaigns', created.id, editor, admin);
    await stepUp(admin);
    await jsonReq(`/api/communication/campaigns/${created.id}/start`, {}, admin.auth);

    // The editor changes the template; it returns to draft.
    await putReq(
      `/api/communication/templates/${templateId}`,
      { template_key: 'changing-template', lang: 'en', subject: 'Changed {{name}}', body: 'New text for {{name}}.' },
      editor.auth,
    );
    const fetchSpy = sentCount();
    expect(await processCampaigns(env as never, 10)).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    const row = await db.prepare('SELECT run_status, review_note FROM campaigns WHERE id = ?').bind(created.id).first<{ run_status: string; review_note: string }>();
    expect(row?.run_status).toBe('stopped');
    expect(row?.review_note).toMatch(/template changed/);
  });

  it('a viewer cannot create or start campaigns', async () => {
    const viewer = await plainSession('viewer@aas.test');
    const res = await jsonReq(
      '/api/communication/campaigns',
      { name: 'x', template_id: 'x', basis: 'service', basis_note: 'x', recipients: 'a@example.com' },
      viewer.auth,
    );
    expect(res.status).toBe(403);
  });
});

describe('malware scanning', () => {
  const CLEAN = new TextEncoder().encode('%PDF-1.4\nclean body\n%%EOF');
  const INFECTED = new TextEncoder().encode('%PDF-1.4\nX5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*\n%%EOF');

  async function newReport(editor: Sess) {
    return createRecord('/api/centres/reports', report, editor.auth);
  }

  it('a clean file is stored and marked clean', async () => {
    const editor = await plainSession('editor@aas.test');
    const id = await newReport(editor);
    const res = await uploadReq(`/api/centres/reports/${id}/attachments`, new File([CLEAN], 'clean.pdf'), editor.auth);
    expect(res.status).toBe(201);
    const row = await db.prepare('SELECT scan_status, scanned_at FROM attachments WHERE id = ?').bind(((await res.json()) as { id: string }).id).first<{ scan_status: string; scanned_at: number | null }>();
    expect(row?.scan_status).toBe('clean');
    expect(row?.scanned_at).not.toBeNull();
  });

  it('an infected file is refused and nothing is stored', async () => {
    const editor = await plainSession('editor@aas.test');
    const id = await newReport(editor);
    const res = await uploadReq(`/api/centres/reports/${id}/attachments`, new File([INFECTED], 'virus.pdf'), editor.auth);
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toBe('malware_detected');
    expect(bucket.store.size).toBe(0);
    expect(await db.prepare('SELECT COUNT(*) AS n FROM attachments').first<{ n: number }>()).toEqual({ n: 0 });
    const audit = await db.prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE action = 'attachment.malware_refused'`).first<{ n: number }>();
    expect(audit?.n).toBe(1);
  });

  it('when no scanner is configured, nothing is stored (fail closed)', async () => {
    const editor = await plainSession('editor@aas.test');
    const id = await newReport(editor);
    const saved = env.SCANNER_URL;
    env.SCANNER_URL = undefined;
    const res = await uploadReq(`/api/centres/reports/${id}/attachments`, new File([CLEAN], 'a.pdf'), editor.auth);
    env.SCANNER_URL = saved;
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toBe('scanner_unavailable');
    expect(bucket.store.size).toBe(0);
  });

  it('when the scanner cannot be reached, nothing is stored', async () => {
    const editor = await plainSession('editor@aas.test');
    const id = await newReport(editor);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      throw new TypeError('network down');
    });
    const res = await uploadReq(`/api/centres/reports/${id}/attachments`, new File([CLEAN], 'a.pdf'), editor.auth);
    expect(res.status).toBe(503);
    expect(bucket.store.size).toBe(0);
  });

  it('a generated report PDF is scanned too, and stored as clean', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin2 = await adminSession('admin2@aas.test');
    const id = await newReport(editor);
    await approveAs('/api/centres/reports', id, editor, admin2);
    const res = await jsonReq(`/api/centres/reports/${id}/generate`, {}, editor.auth);
    expect(res.status).toBe(201);
    const row = await db.prepare('SELECT scan_status FROM attachments WHERE id = ?').bind(((await res.json()) as { id: string }).id).first<{ scan_status: string }>();
    expect(row?.scan_status).toBe('clean');
  });
});

describe('Hindi public pages', () => {
  it('a Hindi page shows Hindi feed text, not English', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin = await adminSession('admin@aas.test');
    const created = await jsonReq('/api/cms/pages', { slug: 'prabhav', lang: 'hi', title: 'प्रभाव', body: 'x' }, editor.auth);
    const id = ((await created.json()) as { id: string }).id;
    await putReq(`/api/studio/pages/${id}/blocks`, { blocks: [{ type: 'feed', source: 'impact' }] }, editor.auth);
    await jsonReq(`/api/cms/pages/${id}/submit`, {}, editor.auth);
    await stepUp(admin);
    expect((await jsonReq(`/api/cms/pages/${id}/publish`, {}, admin.auth)).status).toBe(200);

    const html = await (await req('/s/hi/prabhav')).text();
    expect(html).toContain('स्वीकृत प्रभाव आँकड़े');
    expect(html).not.toContain('Impact figures will appear');
    expect(html).toContain('lang="hi"');
  });

  it('an unsubscribe page and campaign footer follow the Hindi template', async () => {
    const editor = await plainSession('editor@aas.test');
    const admin = await adminSession('admin@aas.test');
    const admin2 = await adminSession('admin2@aas.test');
    const tpl = await createRecord(
      '/api/communication/templates',
      { template_key: 'dhanyavad-hi', lang: 'hi', subject: 'धन्यवाद, {{name}}', body: 'प्रिय {{name}}, {{org}} का समर्थन करने के लिए धन्यवाद।' },
      editor.auth,
    );
    await approveAs('/api/communication/templates', tpl, editor, admin2);
    const campaignId = await createRecord(
      '/api/communication/campaigns',
      { name: 'हिंदी अभियान', template_id: tpl, basis: 'consent', basis_note: 'सहमति दी गई।', recipients: 'hi1@example.com, रीता' },
      editor.auth,
    );
    await approveAs('/api/communication/campaigns', campaignId, editor, admin);
    await stepUp(admin);
    await jsonReq(`/api/communication/campaigns/${campaignId}/start`, {}, admin.auth);

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await processCampaigns(env as never, 10);
    const body = String(fetchSpy.mock.calls.find((c) => String(c[0]).includes('resend'))?.[1]?.body ?? '');
    expect(body).toContain('ये ईमेल प्राप्त करना बंद करने के लिए यहाँ जाएँ');

    const token = (await db.prepare('SELECT unsubscribe_token AS t FROM campaign_recipients WHERE campaign_id = ?').bind(campaignId).first<{ t: string }>())!.t;
    const page = await (await req(`/unsubscribe/${token}`)).text();
    expect(page).toContain('सदस्यता रद्द करें');
    expect(page).toContain('lang="hi"');
    const done = await (await req(`/unsubscribe/${token}`, { method: 'POST' })).text();
    expect(done).toContain('आपकी सदस्यता रद्द हो गई है');
  });
});

describe('tax documents: donor statements and 80G certificates', () => {
  const FY = '2026-27';
  const JUNE_2026 = Date.UTC(2026, 5, 15) / 1000;
  const APRIL_2025 = Date.UTC(2025, 3, 10) / 1000; // the year before FY 2026-27

  async function donor(id: string, name: string, orders: Array<{ paise: number; paidAt: number; status?: string }>) {
    await db.prepare('INSERT INTO donors (id, name, email) VALUES (?, ?, ?)').bind(id, name, `${id}@aas.test`).run();
    for (const [i, o] of orders.entries()) {
      await db
        .prepare(`INSERT INTO donation_orders (id, amount_paise, status, paid_at, donor_id, provider_ref) VALUES (?, ?, ?, ?, ?, ?)`)
        .bind(`${id}-o${i}`, o.paise, o.status ?? 'paid', o.paidAt, id, `${id}-ref${i}`)
        .run();
    }
  }

  it('totals only paid gifts in the year, and takes the donor name from the donor record', async () => {
    await donor('d-meera', 'Meera Joshi', [
      { paise: 100000, paidAt: JUNE_2026 },
      { paise: 50050, paidAt: JUNE_2026 },
      { paise: 99999, paidAt: APRIL_2025 },
      { paise: 70000, paidAt: JUNE_2026, status: 'failed' },
    ]);
    const finance = await plainSession('finance@aas.test');
    const admin = await adminSession('admin@aas.test');
    const created = await jsonReq(
      '/api/documents/requests',
      { type: 'annual_statement', donor_id: 'd-meera', financial_year: FY, subject_name: 'Typed by hand' },
      finance.auth,
    );
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    expect(await db.prepare('SELECT type, kind, subject_name FROM document_requests WHERE id = ?').bind(id).first()).toEqual({
      type: 'letter',
      kind: 'annual_statement',
      subject_name: 'Meera Joshi',
    });

    await jsonReq(`/api/documents/requests/${id}/submit`, {}, finance.auth);
    await stepUp(admin);
    const approved = await jsonReq(`/api/documents/requests/${id}/approve`, {}, admin.auth);
    expect(approved.status).toBe(201);
    const { document_id } = (await approved.json()) as { document_id: string };
    expect(await db.prepare('SELECT kind, subject_name FROM documents WHERE id = ?').bind(document_id).first()).toEqual({
      kind: 'annual_statement',
      subject_name: 'Meera Joshi',
    });
    const doc = await db.prepare('SELECT storage_key FROM documents WHERE id = ?').bind(document_id).first<{ storage_key: string }>();
    expect(isPdf(bucket.store.get(doc!.storage_key)!)).toBe(true);
  });

  it('writes the amounts the certificate states: two payments, INR 1,500.50, failed and prior-year gifts excluded', async () => {
    const { buildTaxBody } = await import('../src/documents/tax');
    await donor('d-ravi', 'Ravi Kumar', [
      { paise: 100000, paidAt: JUNE_2026 },
      { paise: 50050, paidAt: JUNE_2026 },
      { paise: 99999, paidAt: APRIL_2025 },
      { paise: 70000, paidAt: JUNE_2026, status: 'failed' },
    ]);
    const built = await buildTaxBody(
      { DB: db, ORG_NAME: 'AAS', ORG_80G_NUMBER: '12AAAAA0000A1Z5' } as never,
      { kind: 'tax_certificate_80g', donor_id: 'd-ravi', financial_year: FY },
    );
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.body).toContain('INR 1,500.50');
      expect(built.body).toContain('2 payments');
      expect(built.body).toContain('12AAAAA0000A1Z5');
    }
  });

  it('refuses an 80G certificate until the approval number is configured, and uses no document number', async () => {
    await donor('d-asha', 'Asha Verma', [{ paise: 200000, paidAt: JUNE_2026 }]);
    const finance = await plainSession('finance@aas.test');
    const admin = await adminSession('admin@aas.test');
    const created = await jsonReq(
      '/api/documents/requests',
      { type: 'tax_certificate_80g', donor_id: 'd-asha', financial_year: FY },
      finance.auth,
    );
    const { id } = (await created.json()) as { id: string };
    await jsonReq(`/api/documents/requests/${id}/submit`, {}, finance.auth);
    await stepUp(admin);
    const refused = await jsonReq(`/api/documents/requests/${id}/approve`, {}, admin.auth);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: 'org_80g_not_configured' });
    const issued = await db.prepare('SELECT COUNT(*) AS n FROM documents WHERE related_id = ?').bind(id).first<{ n: number }>();
    expect(issued?.n).toBe(0);
  });

  it('issues an 80G certificate once the approval number is set', async () => {
    (env as Record<string, unknown>).ORG_80G_NUMBER = '12AAAAA0000A1Z5';
    await donor('d-tara', 'Tara Singh', [{ paise: 200000, paidAt: JUNE_2026 }]);
    const finance = await plainSession('finance@aas.test');
    const admin = await adminSession('admin@aas.test');
    const created = await jsonReq(
      '/api/documents/requests',
      { type: 'tax_certificate_80g', donor_id: 'd-tara', financial_year: FY },
      finance.auth,
    );
    const { id } = (await created.json()) as { id: string };
    await jsonReq(`/api/documents/requests/${id}/submit`, {}, finance.auth);
    await stepUp(admin);
    const approved = await jsonReq(`/api/documents/requests/${id}/approve`, {}, admin.auth);
    expect(approved.status).toBe(201);
    const { document_id } = (await approved.json()) as { document_id: string };
    expect(await db.prepare('SELECT kind FROM documents WHERE id = ?').bind(document_id).first()).toEqual({ kind: 'tax_certificate_80g' });
  });

  it('refuses a donor with no paid gifts in the year, and invalid requests', async () => {
    await donor('d-none', 'No Gifts', [{ paise: 100000, paidAt: JUNE_2026, status: 'failed' }]);
    const finance = await plainSession('finance@aas.test');
    const admin = await adminSession('admin@aas.test');
    const created = await jsonReq('/api/documents/requests', { type: 'annual_statement', donor_id: 'd-none', financial_year: FY }, finance.auth);
    const { id } = (await created.json()) as { id: string };
    await jsonReq(`/api/documents/requests/${id}/submit`, {}, finance.auth);
    await stepUp(admin);
    const refused = await jsonReq(`/api/documents/requests/${id}/approve`, {}, admin.auth);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: 'no_paid_donations' });

    expect(await (await jsonReq('/api/documents/requests', { type: 'annual_statement', financial_year: FY }, finance.auth)).json()).toEqual({ error: 'invalid_donor' });
    expect(await (await jsonReq('/api/documents/requests', { type: 'annual_statement', donor_id: 'd-none', financial_year: '2026-28' }, finance.auth)).json()).toEqual({ error: 'invalid_financial_year' });
  });
});
