import { useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { api } from '../api';
import { DataTable } from '../components/DataTable';

interface Account {
  code: string;
  name: string;
  type: string;
  debits_paise: number;
  credits_paise: number;
}

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

/** Trial balance: totals per account. The books are only balanced when both totals match. */
export function TrialBalance() {
  const [data, setData] = useState<{ accounts: Account[]; totals: { debits: number; credits: number }; balanced: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ accounts: Account[]; totals: { debits: number; credits: number }; balanced: boolean }>('/api/accounting/trial-balance')
      .then(setData)
      .catch(() => setError('Could not load the trial balance.'));
  }, []);

  const columns = useMemo<ColumnDef<Account, unknown>[]>(() => [
    { accessorKey: 'code', header: 'Code' },
    { accessorKey: 'name', header: 'Account' },
    { accessorKey: 'type', header: 'Type' },
    { accessorKey: 'debits_paise', header: 'Debits', cell: (info) => rupees(Number(info.getValue())) },
    { accessorKey: 'credits_paise', header: 'Credits', cell: (info) => rupees(Number(info.getValue())) },
  ], []);

  if (error) return <p role="alert" className="error">{error}</p>;
  if (!data) return <p>Loading…</p>;

  return (
    <section>
      <h2>Trial balance</h2>
      <p role="status" className={data.balanced ? 'muted' : 'error'}>
        {data.balanced ? 'Books are balanced: total debits equal total credits.' : 'The books do not balance. Investigate before reporting.'}
      </p>
      <p className="muted">Totals: debits {rupees(data.totals.debits)}, credits {rupees(data.totals.credits)}.</p>
      <DataTable<Account> data={data.accounts} columns={columns} emptyMessage="No accounts have postings yet." globalFilterPlaceholder="Filter by code or account" />
    </section>
  );
}
