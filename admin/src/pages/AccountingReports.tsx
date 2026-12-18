import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { ColumnDef } from '@tanstack/react-table';
import { api } from '../api';
import { DataTable } from '../components/DataTable';

type Line = { code: string; name: string; amount_paise: number; fund: string };
type Report = { from: string; to: string; income: Line[]; expenses: Line[]; totals: { incomePaise: number; expensePaise: number; surplusPaise: number } };
type Fund = { fund: string; debitsPaise: number; creditsPaise: number; netPositionPaise: number };
type Account = { code: string; name: string; type: string };
type Ledger = { account: Account; from: string; to: string; openingBalancePaise: number; closingBalancePaise: number; entries: { id: string; entry_date: string; description: string; debit_paise: number; credit_paise: number; runningBalancePaise: number }[] };
const money = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const currentDate = new Date().toISOString().slice(0, 10);
const currentYear = new Date().getFullYear();
const defaultFrom = new Date().getMonth() < 3 ? `${currentYear - 1}-04-01` : `${currentYear}-04-01`;

const fundColumns: ColumnDef<Fund, unknown>[] = [
  { accessorKey: 'fund', header: 'Fund' },
  { accessorKey: 'debitsPaise', header: 'Debit position', cell: (i) => money(Number(i.getValue())) },
  { accessorKey: 'creditsPaise', header: 'Credit position', cell: (i) => money(Number(i.getValue())) },
  { accessorKey: 'netPositionPaise', header: 'Net position', cell: (i) => money(Number(i.getValue())) },
];

type LedgerEntry = Ledger['entries'][number];
const ledgerColumns: ColumnDef<LedgerEntry, unknown>[] = [
  { accessorKey: 'entry_date', header: 'Date' },
  { accessorKey: 'description', header: 'Description' },
  { accessorKey: 'debit_paise', header: 'Debit', cell: (i) => money(Number(i.getValue())) },
  { accessorKey: 'credit_paise', header: 'Credit', cell: (i) => money(Number(i.getValue())) },
  { accessorKey: 'runningBalancePaise', header: 'Running balance', cell: (i) => money(Number(i.getValue())) },
];

export function AccountingReports() {
  const filters = useForm<{ from: string; to: string }>({ defaultValues: { from: defaultFrom, to: currentDate } });
  const { register: registerFilter, watch: watchFilter, handleSubmit: handleFilterSubmit, formState: { isSubmitting: loadingReport } } = filters;
  const from = watchFilter('from');
  const to = watchFilter('to');
  const [report, setReport] = useState<Report | null>(null);
  const [funds, setFunds] = useState<Fund[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountCode, setAccountCode] = useState('');
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadLedger(code: string, start = from, end = to) {
    if (!code) return;
    try { setLedger(await api.get<Ledger>(`/api/accounting/reports/ledger/${encodeURIComponent(code)}?from=${start}&to=${end}`)); }
    catch { setLedger(null); }
  }

  async function load() {
    setBusy(true); setError('');
    try {
      const [incomeExpense, fundReport, trial] = await Promise.all([
        api.get<Report>(`/api/accounting/reports/income-expense?from=${from}&to=${to}`),
        api.get<{ funds: Fund[] }>('/api/accounting/reports/fund-balances'),
        api.get<{ accounts: Account[] }>('/api/accounting/trial-balance'),
      ]);
      setReport(incomeExpense);
      setFunds(fundReport.funds);
      setAccounts(trial.accounts);
      const selected = accountCode || trial.accounts[0]?.code || '';
      if (!accountCode && selected) setAccountCode(selected);
      if (selected) await loadLedger(selected, from, to);
      else setLedger(null);
    } catch { setError('The report could not be loaded. Check the reporting period and try again.'); }
    finally { setBusy(false); }
  }

  useEffect(() => { void load(); }, []);

  return <section className="module-page">
    <header className="module-heading"><div><p className="eyebrow">Finance</p><h2>Financial reports</h2><p className="muted">Based on posted double-entry journal records. Amounts are displayed in INR.</p></div></header>
    <form className="card form report-filters" onSubmit={handleFilterSubmit(() => { void load(); })} noValidate>
      <label>From <input type="date" max={to} {...registerFilter('from', { required: 'Choose a start date.' })} /></label>
      <label>To <input type="date" min={from} max={currentDate} {...registerFilter('to', { required: 'Choose an end date.' })} /></label>
      <button type="submit" disabled={busy || loadingReport}>{busy || loadingReport ? 'Loading…' : 'Generate report'}</button>
    </form>
    {error && <p role="alert" className="error">{error}</p>}
    {report && <>
      <div className="stats-grid">
        <article className="card stat-card"><span className="muted">Total income</span><strong>{money(report.totals.incomePaise)}</strong></article>
        <article className="card stat-card"><span className="muted">Total expenses</span><strong>{money(report.totals.expensePaise)}</strong></article>
        <article className="card stat-card"><span className="muted">Surplus / (deficit)</span><strong>{money(report.totals.surplusPaise)}</strong></article>
        <article className="card stat-card"><span className="muted">Period</span><strong className="stat-date">{report.from} – {report.to}</strong></article>
      </div>
      <div className="dashboard-grid">
        <article className="card"><h3>Income</h3><ReportTable rows={report.income} /></article>
        <article className="card"><h3>Expenses</h3><ReportTable rows={report.expenses} /></article>
      </div>
      <article className="card"><h3>Fund ledger position</h3><p className="muted">Cumulative posted journal position by the fund classification on each account. This is not a substitute for a CA-reviewed fund statement.</p>
        <DataTable<Fund> data={funds} columns={fundColumns} emptyMessage="No fund positions yet." globalFilterPlaceholder="Filter funds" />
      </article>
      <article className="card"><h3>Account ledger</h3>
        <label>Account<select value={accountCode} onChange={(e) => { setAccountCode(e.target.value); void loadLedger(e.target.value); }}>{accounts.map((a) => <option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}</select></label>
        {ledger && <><p className="muted">Opening balance: {money(ledger.openingBalancePaise)} · Closing balance: {money(ledger.closingBalancePaise)}</p>
          <DataTable<LedgerEntry> data={ledger.entries} columns={ledgerColumns} emptyMessage="No ledger entries in this period." globalFilterPlaceholder="Filter entries" />
        </>}
      </article>
    </>}
  </section>;
}

const reportColumns: ColumnDef<Line, unknown>[] = [
  { id: 'account', accessorFn: (row) => `${row.code} · ${row.name}`, header: 'Account' },
  { accessorKey: 'fund', header: 'Fund' },
  { accessorKey: 'amount_paise', header: 'Amount', cell: (i) => money(Number(i.getValue())) },
];

function ReportTable({ rows }: { rows: Line[] }) {
  return <DataTable<Line> data={rows} columns={reportColumns} emptyMessage="No posted entries in this period." globalFilterPlaceholder="Filter accounts" />;
}
