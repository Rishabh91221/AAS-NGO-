import { Hono } from 'hono';
import { requireStepUp } from '../security/stepup';
import type { AppEnv } from '../types';
import { randomToken } from '../lib/crypto';
import { clampText, isValidDate } from '../lib/validate';
import { postJournal, type JournalLine } from '../accounting/journal';
import { logAudit } from '../audit';
import { requireCsrf } from '../security/csrf';
import { requirePermission, requireSession } from '../security/session';

export const accountingRoutes = new Hono<AppEnv>();
accountingRoutes.use('*', requireSession, requireCsrf);

/** Trial balance: debits and credits per account. Totals must match. */
accountingRoutes.get('/trial-balance', requirePermission('accounting.read'), async (c) => {
  const rows = await c.env.DB
    .prepare(
      `SELECT a.code, a.name, a.type, a.fund,
              COALESCE(SUM(l.debit_paise), 0) AS debits_paise,
              COALESCE(SUM(l.credit_paise), 0) AS credits_paise
         FROM accounts a LEFT JOIN journal_lines l ON l.account_code = a.code
        GROUP BY a.code, a.name, a.type, a.fund
        ORDER BY a.code`,
    )
    .all<{ code: string; name: string; type: string; fund: string; debits_paise: number; credits_paise: number }>();
  const totals = rows.results.reduce(
    (t, r) => ({ debits: t.debits + r.debits_paise, credits: t.credits + r.credits_paise }),
    { debits: 0, credits: 0 },
  );
  return c.json({ accounts: rows.results, totals, balanced: totals.debits === totals.credits });
});

accountingRoutes.get('/entries', requirePermission('accounting.read'), async (c) => {
  const rows = await c.env.DB
    .prepare('SELECT id, entry_date, description, source_type, posted_at FROM journal_entries ORDER BY posted_at DESC, id DESC LIMIT 200')
    .all();
  return c.json({ entries: rows.results });
});

/** Manual journal. Must balance; posted atomically. */
accountingRoutes.post('/entries', requirePermission('accounting.write'), async (c) => {
  const b = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>;
  const date = typeof b.date === 'string' ? b.date : '';
  const description = clampText(typeof b.description === 'string' ? b.description : '', 300);
  const rawLines = Array.isArray(b.lines) ? (b.lines as Record<string, unknown>[]) : [];
  if (!isValidDate(date)) return c.json({ error: 'invalid_date' }, 400);
  if (rawLines.length > 50) return c.json({ error: 'too_many_lines' }, 400);

  const lines: JournalLine[] = rawLines.map((l) => ({
    account: typeof l.account === 'string' ? l.account : '',
    debitPaise: Number(l.debitPaise ?? 0),
    creditPaise: Number(l.creditPaise ?? 0),
  }));
  const known = await c.env.DB.prepare('SELECT code FROM accounts').all<{ code: string }>();
  const codes = new Set(known.results.map((r) => r.code));
  if (lines.some((l) => !codes.has(l.account))) return c.json({ error: 'unknown_account' }, 400);

  try {
    const id = await postJournal(c.env.DB, {
      date,
      description,
      sourceType: 'manual',
      sourceId: randomToken(12),
      postedBy: c.get('user').id,
      lines,
    });
    await logAudit(c.env.DB, { actorId: c.get('user').id, action: 'journal.manual', entity: 'journal_entry', entityId: id });
    return c.json({ id }, 201);
  } catch (err) {
    return c.json({ error: (err as Error).message.replace(/^journal_/, '') }, 400);
  }
});

// ---------- Expenses ----------
accountingRoutes.get('/expenses', requirePermission('accounting.read'), async (c) => {
  const rows = await c.env.DB
    .prepare(
      `SELECT id, payee, description, amount_paise, account_code, status, submitted_by, approved_by, submitted_at
         FROM expenses ORDER BY submitted_at DESC LIMIT 200`,
    )
    .all();
  return c.json({ expenses: rows.results });
});

