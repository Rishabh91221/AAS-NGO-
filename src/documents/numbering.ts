// Document numbers: AAS/<financial year>/<sequence>, e.g. AAS/2026-27/000123.
// The Indian financial year runs from 1 April to 31 March.

export function financialYear(date: Date): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1; // 1-12
  const start = month >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** Atomically takes the next sequence value for a series. */
export async function nextSequence(db: D1Database, series: string): Promise<number> {
  await db.prepare('INSERT OR IGNORE INTO document_sequences (series, last_value) VALUES (?, 0)').bind(series).run();
  const row = await db
    .prepare('UPDATE document_sequences SET last_value = last_value + 1 WHERE series = ? RETURNING last_value')
    .bind(series)
    .first<{ last_value: number }>();
  if (!row) throw new Error('sequence_failed');
  return row.last_value;
}

export function formatDocumentNumber(fy: string, seq: number): string {
  return `AAS/${fy}/${String(seq).padStart(6, '0')}`;
}

export interface NumberedRow {
  id: string;
  type: string;
  subjectName: string;
  amountPaise: number | null;
  language: string;
  verificationCode: string;
  relatedType: string;
  relatedId: string;
  issuedAt: number;
  kind?: string | null;
}

/**
 * Takes the next number and records the document in one transaction. If the insert fails,
 * the sequence step is rolled back too, so no number is used up without a document.
 */
export async function insertNumberedDocument(db: D1Database, series: string, fy: string, row: NumberedRow): Promise<string> {
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO document_sequences (series, last_value) VALUES (?, 0)').bind(series),
    db.prepare('UPDATE document_sequences SET last_value = last_value + 1 WHERE series = ?').bind(series),
    db
      .prepare(
        `INSERT INTO documents (id, type, number, subject_name, amount_paise, language, verification_code,
                                related_type, related_id, issued_at, kind)
         VALUES (?, ?, 'AAS/' || ? || '/' || printf('%06d', (SELECT last_value FROM document_sequences WHERE series = ?)),
                 ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(row.id, row.type, fy, series, row.subjectName, row.amountPaise, row.language, row.verificationCode, row.relatedType, row.relatedId, row.issuedAt, row.kind ?? null),
  ]);
  const saved = await db.prepare('SELECT number FROM documents WHERE id = ?').bind(row.id).first<{ number: string }>();
  if (!saved) throw new Error('number_not_saved');
  return saved.number;
}

/**
 * A number is never reused. When a document cannot be produced after its number was taken,
 * the record is kept and marked void, so an auditor sees the number was accounted for.
 */
export async function voidDocument(db: D1Database, id: string, reason: string): Promise<void> {
  await db
    .prepare(`UPDATE documents SET status = 'revoked', revoked_at = unixepoch(), revoked_reason = ? WHERE id = ? AND status = 'valid'`)
    .bind(reason, id)
    .run();
}
