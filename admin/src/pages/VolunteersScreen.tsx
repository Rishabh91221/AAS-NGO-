import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable } from '../components/DataTable';
import { StatusBadge } from '../components/StatusBadge';
import { api, messageFor, withStepUp } from '../api';
import { confirmDialog, promptDialog } from '../dialogs';

type Volunteer = {
  id: string;
  name: string;
  email: string;
  status: 'pending' | 'active' | 'inactive';
  skills: string | null;
  internal_note: string | null;
  reviewed_at: number | null;
  hours_total: number;
};

type HourEntry = {
  id: string;
  hours: number;
  activity: string;
  logged_on: string;
  logged_by_name: string | null;
};

const localDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Volunteer operations: review status, inspect the hour ledger and record service time. */
const hourColumns: ColumnDef<HourEntry, unknown>[] = [
  { accessorKey: 'logged_on', header: 'Date' },
  { accessorKey: 'activity', header: 'Activity' },
  { accessorKey: 'hours', header: 'Hours', cell: (i) => Number(i.getValue()).toFixed(1) },
  { id: 'by', accessorFn: (h) => h.logged_by_name || 'Former user', header: 'Recorded by' },
];

export function VolunteersScreen() {
  const [rows, setRows] = useState<Volunteer[]>([]);
  const [selected, setSelected] = useState<Volunteer | null>(null);
  const [hours, setHours] = useState<HourEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const data = await api.get<{ volunteers: Volunteer[] }>('/api/programmes/volunteers');
      setRows(data.volunteers ?? []);
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadHours = useCallback(async (volunteer: Volunteer) => {
    setSelected(volunteer);
    setHours([]);
    try {
      const data = await api.get<{ hours: HourEntry[] }>(`/api/programmes/volunteers/${encodeURIComponent(volunteer.id)}/hours`);
      setHours(data.hours ?? []);
    } catch (err) {
      setError(messageFor(err));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function changeStatus(volunteer: Volunteer, status: Volunteer['status']) {
    const labels = { active: 'activate', inactive: 'mark inactive', pending: 'return to pending review' };
    if (!await confirmDialog(`Are you sure you want to ${labels[status]} ${volunteer.name}? This requires authenticator verification.`)) return;
    setBusy(true);
    setError(null);
    try {
      await withStepUp(() => api.post(`/api/programmes/volunteers/${encodeURIComponent(volunteer.id)}/status`, { status }));
      setNotice(`${volunteer.name}: status updated.`);
      await load();
      if (selected?.id === volunteer.id) setSelected((current) => current ? { ...current, status } : null);
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  }

  async function addReviewNote(volunteer: Volunteer) {
    const note = await promptDialog('Internal volunteer review note. Visible only to authorised staff.', volunteer.internal_note ?? '');
    if (note === null || !note.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await withStepUp(() => api.post(`/api/programmes/volunteers/${encodeURIComponent(volunteer.id)}/status`, {
        status: volunteer.status,
        note: note.trim(),
      }));
      setNotice(`Internal note saved for ${volunteer.name}.`);
      await load();
      if (selected?.id === volunteer.id) setSelected((current) => current ? { ...current, internal_note: note.trim() } : null);
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  }

  async function logHours(volunteer: Volunteer) {
    const rawHours = await promptDialog('How many hours should be recorded?');
    if (rawHours === null) return;
    const amount = Number(rawHours);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 24) {
      setError('Enter a number greater than 0 and no more than 24.');
      return;
    }
    const activity = await promptDialog('Describe the volunteer activity.');
    if (activity === null || !activity.trim()) return;
    const loggedOn = await promptDialog('Date of activity (YYYY-MM-DD).', localDate());
    if (loggedOn === null) return;
    const parsedDate = new Date(`${loggedOn}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(loggedOn) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== loggedOn) {
      setError('Enter the date in YYYY-MM-DD format.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/programmes/volunteers/${encodeURIComponent(volunteer.id)}/hours`, {
        hours: amount,
        activity: activity.trim(),
        loggedOn,
      });
      setNotice(`Recorded ${amount} hour(s) for ${volunteer.name}.`);
      await load();
      if (selected?.id === volunteer.id) await loadHours({ ...volunteer, hours_total: volunteer.hours_total + amount });
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  }


  const volunteerColumns = useMemo<ColumnDef<Volunteer, unknown>[]>(() => [
    {
      id: 'volunteer',
      accessorFn: (v) => `${v.name} ${v.email}`,
      header: 'Volunteer',
      cell: (info) => (
        <>
          <strong>{info.row.original.name}</strong><br /><span className="muted">{info.row.original.email}</span>
        </>
      ),
    },
    { accessorKey: 'skills', header: 'Skills', cell: (i) => String(i.getValue() || '—') },
    { accessorKey: 'hours_total', header: 'Hours', cell: (i) => Number(i.getValue() ?? 0).toFixed(1) },
    { accessorKey: 'status', header: 'Status', cell: (i) => <StatusBadge status={String(i.getValue())} /> },
    {
      id: 'actions',
      header: 'Actions',
      enableSorting: false,
      enableHiding: false,
      cell: (info) => {
        const v = info.row.original;
        return (
          <div className="actions-cell">
            <button type="button" className="ghost small" onClick={() => void loadHours(v)}>Hours and notes</button>
            <button type="button" className="ghost small" onClick={() => void logHours(v)} disabled={busy}>Log hours</button>
            <button type="button" className="ghost small" onClick={() => void addReviewNote(v)} disabled={busy}>Review note</button>
            {v.status !== 'active' && <button type="button" className="ghost small" onClick={() => void changeStatus(v, 'active')} disabled={busy}>Activate</button>}
            {v.status !== 'inactive' && <button type="button" className="ghost small" onClick={() => void changeStatus(v, 'inactive')} disabled={busy}>Mark inactive</button>}
            {v.status !== 'pending' && <button type="button" className="ghost small" onClick={() => void changeStatus(v, 'pending')} disabled={busy}>Return to pending</button>}
          </div>
        );
      },
    },
  ], [rows, busy]);

  return (
    <section className="module-screen">
      <div className="section-heading">
        <div>
          <h2>Volunteers</h2>
          <p className="muted">Review volunteer records, manage participation and maintain an auditable service-hour ledger.</p>
        </div>
        <button type="button" className="ghost" onClick={() => { setLoading(true); void load(); }} disabled={loading || busy}>Refresh</button>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status" className="notice">{notice}</p>}
      {loading ? <p className="muted" role="status">Loading volunteers…</p> : (
        <DataTable<Volunteer>
          data={rows}
          columns={volunteerColumns}
          emptyMessage="No volunteer records yet."
          globalFilterPlaceholder="Filter volunteers by name, email or skill"
        />
      )}
      {selected && (
        <section className="card" aria-labelledby="volunteer-hours-heading">
          <div className="section-heading">
            <div><h3 id="volunteer-hours-heading">Service history — {selected.name}</h3><p className="muted">Recorded hours are retained as a dated activity ledger.</p></div>
            <button type="button" className="ghost" onClick={() => setSelected(null)}>Close</button>
          </div>
          <p><strong>Total recorded:</strong> {Number(selected.hours_total ?? 0).toFixed(1)} hours</p>
          {selected.internal_note && <p><strong>Internal review note:</strong> {selected.internal_note}</p>}
          <DataTable<HourEntry>
            data={hours}
            columns={hourColumns}
            emptyMessage="No service hours have been recorded."
            globalFilterPlaceholder="Filter hours"
          />
        </section>
      )}
    </section>
  );
}
