// Attachments: PDFs held privately and linked to a report or governance record.
// A file is public only when its owner is approved AND an approver has switched it on.
// Uploads are checked by their bytes, never by file name. Files are always served as downloads.
import { Hono, type Context } from 'hono';
import type { AppEnv, Env } from '../types';
import { randomToken } from '../lib/crypto';
import { logAudit } from '../audit';
import { requireCsrf } from '../security/csrf';
import { requirePermission, requireSession } from '../security/session';
import { requireStepUp } from '../security/stepup';
import { buildReportPdf, type ActivityRow, type ImpactRow } from '../documents/report';
import { scanFile } from '../security/scan';

/** Runs the malware scan. Returns an HTTP error response if the file must not be stored, otherwise null. */
async function screen(c: Context<AppEnv>, bytes: Uint8Array, name: string): Promise<Response | null> {
  const result = await scanFile(c.env, bytes, name);
  if (result.status === 'clean') return null;
  if (result.status === 'infected') {
    await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'attachment.malware_refused', entity: 'attachment', entityId: null, detail: { signature: result.signature } });
    return c.json({ error: 'malware_detected' }, 422);
  }
  // Scanner missing or failing: refuse rather than store an unscanned file.
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'attachment.scanner_unavailable', entity: 'attachment', entityId: null, detail: { reason: result.reason } });
  return c.json({ error: 'scanner_unavailable' }, 503);
}

export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export type OwnerTable = 'reports' | 'governance_items';
const OWNER_TABLES: readonly OwnerTable[] = ['reports', 'governance_items'];

function assertOwner(table: string): asserts table is OwnerTable {
  if (!(OWNER_TABLES as readonly string[]).includes(table)) throw new Error('unknown_owner_table');
}

/** A PDF starts with "%PDF-". */
export function isPdf(bytes: Uint8Array): boolean {
  return bytes.length > 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
}

