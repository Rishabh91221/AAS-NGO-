import { useEffect, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable } from '../components/DataTable';
import { Download, Languages } from 'lucide-react';
import { api } from '../api';
import { Button } from '../components/ui/Button';

type Report = {
  days: number;
  since: string;
  content: { slug: string; views: number }[];
  forms: { key: string; title: string; submissions: number }[];
  business: { metric: string; total: number }[];
  daily: { day: string; views: number }[];
};

type LocaleReport = { days: number; since: string; locales: { locale: string; views: number }[] };

const count = (n: number) => Number(n || 0).toLocaleString('en-IN');

const contentColumns: ColumnDef<{ slug: string; views: number }, unknown>[] = [
  { accessorKey: 'slug', header: 'Page', cell: (i) => `/${String(i.getValue())}` },
  { accessorKey: 'views', header: 'Views', cell: (i) => count(Number(i.getValue())) },
];
const formColumns: ColumnDef<{ key: string; title: string; submissions: number }, unknown>[] = [
  { accessorKey: 'title', header: 'Form' },
  { accessorKey: 'submissions', header: 'Submissions', cell: (i) => count(Number(i.getValue())) },
];
const localeColumns: ColumnDef<{ locale: string; views: number }, unknown>[] = [
  { accessorKey: 'locale', header: 'Language', cell: (i) => (i.getValue() === 'hi' ? 'हिन्दी' : 'English') },
  { accessorKey: 'views', header: 'Views', cell: (i) => count(Number(i.getValue())) },
];
const businessColumns: ColumnDef<{ metric: string; total: number }, unknown>[] = [
  { accessorKey: 'metric', header: 'Metric', cell: (i) => String(i.getValue()).replaceAll('.', ' ') },
  { accessorKey: 'total', header: 'Total', cell: (i) => count(Number(i.getValue())) },
];

