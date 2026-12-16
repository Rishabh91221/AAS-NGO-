import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb } from './helpers';
import { postJournal, validateJournal } from '../src/accounting/journal';
import { financialYear, formatDocumentNumber, nextSequence } from '../src/documents/numbering';
import { formatInr, asciiSafe } from '../src/documents/receipt';

let db: ReturnType<typeof createTestDb>;
beforeEach(() => {
  db = createTestDb();
});

const sum = (sql: string) => (db.raw.prepare(sql).get() as { n: number }).n;

describe('journal validation', () => {
  it('rejects unbalanced, one-sided and zero entries', () => {
    expect(validateJournal({ date: '2026-12-01', description: 'x', lines: [
      { account: '1010', debitPaise: 100 }, { account: '4000', creditPaise: 90 },
    ] })).toBe('unbalanced');
    expect(validateJournal({ date: '2026-12-01', description: 'x', lines: [
      { account: '1010', debitPaise: 100, creditPaise: 100 }, { account: '4000', creditPaise: 0 },
    ] })).toBe('line_must_be_debit_or_credit');
    expect(validateJournal({ date: '2026-12-01', description: 'x', lines: [
      { account: '1010', debitPaise: 0 }, { account: '4000', creditPaise: 0 },
    ] })).toBe('line_must_be_debit_or_credit');
    expect(validateJournal({ date: '2026-12-01', description: 'x', lines: [{ account: '1010', debitPaise: 5 }] })).toBe('needs_two_lines');
  });

  it('accepts a balanced entry', () => {
    expect(validateJournal({ date: '2026-12-01', description: 'gift', lines: [
      { account: '1020', debitPaise: 50000 }, { account: '4000', creditPaise: 50000 },
    ] })).toBeNull();
  });
});

describe('journal posting', () => {
  it('posts a balanced entry and the database reflects both lines', async () => {
    const id = await postJournal(db, {
      date: '2026-12-01',
      description: 'gift',
      sourceType: 'donation_order',
      sourceId: 'o1',
      lines: [{ account: '1020', debitPaise: 50000 }, { account: '4000', creditPaise: 50000 }],
    });
    expect(id).toBeTruthy();
    expect(sum('SELECT COUNT(*) AS n FROM journal_lines')).toBe(2);
  });

  it('posts a source event only once', async () => {
    const line = [{ account: '1020', debitPaise: 100 }, { account: '4000', creditPaise: 100 }];
    const first = await postJournal(db, { date: '2026-12-01', description: 'g', sourceType: 'donation_order', sourceId: 'o2', lines: line });
    const second = await postJournal(db, { date: '2026-12-01', description: 'g', sourceType: 'donation_order', sourceId: 'o2', lines: line });
    expect(first).toBeTruthy();
    expect(second).toBeNull();
    expect(sum('SELECT COUNT(*) AS n FROM journal_entries')).toBe(1);
    expect(sum('SELECT COUNT(*) AS n FROM journal_lines')).toBe(2);
  });

  it('rejects an unknown account at the database level', async () => {
    await expect(
      postJournal(db, { date: '2026-12-01', description: 'bad', lines: [
        { account: 'NOPE', debitPaise: 100 }, { account: '4000', creditPaise: 100 },
      ] }),
    ).rejects.toThrow();
  });

  it('cannot change or delete posted lines', async () => {
    await postJournal(db, { date: '2026-12-01', description: 'g', lines: [
      { account: '1020', debitPaise: 100 }, { account: '4000', creditPaise: 100 },
    ] });
    expect(() => db.raw.prepare("UPDATE journal_lines SET debit_paise = 999").run()).toThrow(/append-only/);
    expect(() => db.raw.prepare('DELETE FROM journal_entries').run()).toThrow(/append-only/);
  });

  it('keeps the books in balance', async () => {
    await postJournal(db, { date: '2026-12-01', description: 'a', lines: [
      { account: '1020', debitPaise: 70000 }, { account: '4000', creditPaise: 70000 },
    ] });
    await postJournal(db, { date: '2026-12-02', description: 'b', lines: [
      { account: '5000', debitPaise: 20000 }, { account: '1010', creditPaise: 20000 },
    ] });
    expect(sum('SELECT COUNT(*) AS n FROM v_unbalanced_entries')).toBe(0);
    const totals = db.raw.prepare('SELECT SUM(debit_paise) AS d, SUM(credit_paise) AS c FROM journal_lines').get() as { d: number; c: number };
    expect(totals.d).toBe(totals.c);
  });
});

describe('expenses', () => {
  async function user(email: string): Promise<string> {
    const id = email;
    db.raw.prepare('INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, ?)').run(id, email, 'U', 'x');
    return id;
  }

  it('blocks approval by the person who submitted the expense', async () => {
    const u = await user('a@x.org');
    db.raw.prepare(`INSERT INTO expenses (id, payee, description, amount_paise, account_code, submitted_by)
                    VALUES ('e1', 'Vendor', 'Printing', 50000, '5100', ?)`).run(u);
    expect(() => db.raw.prepare(`UPDATE expenses SET status='approved', approved_by=? WHERE id='e1'`).run(u)).toThrow(/someone other than its submitter/);
  });

  it('allows approval by a different user', async () => {
    const submitter = await user('s@x.org');
    const approver = await user('f@x.org');
    db.raw.prepare(`INSERT INTO expenses (id, payee, description, amount_paise, account_code, submitted_by)
                    VALUES ('e2', 'Vendor', 'Printing', 50000, '5100', ?)`).run(submitter);
    db.raw.prepare(`UPDATE expenses SET status='approved', approved_by=? WHERE id='e2'`).run(approver);
    const row = db.raw.prepare(`SELECT status, approved_by FROM expenses WHERE id='e2'`).get() as { status: string; approved_by: string };
    expect(row).toEqual({ status: 'approved', approved_by: approver });
  });

  it('refuses approval with no approver recorded', async () => {
    const submitter = await user('s2@x.org');
    db.raw.prepare(`INSERT INTO expenses (id, payee, description, amount_paise, account_code, submitted_by)
                    VALUES ('e3', 'Vendor', 'Printing', 50000, '5100', ?)`).run(submitter);
    expect(() => db.raw.prepare(`UPDATE expenses SET status='approved' WHERE id='e3'`).run()).toThrow();
  });
});

describe('document numbering', () => {
  it('uses the Indian financial year, April to March', () => {
    expect(financialYear(new Date('2026-03-31T10:00:00Z'))).toBe('2025-26');
    expect(financialYear(new Date('2026-04-01T10:00:00Z'))).toBe('2026-27');
    expect(financialYear(new Date('2027-01-15T10:00:00Z'))).toBe('2026-27');
  });

  it('issues sequence numbers that never repeat', async () => {
    const a = await nextSequence(db, 'receipt:2026-27');
    const b = await nextSequence(db, 'receipt:2026-27');
    const c = await nextSequence(db, 'receipt:2025-26');
    expect([a, b, c]).toEqual([1, 2, 1]);
    expect(formatDocumentNumber('2026-27', b)).toBe('AAS/2026-27/000002');
  });
});

describe('money formatting', () => {
  it('uses Indian digit grouping', () => {
    expect(formatInr(12345600)).toBe('Rs. 1,23,456.00');
    expect(formatInr(50000)).toBe('Rs. 500.00');
    expect(formatInr(100000000)).toBe('Rs. 10,00,000.00');
  });

  it('keeps PDF text to characters the standard font can draw', () => {
    expect(asciiSafe('Café Ünïcode')).toMatch(/^[\x20-\x7e]+$/);
  });
});
