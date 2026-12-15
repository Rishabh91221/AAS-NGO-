// Double-entry posting. Every journal is checked for balance before it is written,
// and the batch is atomic: either the whole entry lands or nothing does.
import { randomToken } from '../lib/crypto';

export interface JournalLine {
  account: string;
  debitPaise?: number;
  creditPaise?: number;
}

export interface JournalInput {
  date: string; // YYYY-MM-DD
  description: string;
  sourceType?: string;
  sourceId?: string;
  postedBy?: string | null;
  lines: JournalLine[];
}

export function validateJournal(input: JournalInput): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return 'invalid_date';
  if (!input.description.trim() || input.description.length > 300) return 'invalid_description';
  if (input.lines.length < 2) return 'needs_two_lines';

  let debits = 0;
  let credits = 0;
  for (const line of input.lines) {
    const d = line.debitPaise ?? 0;
    const c = line.creditPaise ?? 0;
    if (!Number.isInteger(d) || !Number.isInteger(c) || d < 0 || c < 0) return 'invalid_amount';
    if ((d === 0) === (c === 0)) return 'line_must_be_debit_or_credit';
    debits += d;
    credits += c;
  }
  if (debits !== credits) return 'unbalanced';
  if (debits === 0) return 'zero_entry';
  return null;
}

/**
 * Posts a balanced entry. Returns the entry id, or null if the source was already posted
 * (the UNIQUE(source_type, source_id) constraint makes repeats harmless).
 */
export async function postJournal(db: D1Database, input: JournalInput): Promise<string | null> {
  const problem = validateJournal(input);
  if (problem) throw new Error(`journal_${problem}`);

  const accountCodes = [...new Set(input.lines.map((line) => line.account))];
  const placeholders = accountCodes.map(() => '?').join(', ');
  const accounts = await db
    .prepare(`SELECT code FROM accounts WHERE code IN (${placeholders})`)
    .bind(...accountCodes)
    .all<{ code: string }>();
  if (accounts.results.length !== accountCodes.length) throw new Error('journal_unknown_account');

  const entryId = randomToken(12);
  const statements = [
    db
      .prepare(
        'INSERT INTO journal_entries (id, entry_date, description, source_type, source_id, posted_by) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .bind(entryId, input.date, input.description, input.sourceType ?? null, input.sourceId ?? null, input.postedBy ?? null),
    ...input.lines.map((line) =>
      db
        .prepare('INSERT INTO journal_lines (entry_id, account_code, debit_paise, credit_paise) VALUES (?, ?, ?, ?)')
        .bind(entryId, line.account, line.debitPaise ?? 0, line.creditPaise ?? 0),
    ),
  ];

  try {
    // The batch is atomic: a duplicate source aborts the header insert and so every line with it.
    await db.batch(statements);
    return entryId;
  } catch (err) {
    if (input.sourceType && input.sourceId && /UNIQUE constraint failed: journal_entries/.test(String((err as Error).message))) {
      return null; // already posted
    }
    throw err;
  }
}
