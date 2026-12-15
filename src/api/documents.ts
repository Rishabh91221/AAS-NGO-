import { Hono } from 'hono';
import { buildTaxBody, isTaxKind, parseFinancialYear, TAX_TITLES } from '../documents/tax';
import { requireStepUp } from '../security/stepup';
import type { AppEnv } from '../types';
import { clampText } from '../lib/validate';
import { logAudit } from '../audit';
import { requireCsrf } from '../security/csrf';
import { requirePermission, requireSession } from '../security/session';
import { randomToken } from '../lib/crypto';
import { checkApproval, returnRecord, submitRecord, REVIEW_ERROR_STATUS } from '../workflow/review';
import { financialYear, insertNumberedDocument, voidDocument } from '../documents/numbering';
import { buildLetterPdf } from '../documents/letter';

export const documentRoutes = new Hono<AppEnv>();
documentRoutes.use('*', requireSession);

/** Staff: download an issued PDF. Streamed by the Worker; the bucket is never public. */
documentRoutes.get('/:id/pdf', requirePermission('donations.read'), async (c) => {
  const doc = await c.env.DB
    .prepare('SELECT number, storage_key FROM documents WHERE id = ?')
    .bind(c.req.param('id'))
    .first<{ number: string; storage_key: string | null }>();
  if (!doc || !doc.storage_key) return c.json({ error: 'not_found' }, 404);
  const object = await c.env.DOCUMENTS.get(doc.storage_key);
  if (!object) return c.json({ error: 'not_found' }, 404);
  return new Response(object.body, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${doc.number.replace(/[^A-Za-z0-9-]/g, '_')}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  });
});

/** Staff: list issued documents. */
documentRoutes.get('/', requirePermission('donations.read'), async (c) => {
  const rows = await c.env.DB
    .prepare('SELECT id, type, number, subject_name, amount_paise, status, issued_at FROM documents ORDER BY issued_at DESC LIMIT 200')
    .all();
  return c.json({ documents: rows.results });
});

/** Revoke a document with a reason. The record stays; verification then reports it as revoked. */
documentRoutes.post('/:id/revoke', requireCsrf, requirePermission('accounting.write'), requireStepUp, async (c) => {
  const body = (await c.req.json<{ reason?: unknown }>().catch(() => ({ reason: '' }))) as { reason?: unknown };
  const reason = clampText(typeof body.reason === 'string' ? body.reason : '', 300);
  if (reason.length < 5) return c.json({ error: 'reason_required' }, 400);
  const result = await c.env.DB
    .prepare(`UPDATE documents SET status = 'revoked', revoked_at = unixepoch(), revoked_reason = ? WHERE id = ? AND status = 'valid'`)
    .bind(reason, c.req.param('id'))
    .run();
  if (!result.meta.changes) return c.json({ error: 'not_found_or_already_revoked' }, 409);
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'document.revoke', entity: 'document', entityId: c.req.param('id') });
  return c.json({ ok: true });
});

// ---------- Document approvals ----------
// Letters, certificates and appreciation documents are requested first, reviewed, and only
// then numbered and issued. The number is taken at approval, so unapproved requests never
// consume a number. Receipts are issued directly by the payment flow and are not affected.

const REQUEST_TYPES = ['appreciation', 'membership', 'volunteer_certificate', 'letter'] as const;

/** Every document shares one number sequence per financial year. The series key predates letters
 *  (receipts already use it), so it is kept as is: changing it would restart numbering and collide. */
const SEQUENCE_SERIES = (fy: string) => `receipt:${fy}`;

documentRoutes.get('/requests', requirePermission('documents.submit'), async (c) => {
  const rows = await c.env.DB
    .prepare(
      `SELECT id, type, subject_name, language, review_status, review_note, document_id, created_at
         FROM document_requests ORDER BY created_at DESC LIMIT 200`,
    )
    .all();
  return c.json({ items: rows.results });
});