/** Refuses PDFs that declare scripts or launch actions. A check on the bytes, not a full PDF parser. */
export function hasActiveContent(bytes: Uint8Array): boolean {
  return /\/(JavaScript|JS|Launch|EmbeddedFile)\b/.test(new TextDecoder('latin1').decode(bytes));
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeFilename(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 120);
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned || 'document'}.pdf`;
}

function pdfResponse(body: ReadableStream, filename: string, cacheControl: string): Response {
  return new Response(body, {
    headers: {
      'Content-Type': 'application/pdf',
      // Always a download, never shown inline, so a file cannot run in the site's own origin.
      'Content-Disposition': `attachment; filename="${safeFilename(filename)}"`,
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function ownerStatus(env: Env, table: OwnerTable, id: string): Promise<string | null> {
  const row = await env.DB.prepare(`SELECT review_status FROM ${table} WHERE id = ?`).bind(id).first<{ review_status: string }>();
  return row?.review_status ?? null;
}

export async function listOwnerAttachments(c: Context<AppEnv>, table: string) {
  assertOwner(table);
  const rows = await c.env.DB
    .prepare(
      `SELECT id, filename, size_bytes, source, is_public, scan_status, created_at FROM attachments
        WHERE owner_table = ? AND owner_id = ? ORDER BY created_at DESC`,
    )
    .bind(table, c.req.param('id'))
    .all();
  return c.json({ items: rows.results });
}

export async function uploadOwnerAttachment(c: Context<AppEnv>, table: string) {
  assertOwner(table);
  const ownerId = c.req.param('id') ?? '';
  const status = await ownerStatus(c.env, table, ownerId);
  if (!status) return c.json({ error: 'not_found' }, 404);
  if (!c.env.DOCUMENTS) return c.json({ error: 'storage_not_configured' }, 503);

  const form = await c.req.formData().catch(() => null);
  const raw: unknown = form?.get('file');
  if (!raw || typeof raw === 'string' || typeof (raw as Blob).arrayBuffer !== 'function') {
    return c.json({ error: 'missing_file' }, 400);
  }
  const file = raw as File;
  if (file.size === 0 || file.size > MAX_PDF_BYTES) return c.json({ error: 'invalid_size' }, 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isPdf(bytes)) return c.json({ error: 'unsupported_file_type' }, 415);
  if (hasActiveContent(bytes)) return c.json({ error: 'pdf_contains_active_content' }, 400);

  const user = c.get('user');
  const filename = safeFilename(typeof file.name === 'string' ? file.name : 'document.pdf');
  // Scanned before anything is stored. A refused file leaves no trace in storage.
  const refused = await screen(c, bytes, filename);
  if (refused) return refused;

  const id = randomToken(12);
  const storageKey = `attachments/${id}.pdf`;
  await c.env.DOCUMENTS.put(storageKey, bytes, { httpMetadata: { contentType: 'application/pdf' } });
  await c.env.DB
    .prepare(
      `INSERT INTO attachments (id, owner_table, owner_id, filename, size_bytes, storage_key, sha256, source, uploaded_by, scan_status, scanned_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'upload', ?, 'clean', unixepoch())`,
    )
    .bind(id, table, ownerId, filename, bytes.byteLength, storageKey, await sha256Hex(bytes), user.id)
    .run();
  await logAudit(c.env.DB, { actorId: user.id, action: 'attachment.upload', entity: 'attachment', entityId: id, detail: { owner: table, ownerId } });
  return c.json({ id, filename }, 201);
}

/** Staff download. Available to anyone who can read the owning centre. */
export const attachmentRoutes = new Hono<AppEnv>();
attachmentRoutes.use('*', requireSession, requireCsrf);

attachmentRoutes.get('/:id/download', requirePermission('centres.read'), async (c) => {
  const row = await c.env.DB
    .prepare('SELECT filename, storage_key, scan_status FROM attachments WHERE id = ?')
    .bind(c.req.param('id'))
    .first<{ filename: string; storage_key: string; scan_status: string }>();
  if (!row || !c.env.DOCUMENTS) return c.json({ error: 'not_found' }, 404);
  if (row.scan_status !== 'clean') return c.json({ error: 'not_scanned' }, 409);
  const object = await c.env.DOCUMENTS.get(row.storage_key);
  if (!object) return c.json({ error: 'not_found' }, 404);
  return pdfResponse(object.body, row.filename, 'private, no-store');
});

/** Approver switches a file public or private. Public needs an approved owner and a step-up code. */
attachmentRoutes.post('/:id/visibility', requirePermission('centres.approve'), requireStepUp, async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as { public?: unknown } | null;
  if (typeof body?.public !== 'boolean') return c.json({ error: 'invalid_visibility' }, 400);
  const row = await c.env.DB
    .prepare('SELECT owner_table, owner_id FROM attachments WHERE id = ?')
    .bind(id)
    .first<{ owner_table: string; owner_id: string }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  assertOwner(row.owner_table);
  if (body.public && (await ownerStatus(c.env, row.owner_table, row.owner_id)) !== 'approved') {
    return c.json({ error: 'owner_not_approved' }, 409);
  }
  const scanned = await c.env.DB.prepare('SELECT scan_status FROM attachments WHERE id = ?').bind(id).first<{ scan_status: string }>();
  if (body.public && scanned?.scan_status !== 'clean') return c.json({ error: 'not_scanned' }, 409);
  await c.env.DB.prepare('UPDATE attachments SET is_public = ? WHERE id = ?').bind(body.public ? 1 : 0, id).run();
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'attachment.visibility', entity: 'attachment', entityId: id, detail: { public: body.public } });
  return c.json({ ok: true });
});

/** Remove a file. Allowed only while its owner is still a draft, so approved records keep their files. */
attachmentRoutes.post('/:id/remove', requirePermission('centres.write'), async (c) => {
  const id = c.req.param('id');
  const row = await c.env.DB
    .prepare('SELECT owner_table, owner_id, storage_key FROM attachments WHERE id = ?')
    .bind(id)
    .first<{ owner_table: string; owner_id: string; storage_key: string }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  assertOwner(row.owner_table);
  if ((await ownerStatus(c.env, row.owner_table, row.owner_id)) !== 'draft') return c.json({ error: 'owner_not_draft' }, 409);
  await c.env.DB.prepare('DELETE FROM attachments WHERE id = ?').bind(id).run();
  if (c.env.DOCUMENTS) await c.env.DOCUMENTS.delete(row.storage_key);
  await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'attachment.remove', entity: 'attachment', entityId: id });
  return c.json({ ok: true });
});

/** Public download. Only approved owners with a file an approver has made public. */
export async function servePublicAttachment(env: Env, id: string): Promise<Response> {
  const row = await env.DB
    .prepare(`SELECT owner_table, owner_id, storage_key, filename FROM attachments WHERE id = ? AND is_public = 1 AND scan_status = 'clean'`)
    .bind(id)
    .first<{ owner_table: string; owner_id: string; storage_key: string; filename: string }>();
  if (!row) return new Response('not found', { status: 404 });
  assertOwner(row.owner_table);
  if ((await ownerStatus(env, row.owner_table, row.owner_id)) !== 'approved') return new Response('not found', { status: 404 });
  const object = env.DOCUMENTS ? await env.DOCUMENTS.get(row.storage_key) : null;
  if (!object) return new Response('not found', { status: 404 });
  return pdfResponse(object.body, row.filename, 'public, max-age=3600');
}

/**
 * Generates a report PDF from approved records in its period. The report itself must be approved.
 * Each generation is a new attachment, so earlier versions remain on record.
 */
export async function generateReportAttachment(c: Context<AppEnv>) {
  const reportId = c.req.param('id');
  const report = await c.env.DB
    .prepare('SELECT id, title, report_type, period_start, period_end, summary, review_status FROM reports WHERE id = ?')
    .bind(reportId)
    .first<{ id: string; title: string; report_type: string; period_start: string; period_end: string; summary: string | null; review_status: string }>();
  if (!report) return c.json({ error: 'not_found' }, 404);
  if (report.review_status !== 'approved') return c.json({ error: 'report_not_approved' }, 409);
  if (!c.env.DOCUMENTS) return c.json({ error: 'storage_not_configured' }, 503);

  const activities = await c.env.DB
    .prepare(
      `SELECT title, category, activity_date, location, participants FROM activities
        WHERE review_status = 'approved' AND activity_date BETWEEN ? AND ? ORDER BY activity_date`,
    )
    .bind(report.period_start, report.period_end)
    .all<ActivityRow>();
  // An impact figure belongs to the report if its period overlaps the report's period.
  const impacts = await c.env.DB
    .prepare(
      `SELECT label, value_number, unit, period_start, period_end, source_note FROM impact_metrics
        WHERE review_status = 'approved' AND period_start <= ? AND period_end >= ? ORDER BY period_start`,
    )
    .bind(report.period_end, report.period_start)
    .all<ImpactRow>();

  const generatedAt = new Date();
  const bytes = await buildReportPdf(c.env, {
    title: report.title,
    reportType: report.report_type,
    periodStart: report.period_start,
    periodEnd: report.period_end,
    summary: report.summary,
    orgName: c.env.ORG_NAME,
    regNumber: c.env.ORG_REG_NUMBER,
    generatedAt,
    activities: activities.results,
    impacts: impacts.results,
  });

  const filename = `report-${generatedAt.toISOString().slice(0, 10)}-${report.id}.pdf`;
  const refused = await screen(c, bytes, filename);
  if (refused) return refused;

  const id = randomToken(12);
  const storageKey = `attachments/${id}.pdf`;
  await c.env.DOCUMENTS.put(storageKey, bytes, { httpMetadata: { contentType: 'application/pdf' } });
  const user = c.get('user');
  await c.env.DB
    .prepare(
      `INSERT INTO attachments (id, owner_table, owner_id, filename, size_bytes, storage_key, sha256, source, uploaded_by, scan_status, scanned_at)
       VALUES (?, 'reports', ?, ?, ?, ?, ?, 'generated', ?, 'clean', unixepoch())`,
    )
    .bind(id, reportId, filename, bytes.byteLength, storageKey, await sha256Hex(bytes), user.id)
    .run();
  await logAudit(c.env.DB, { actorId: user.id, action: 'report.generate', entity: 'report', entityId: reportId, detail: { attachment: id } });
  return c.json({ id, filename, activities: activities.results.length, impacts: impacts.results.length }, 201);
}