export function AnalyticsScreen() {
  const today = new Date().toISOString().slice(0, 10);
  const monthAgo = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);
  const [period, setPeriod] = useState<string>('30');
  const [customFrom, setCustomFrom] = useState(monthAgo);
  const [customTo, setCustomTo] = useState(today);
  const customValid = customFrom !== '' && customTo !== '' && customFrom <= customTo && customTo <= today;
  // Same query string drives the report and the CSV download, so both show the same period.
  const rangeQuery = period === 'custom' ? `from=${customFrom}&to=${customTo}` : `days=${period}`;
  const [report, setReport] = useState<Report | null>(null);
  const [locales, setLocales] = useState<LocaleReport | null>(null);
  const [grain, setGrain] = useState<'day' | 'week' | 'month'>('day');
  const [rankSort, setRankSort] = useState<'top' | 'underperforming'>('top');
  const [trend, setTrend] = useState<{ periods: { period: string; views: number }[] } | null>(null);
  const [pageRank, setPageRank] = useState<{ medianViews: number; pages: { slug: string; lang: string; title: string; views: number }[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Traffic trend and page ranking follow the same period, grouping and sort as the rest of this screen.
    if (period === 'custom' && !customValid) return;
    let active = true;
    Promise.all([
      api.get<{ periods: { period: string; views: number }[] }>(`/api/analytics/trend?${rangeQuery}&grain=${grain}`),
      api.get<{ medianViews: number; pages: { slug: string; lang: string; title: string; views: number }[] }>(`/api/analytics/pages?${rangeQuery}&sort=${rankSort}`),
    ])
      .then(([t, p]) => {
        if (!active) return;
        setTrend(t);
        setPageRank(p);
      })
      .catch(() => {
        if (active) setError('Traffic trend could not be loaded. Please try again.');
      });
    return () => {
      active = false;
    };
  }, [rangeQuery, grain, rankSort, period, customValid]);

  useEffect(() => {
    // Do not request a custom range until its dates are valid; the message above explains why.
    if (period === 'custom' && !customValid) return;
    let active = true;
    setBusy(true);
    setError('');
    Promise.all([
      api.get<Report>(`/api/analytics/overview?${rangeQuery}`),
      api.get<LocaleReport>(`/api/analytics/by-locale?${rangeQuery}`),
    ])
      .then(([data, loc]) => {
        if (!active) return;
        setReport(data);
        setLocales(loc);
      })
      .catch(() => {
        if (active) setError('Analytics could not be loaded. Please try again.');
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [rangeQuery, period, customValid]);

  function downloadCsv() {
    // Authenticated cookie session; open in same origin.
    window.location.href = `/api/analytics/export.csv?${rangeQuery}`;
  }

  return (
    <section className="module-page">
      <header className="module-heading">
        <div>
          <p className="eyebrow">Performance</p>
          <h2>Website analytics</h2>
          <p className="muted">
            Aggregate reporting only. No visitor names, email addresses, IP addresses or cross-site tracking.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <label className="inline-field">
            Period{' '}
            <select value={period} onChange={(e) => setPeriod(e.target.value)}>
              <option value="7">Last 7 days (weekly)</option>
              <option value="30">Last 30 days (monthly)</option>
              <option value="90">90 days</option>
              <option value="180">180 days</option>
              <option value="365">365 days</option>
              <option value="custom">Custom range</option>
            </select>
          </label>
          {period === 'custom' && (
            <>
              <label className="inline-field">
                From{' '}
                <input type="date" value={customFrom} max={customTo || today} onChange={(e) => setCustomFrom(e.target.value)} />
              </label>
              <label className="inline-field">
                To{' '}
                <input type="date" value={customTo} min={customFrom} max={today} onChange={(e) => setCustomTo(e.target.value)} />
              </label>
              {!customValid && <p className="error" role="alert">Choose a start date on or before the end date, with no future dates.</p>}
            </>
          )}
          <Button type="button" variant="secondary" size="sm" icon={Download} onClick={downloadCsv}>
            Download CSV
          </Button>
        </div>
      </header>

      <section className="card" aria-labelledby="trend-heading" style={{ marginTop: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
          <h2 id="trend-heading">Traffic trend</h2>
          <label className="inline-field">
            Group by{' '}
            <select value={grain} onChange={(e) => setGrain(e.target.value as 'day' | 'week' | 'month')}>
              <option value="day">Day</option>
              <option value="week">Week</option>
              <option value="month">Month</option>
            </select>
          </label>
        </div>
        {!trend ? (
          <p className="muted">Loading trend…</p>
        ) : trend.periods.length === 0 ? (
          <p className="muted">No page views in this period yet. Views are added to these figures within five minutes.</p>
        ) : (
          <table>
            <caption className="sr-only">Page views by {grain}</caption>
            <thead><tr><th scope="col">Period</th><th scope="col">Views</th></tr></thead>
            <tbody>
              {trend.periods.map((r) => (
                <tr key={r.period}><td>{r.period}</td><td>{r.views}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card" aria-labelledby="pages-heading" style={{ marginTop: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
          <h2 id="pages-heading">Pages</h2>
          <label className="inline-field">
            Show{' '}
            <select value={rankSort} onChange={(e) => setRankSort(e.target.value as 'top' | 'underperforming')}>
              <option value="top">Most viewed</option>
              <option value="underperforming">Underperforming</option>
            </select>
          </label>
        </div>
        {pageRank && (
          <p className="muted">
            {pageRank.medianViews > 0
              ? `The median published page had ${pageRank.medianViews} views. Underperforming means under a tenth of that.`
              : 'No published page has views in this period, so none can be flagged as underperforming.'}
          </p>
        )}
        {!pageRank ? (
          <p className="muted">Loading pages…</p>
        ) : pageRank.pages.length === 0 ? (
          <p className="muted">{rankSort === 'top' ? 'No published pages yet.' : 'No pages are underperforming in this period.'}</p>
        ) : (
          <table>
            <caption className="sr-only">Pages ranked by views</caption>
            <thead><tr><th scope="col">Page</th><th scope="col">Language</th><th scope="col">Views</th></tr></thead>
            <tbody>
              {pageRank.pages.map((p) => (
                <tr key={`${p.slug}-${p.lang}`}><td>{p.title}</td><td>{p.lang === 'hi' ? 'Hindi' : 'English'}</td><td>{p.views}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {busy && (
        <p role="status" className="muted">
          Updating report…
        </p>
      )}
      {!report && !error && <p>Loading analytics…</p>}
      {report && (
        <>
          <div className="stats-grid">
            <article className="card stat-card">
              <span className="muted">Tracked page views</span>
              <strong>{count(report.daily.reduce((n, row) => n + row.views, 0))}</strong>
            </article>
            <article className="card stat-card">
              <span className="muted">Pages with activity</span>
              <strong>{count(report.content.length)}</strong>
            </article>
            <article className="card stat-card">
              <span className="muted">Form submissions</span>
              <strong>{count(report.forms.reduce((n, row) => n + row.submissions, 0))}</strong>
            </article>
            <article className="card stat-card">
              <span className="muted">Reporting from</span>
              <strong className="stat-date">{report.since}</strong>
            </article>
          </div>
          <div className="dashboard-grid">
            <article className="card">
              <h3>Most viewed pages</h3>
              {report.content.length ? (
                <DataTable<{ slug: string; views: number }> data={report.content} columns={contentColumns} emptyMessage="No page-view data for this period." globalFilterPlaceholder="Filter pages" />
              ) : (
                <p className="muted">No page-view data for this period.</p>
              )}
            </article>
            <article className="card">
              <h3>Form submissions</h3>
              {report.forms.length ? (
                <DataTable<{ key: string; title: string; submissions: number }> data={report.forms} columns={formColumns} emptyMessage="No form submissions for this period." globalFilterPlaceholder="Filter forms" />
              ) : (
                <p className="muted">No form submissions for this period.</p>
              )}
            </article>
          </div>
          <article className="card">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <Languages size={18} aria-hidden /> Language performance
            </h3>
            {locales && locales.locales.length ? (
              <DataTable<{ locale: string; views: number }> data={locales.locales} columns={localeColumns} emptyMessage="No language breakdown for this period." />
            ) : (
              <p className="muted">No language breakdown for this period.</p>
            )}
          </article>
          <article className="card">
            <h3>Organisation activity</h3>
            {report.business.length ? (
              <DataTable<{ metric: string; total: number }> data={report.business} columns={businessColumns} emptyMessage="No organisation activity for this period." globalFilterPlaceholder="Filter metrics" />
            ) : (
              <p className="muted">No activity metrics recorded for this period.</p>
            )}
          </article>
          <p className="muted">
            Page-view counts begin after the analytics collection endpoint is deployed. Historical traffic is not
            reconstructed. Unique visitors are not tracked (privacy by design).
          </p>
        </>
      )}
    </section>
  );
}