accountingRoutes.post('/expenses', requirePermission('accounting.write'), async (c) => {
  const b = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>;
  const payee = clampText(typeof b.payee === 'string' ? b.payee : '', 160);
  const description = clampText(typeof b.description === 'string' ? b.description : '', 500);
  const amount = Number(b.amountPaise);
  const account = typeof b.accountCode === 'string' ? b.accountCode : '';
  if (!payee) return c.json({ error: 'invalid_payee' }, 400);
  if (!description) return c.json({ error: 'invalid_description' }, 400);
  if (!Number.isInteger(amount) || amount <= 0 || amount > 100_000_000_00) return c.json({ error: 'invalid_amount' }, 400);
  const isExpense = await c.env.DB
    .prepare(`SELECT code FROM accounts WHERE code = ? AND type = 'expense'`)
    .bind(account)
    .first();
  if (!isExpense) return c.json({ error: 'invalid_account' }, 400);

  const id = randomToken(12);
  await c.env.DB
    .prepare(
      `INSERT INTO expenses (id, payee, description, amount_paise, account_code, submitted_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, payee, description, amount, account, c.get('user').id)
    .run();
  return c.json({ id }, 201);
});

/**
 * Approve or reject. The database trigger blocks self-approval even if this check were skipped.
 */
accountingRoutes.post('/expenses/:id/decide', requirePermission('expenses.approve'), requireStepUp, async (c) => {
  const b = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>;
  const decision = b.decision;
  if (decision !== 'approved' && decision !== 'rejected') return c.json({ error: 'invalid_decision' }, 400);
  const user = c.get('user');

  const expense = await c.env.DB
    .prepare('SELECT id, status, submitted_by FROM expenses WHERE id = ?')
    .bind(c.req.param('id'))
    .first<{ id: string; status: string; submitted_by: string }>();
  if (!expense) return c.json({ error: 'not_found' }, 404);
  if (expense.status !== 'submitted') return c.json({ error: 'not_pending' }, 409);
  if (expense.submitted_by === user.id) return c.json({ error: 'self_approval_not_allowed' }, 403);

  try {
    await c.env.DB
      .prepare(`UPDATE expenses SET status = ?, approved_by = ?, decided_at = unixepoch() WHERE id = ? AND status = 'submitted'`)
      .bind(decision, decision === 'approved' ? user.id : null, expense.id)
      .run();
  } catch {
    return c.json({ error: 'self_approval_not_allowed' }, 403);
  }
  await logAudit(c.env.DB, { actorId: user.id, action: `expense.${decision}`, entity: 'expense', entityId: expense.id });
  return c.json({ ok: true });
});

/** Mark an approved expense as paid: posts Dr expense account, Cr bank. */
accountingRoutes.post('/expenses/:id/pay', requirePermission('accounting.write'), requireStepUp, async (c) => {
  const expense = await c.env.DB
    .prepare(`SELECT id, status, amount_paise, account_code, payee FROM expenses WHERE id = ?`)
    .bind(c.req.param('id'))
    .first<{ id: string; status: string; amount_paise: number; account_code: string; payee: string }>();
  if (!expense) return c.json({ error: 'not_found' }, 404);
  if (expense.status !== 'approved') return c.json({ error: 'not_approved' }, 409);

  await postJournal(c.env.DB, {
    date: new Date().toISOString().slice(0, 10),
    description: `Expense paid to ${expense.payee}`,
    sourceType: 'expense_payment',
    sourceId: expense.id,
    postedBy: c.get('user').id,
    lines: [
      { account: expense.account_code, debitPaise: expense.amount_paise },
      { account: '1010', creditPaise: expense.amount_paise },
    ],
  });
  // Conditional: only one concurrent request can move the expense from approved to paid.
  const claimed = await c.env.DB
    .prepare(`UPDATE expenses SET status = 'paid', decided_at = unixepoch() WHERE id = ? AND status = 'approved'`)
    .bind(expense.id)
    .run();
  if (!claimed.meta.changes) return c.json({ error: 'not_approved' }, 409);
  return c.json({ ok: true });
});

/**
 * Reconciliation of donations against the books, with no bank file needed. Every paid donation should have
 * exactly one journal entry of the same amount and one receipt. Anything else is an exception and is listed.
 */
export type ReconciliationKind =
  | 'ok'
  | 'not_booked'
  | 'amount_mismatch'
  | 'booked_twice'
  | 'no_receipt'
  | 'receipt_twice'
  | 'booked_but_not_paid';

interface ReconRow {
  id: string;
  amount_paise: number;
  status: string;
  paid_at: number | null;
  journal_count: number;
  journal_paise: number;
  receipt_count: number;
}

export function classifyDonation(r: ReconRow): ReconciliationKind {
  if (r.status !== 'paid') return 'booked_but_not_paid';
  if (r.journal_count === 0) return 'not_booked';
  if (r.journal_count > 1) return 'booked_twice';
  if (r.journal_paise !== r.amount_paise) return 'amount_mismatch';
  if (r.receipt_count === 0) return 'no_receipt';
  if (r.receipt_count > 1) return 'receipt_twice';
  return 'ok';
}

accountingRoutes.get('/reconciliation', requirePermission('accounting.read'), async (c) => {
  const rows = await c.env.DB
    .prepare(
      `SELECT o.id, o.amount_paise, o.status, o.paid_at,
              (SELECT COUNT(*) FROM journal_entries j WHERE j.source_type = 'donation_order' AND j.source_id = o.id) AS journal_count,
              (SELECT COALESCE(SUM(l.debit_paise), 0) FROM journal_entries j JOIN journal_lines l ON l.entry_id = j.id
                 WHERE j.source_type = 'donation_order' AND j.source_id = o.id) AS journal_paise,
              (SELECT COUNT(*) FROM documents d WHERE d.type = 'receipt' AND d.related_type = 'donation_order' AND d.related_id = o.id) AS receipt_count
         FROM donation_orders o
        WHERE o.status = 'paid'
           OR EXISTS (SELECT 1 FROM journal_entries j WHERE j.source_type = 'donation_order' AND j.source_id = o.id)`,
    )
    .all<ReconRow>();

  const counts: Record<ReconciliationKind, number> = {
    ok: 0, not_booked: 0, amount_mismatch: 0, booked_twice: 0, no_receipt: 0, receipt_twice: 0, booked_but_not_paid: 0,
  };
  const exceptions: { id: string; kind: ReconciliationKind; amount_paise: number; status: string }[] = [];
  for (const r of rows.results) {
    const kind = classifyDonation(r);
    counts[kind] += 1;
    if (kind !== 'ok' && exceptions.length < 500) {
      exceptions.push({ id: r.id, kind, amount_paise: r.amount_paise, status: r.status });
    }
  }
  return c.json({ checked: rows.results.length, counts, exceptions });
});

// ---------- Management reports ----------
// Reports are derived only from posted, append-only journal entries. Amounts remain integer paise.
function reportDate(value: string | undefined, fallback: string): string {
  const candidate = value ?? fallback;
  return isValidDate(candidate) ? candidate : '';
}

accountingRoutes.get('/reports/income-expense', requirePermission('accounting.read'), async (c) => {
  const today = new Date().toISOString().slice(0, 10);
  const calendarYear = Number(today.slice(0, 4));
  const financialYearStart = today.slice(5, 7) < '04' ? `${calendarYear - 1}-04-01` : `${calendarYear}-04-01`;
  const from = reportDate(c.req.query('from'), financialYearStart);
  const to = reportDate(c.req.query('to'), today);
  if (!from || !to || from > to) return c.json({ error: 'invalid_period' }, 400);
  const rows = await c.env.DB.prepare(
    `SELECT a.code, a.name, a.type, a.fund,
            CASE WHEN a.type = 'income' THEN COALESCE(x.credits_paise - x.debits_paise, 0)
                 ELSE COALESCE(x.debits_paise - x.credits_paise, 0) END AS amount_paise
       FROM accounts a LEFT JOIN (
         SELECT l.account_code, SUM(l.debit_paise) AS debits_paise, SUM(l.credit_paise) AS credits_paise
           FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
          WHERE e.entry_date BETWEEN ? AND ? GROUP BY l.account_code
       ) x ON x.account_code = a.code
      WHERE a.type IN ('income', 'expense') ORDER BY a.type, a.code`,
  ).bind(from, to).all<{ code: string; name: string; type: 'income' | 'expense'; fund: string; amount_paise: number }>();
  const income = rows.results.filter((r) => r.type === 'income');
  const expenses = rows.results.filter((r) => r.type === 'expense');
  const incomePaise = income.reduce((sum, r) => sum + r.amount_paise, 0);
  const expensePaise = expenses.reduce((sum, r) => sum + r.amount_paise, 0);
  return c.json({ from, to, income, expenses, totals: { incomePaise, expensePaise, surplusPaise: incomePaise - expensePaise } });
});

accountingRoutes.get('/reports/fund-balances', requirePermission('accounting.read'), async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT a.fund, a.type, SUM(l.debit_paise) AS debits_paise, SUM(l.credit_paise) AS credits_paise
       FROM accounts a JOIN journal_lines l ON l.account_code = a.code
      GROUP BY a.fund, a.type ORDER BY a.fund, a.type`,
  ).all<{ fund: string; type: string; debits_paise: number; credits_paise: number }>();
  const funds = ['unrestricted', 'restricted'].map((fund) => {
    const entries = rows.results.filter((r) => r.fund === fund);
    // Fund and liability accounts carry credit balances; assets/expenses carry debit balances.
    const debit = entries.filter((r) => ['asset', 'expense'].includes(r.type)).reduce((n, r) => n + r.debits_paise - r.credits_paise, 0);
    const credit = entries.filter((r) => ['liability', 'fund', 'income'].includes(r.type)).reduce((n, r) => n + r.credits_paise - r.debits_paise, 0);
    return { fund, debitsPaise: debit, creditsPaise: credit, netPositionPaise: credit - debit };
  });
  return c.json({ funds });
});