documentRoutes.post('/requests', requireCsrf, requirePermission('documents.submit'), async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: 'invalid_json' }, 400);
  const type = typeof body.type === 'string' ? body.type : '';
  const language = typeof body.language === 'string' ? body.language : 'en';
  const subject = typeof body.subject_name === 'string' ? body.subject_name.trim() : '';
  const text = typeof body.body === 'string' ? body.body.trim() : '';
  if (!['en', 'hi'].includes(language)) return c.json({ error: 'invalid_language' }, 400);
  if (text.length > 5000) return c.json({ error: 'invalid_body' }, 400);

  const user = c.get('user');
  const id = randomToken(12);

  if (isTaxKind(type)) {
    // The donor is chosen from the donor records and the name is read from them, not typed.
    const donorId = typeof body.donor_id === 'string' ? body.donor_id : '';
    const financialYear = typeof body.financial_year === 'string' ? body.financial_year : '';
    if (!donorId) return c.json({ error: 'invalid_donor' }, 400);
    if (!parseFinancialYear(financialYear)) return c.json({ error: 'invalid_financial_year' }, 400);
    const donor = await c.env.DB.prepare('SELECT name FROM donors WHERE id = ?').bind(donorId).first<{ name: string }>();
    if (!donor) return c.json({ error: 'invalid_donor' }, 400);
    await c.env.DB
      .prepare(
        `INSERT INTO document_requests (id, type, kind, donor_id, financial_year, subject_name, language, body, created_by)
         VALUES (?, 'letter', ?, ?, ?, ?, ?, NULL, ?)`,
      )
      .bind(id, type, donorId, financialYear, donor.name.slice(0, 160), language, user.id)
      .run();
    await logAudit(c.env.DB, { actorId: user.id, action: 'document_request.create', entity: 'document_request', entityId: id });
    return c.json({ id }, 201);
  }

  if (!(REQUEST_TYPES as readonly string[]).includes(type)) return c.json({ error: 'invalid_type' }, 400);
  if (!subject || subject.length > 160) return c.json({ error: 'invalid_subject_name' }, 400);
  await c.env.DB
    .prepare(
      `INSERT INTO document_requests (id, type, subject_name, language, body, created_by) VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, type, subject, language, text || null, user.id)
    .run();
  await logAudit(c.env.DB, { actorId: user.id, action: 'document_request.create', entity: 'document_request', entityId: id });
  return c.json({ id }, 201);
});

documentRoutes.post('/requests/:id/submit', requireCsrf, requirePermission('documents.submit'), async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const result = await submitRecord(c.env.DB, 'document_requests', id, user.id);
  if (!result.ok) return c.json({ error: result.error }, REVIEW_ERROR_STATUS[result.error]);
  await logAudit(c.env.DB, { actorId: user.id, action: 'document_request.submit', entity: 'document_request', entityId: id });
  return c.json({ ok: true });
});

documentRoutes.post('/requests/:id/return', requireCsrf, requirePermission('documents.approve'), async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const body = (await c.req.json().catch(() => ({}))) as { reason?: unknown; note?: unknown };
  const note = typeof body.note === 'string' ? body.note : typeof body.reason === 'string' ? body.reason : '';
  const result = await returnRecord(c.env.DB, 'document_requests', id, user.id, note);
  if (!result.ok) return c.json({ error: result.error }, REVIEW_ERROR_STATUS[result.error]);
  await logAudit(c.env.DB, { actorId: user.id, action: 'document_request.return', entity: 'document_request', entityId: id });
  return c.json({ ok: true });
});

/** Approval issues the document: it takes the next number and links to the request. Needs step-up. */
documentRoutes.post('/requests/:id/approve', requireCsrf, requirePermission('documents.approve'), requireStepUp, async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const check = await checkApproval(c.env.DB, 'document_requests', id, user.id);
  if (!check.ok) return c.json({ error: check.error }, REVIEW_ERROR_STATUS[check.error]);

  const request = await c.env.DB
    .prepare('SELECT type, kind, donor_id, financial_year, subject_name, language FROM document_requests WHERE id = ?')
    .bind(id)
    .first<{ type: string; kind: string | null; donor_id: string | null; financial_year: string | null; subject_name: string; language: string }>();
  if (!request) return c.json({ error: 'not_found' }, 404);

  // Tax documents are totalled from the donor's paid gifts before any number is taken, so a refused
  // request (for example, no approval number configured) uses no number.
  let taxBodyText: string | null = null;
  let title: string | undefined;
  if (isTaxKind(request.kind)) {
    const built = await buildTaxBody(c.env, { kind: request.kind, donor_id: request.donor_id, financial_year: request.financial_year });
    if (!built.ok) return c.json({ error: built.error }, built.status);
    taxBodyText = built.body;
    title = TAX_TITLES[request.kind];
  }

  const issuedAt = new Date();
  const fy = financialYear(issuedAt);
  const documentId = randomToken(12);
  const verificationCode = randomToken(16);
  // The number and the record are written together, so a failed insert uses no number.
  const number = await insertNumberedDocument(c.env.DB, SEQUENCE_SERIES(fy), fy, {
    id: documentId,
    type: request.type,
    subjectName: request.subject_name,
    amountPaise: null,
    language: request.language,
    verificationCode,
    relatedType: 'document_request',
    relatedId: id,
    issuedAt: Math.floor(issuedAt.getTime() / 1000),
    kind: isTaxKind(request.kind) ? request.kind : null,
  });

  // The PDF is generated from the approved text, then kept privately. Staff download it from the documents list.
  let storageKey: string | null = null;
  try {
    const bodyText = await c.env.DB
      .prepare('SELECT body FROM document_requests WHERE id = ?')
      .bind(id)
      .first<{ body: string | null }>();
    if (c.env.DOCUMENTS) {
      const pdf = await buildLetterPdf(c.env, {
        type: request.type,
        title,
        number,
        verificationCode,
        subjectName: request.subject_name,
        body: taxBodyText ?? bodyText?.body ?? '',
        issuedAt,
        orgName: c.env.ORG_NAME,
        regNumber: c.env.ORG_REG_NUMBER,
        baseUrl: c.env.PUBLIC_BASE_URL,
      });
      storageKey = `documents/${fy.replace('/', '-')}/${documentId}.pdf`;
      await c.env.DOCUMENTS.put(storageKey, pdf, { httpMetadata: { contentType: 'application/pdf' }, customMetadata: { number } });
    }
  } catch (err) {
    await voidDocument(c.env.DB, documentId, 'void: the letter PDF could not be generated or stored');
    throw err;
  }

  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE documents SET storage_key = ? WHERE id = ?').bind(storageKey, documentId),
    c.env.DB
      .prepare(
        `UPDATE document_requests SET review_status = 'approved', reviewed_by = ?, review_note = NULL, document_id = ?, updated_at = unixepoch()
          WHERE id = ? AND review_status = 'submitted' AND submitted_by IS NOT ?`,
      )
      .bind(user.id, documentId, id, user.id),
  ]);
  await logAudit(c.env.DB, {
    actorId: user.id,
    action: 'document_request.approve',
    entity: 'document_request',
    entityId: id,
    detail: { number },
  });
  return c.json({ ok: true, document_id: documentId, number, pdf: storageKey !== null }, 201);
});
