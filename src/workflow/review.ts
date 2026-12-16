// Shared review workflow: draft -> submitted -> approved, or back to draft with a note.
// The rules match website pages: the approver must not be the submitter, and any edit
// after review returns the record to draft so the approver always sees the final text.
// The database triggers in migration 0012 repeat the self-approval rule.

/** The only tables this workflow runs on. Names are fixed here, never taken from a request. */
export const REVIEWABLE_TABLES = [
  'activities',
  'impact_metrics',
  'reports',
  'governance_items',
  'email_templates',
  'document_requests',
  'campaigns',
  'site_config',
  'saved_sections',
  'stories',
  'public_profiles',
  'content_entries',
  'form_definitions',
  'projects',
  'events',
] as const;
export type ReviewTable = (typeof REVIEWABLE_TABLES)[number];

export type ReviewError =
  | 'not_found'
  | 'cannot_submit'
  | 'needs_review'
  | 'self_approval_not_allowed'
  | 'note_required';

export type ReviewResult = { ok: true } | { ok: false; error: ReviewError };

/** Appended to any UPDATE that changes a record's content, so the change goes back to draft. */
export const RESET_TO_DRAFT_SQL = `review_status = 'draft', submitted_by = NULL, reviewed_by = NULL, review_note = NULL`;

function assertTable(table: string): asserts table is ReviewTable {
  if (!(REVIEWABLE_TABLES as readonly string[]).includes(table)) throw new Error('unknown_review_table');
}

async function statusOf(db: D1Database, table: ReviewTable, id: string) {
  return db
    .prepare(`SELECT review_status, submitted_by FROM ${table} WHERE id = ?`)
    .bind(id)
    .first<{ review_status: string; submitted_by: string | null }>();
}

export async function submitRecord(db: D1Database, table: ReviewTable, id: string, userId: string): Promise<ReviewResult> {
  assertTable(table);
  const row = await statusOf(db, table, id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.review_status !== 'draft') return { ok: false, error: 'cannot_submit' };
  const result = await db
    .prepare(
      `UPDATE ${table} SET review_status = 'submitted', submitted_by = ?, review_note = NULL, updated_at = unixepoch()
        WHERE id = ? AND review_status = 'draft'`,
    )
    .bind(userId, id)
    .run();
  if (!result.meta.changes) return { ok: false, error: 'cannot_submit' };
  return { ok: true };
}

/** Checks whether this approver may approve this record. Does not change anything. */
export async function checkApproval(db: D1Database, table: ReviewTable, id: string, approverId: string): Promise<ReviewResult> {
  assertTable(table);
  const row = await statusOf(db, table, id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.review_status !== 'submitted') return { ok: false, error: 'needs_review' };
  if (row.submitted_by === approverId) return { ok: false, error: 'self_approval_not_allowed' };
  return { ok: true };
}

export async function approveRecord(db: D1Database, table: ReviewTable, id: string, approverId: string): Promise<ReviewResult> {
  const check = await checkApproval(db, table, id, approverId);
  if (!check.ok) return check;
  try {
    const result = await db
      .prepare(
        `UPDATE ${table} SET review_status = 'approved', reviewed_by = ?, review_note = NULL, updated_at = unixepoch()
          WHERE id = ? AND review_status = 'submitted' AND submitted_by IS NOT ?`,
      )
      .bind(approverId, id, approverId)
      .run();
    if (!result.meta.changes) return { ok: false, error: 'needs_review' };
  } catch (err) {
    // The database trigger is the last line of defence; report it the same way.
    if (String(err).includes('self_approval_not_allowed')) return { ok: false, error: 'self_approval_not_allowed' };
    throw err;
  }
  return { ok: true };
}

export async function returnRecord(
  db: D1Database,
  table: ReviewTable,
  id: string,
  reviewerId: string,
  note: string,
): Promise<ReviewResult> {
  assertTable(table);
  const trimmed = note.trim().slice(0, 500);
  if (!trimmed) return { ok: false, error: 'note_required' };
  const result = await db
    .prepare(
      `UPDATE ${table} SET review_status = 'draft', submitted_by = NULL, reviewed_by = ?, review_note = ?, updated_at = unixepoch()
        WHERE id = ? AND review_status = 'submitted'`,
    )
    .bind(reviewerId, trimmed, id)
    .run();
  if (!result.meta.changes) return { ok: false, error: 'needs_review' };
  return { ok: true };
}

export const REVIEW_ERROR_STATUS: Record<ReviewError, 400 | 404 | 409> = {
  not_found: 404,
  cannot_submit: 409,
  needs_review: 409,
  self_approval_not_allowed: 409,
  note_required: 400,
};