accountingRoutes.get('/reports/ledger/:code', requirePermission('accounting.read'), async (c) => {
  const code = c.req.param('code');
  const account = await c.env.DB.prepare('SELECT code, name, type, fund FROM accounts WHERE code = ?').bind(code)
    .first<{ code: string; name: string; type: string; fund: string }>();
  if (!account) return c.json({ error: 'unknown_account' }, 404);
  const from = reportDate(c.req.query('from'), '0001-01-01');
  const to = reportDate(c.req.query('to'), new Date().toISOString().slice(0, 10));
  if (!from || !to || from > to) return c.json({ error: 'invalid_period' }, 400);
  const opening = await c.env.DB.prepare(
    `SELECT COALESCE(SUM(l.debit_paise - l.credit_paise), 0) AS balance_paise
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
      WHERE l.account_code = ? AND e.entry_date < ?`,
  ).bind(code, from).first<{ balance_paise: number }>();
  const rows = await c.env.DB.prepare(
    `SELECT e.id, e.entry_date, e.description, l.debit_paise, l.credit_paise
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
      WHERE l.account_code = ? AND e.entry_date BETWEEN ? AND ?
      ORDER BY e.entry_date, e.posted_at, e.id`,
  ).bind(code, from, to).all<{ id: string; entry_date: string; description: string; debit_paise: number; credit_paise: number }>();
  let running = opening?.balance_paise ?? 0;
  const entries = rows.results.map((row) => {
    running += row.debit_paise - row.credit_paise;
    return { ...row, runningBalancePaise: running };
  });
  return c.json({ account, from, to, openingBalancePaise: opening?.balance_paise ?? 0, entries, closingBalancePaise: running });
});
