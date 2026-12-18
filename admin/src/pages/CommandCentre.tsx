import { useEffect, useState } from 'react';
import { api, messageFor } from '../api';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

interface QueueItem { label: string; module: string; awaitingApproval: number }
interface ActivityRow { action: string; entity: string; created_at: number; actor: string | null }

interface Dashboard {
  generatedAt: number;
  user: { name: string; roles: string[] };
  website: { published: number; drafts: number };
  approvalQueue: QueueItem[];
  operations?: { unhandledMessages: number; pendingMemberships?: number };
  donations30Days?: { count: number; amountPaise: number };
  finance?: { expensesAwaitingDecision: number };
  securityEvents?: ActivityRow[];
  recentActivity: ActivityRow[];
  trends30Days?: Record<string, number>;
}

const TREND_LABELS: Record<string, string> = {
  'donations.paid': 'Donations received',
  'contact.received': 'Contact messages',
  'membership.applied': 'Membership applications',
};

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN')}`;
const when = (ts: number) => new Date(ts * 1000).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const words = (s: string) => s.replace(/[._]/g, ' ');

export function CommandCentre() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get<Dashboard>('/api/dashboard').then(setData).catch((err) => setError(messageFor(err)));
  }, []);

  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!data) return <p role="status">Loading the command centre…</p>;

  const waiting = data.approvalQueue.reduce((sum, q) => sum + q.awaitingApproval, 0);

  return (
    <section aria-labelledby="cc-title" className="command-centre">
      <h1 id="cc-title">Command centre</h1>
      <p className="muted">Welcome, {data.user.name}. Updated {when(data.generatedAt)}.</p>

      {data.trends30Days && Object.keys(data.trends30Days).length > 0 && (
        <section className="dash-trends" aria-labelledby="cc-trends">
          <h2 id="cc-trends">Last 30 days</h2>
          <div className="chart-box" role="img" aria-label="Bar chart of the last 30 days: the same figures are listed below the chart.">
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={Object.entries(data.trends30Days).map(([k, v]) => ({ name: TREND_LABELS[k] ?? k, value: v }))}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="value" fill="var(--color-brand)" name="Count" isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <table>
            <caption className="sr-only">Last 30 days, counted</caption>
            <tbody>
              {Object.entries(data.trends30Days).map(([k, v]) => (
                <tr key={k}><th scope="row">{TREND_LABELS[k] ?? k}</th><td>{v}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <div className="dash-grid">
        <article className="dash-card" aria-labelledby="cc-web">
          <h2 id="cc-web">Website</h2>
          <p><strong>{data.website.published}</strong> pages published, <strong>{data.website.drafts}</strong> drafts.</p>
          <a href="#/pages">Open website pages</a>
        </article>

        <article className="dash-card" aria-labelledby="cc-queue">
          <h2 id="cc-queue">Waiting for approval</h2>
          {waiting === 0 ? (
            <p>Nothing is waiting for approval.</p>
          ) : (
            <ul className="plain-list">
              {data.approvalQueue.map((q) => (
                <li key={q.module}>
                  <a href={`#/${q.module}`}>{q.label}</a>: {q.awaitingApproval}
                </li>
              ))}
            </ul>
          )}
        </article>

        {data.operations && (
          <article className="dash-card" aria-labelledby="cc-ops">
            <h2 id="cc-ops">Programmes</h2>
            <p><strong>{data.operations.unhandledMessages}</strong> contact messages not yet handled.</p>
            {data.operations.pendingMemberships !== undefined && (
              <p><strong>{data.operations.pendingMemberships}</strong> membership applications pending.</p>
            )}
            <a href="#/messages">Open contact messages</a>
          </article>
        )}

        {data.donations30Days && (
          <article className="dash-card" aria-labelledby="cc-don">
            <h2 id="cc-don">Donations, last 30 days</h2>
            <p><strong>{rupees(data.donations30Days.amountPaise)}</strong> from {data.donations30Days.count} donations.</p>
            <a href="#/donations">Open donations</a>
          </article>
        )}

        {data.finance && (
          <article className="dash-card" aria-labelledby="cc-fin">
            <h2 id="cc-fin">Finance</h2>
            <p><strong>{data.finance.expensesAwaitingDecision}</strong> expenses awaiting a decision.</p>
            <a href="#/expenses">Open expenses</a>
          </article>
        )}
      </div>

      {data.securityEvents && (
        <section aria-labelledby="cc-sec" className="dash-section">
          <h2 id="cc-sec">Security events</h2>
          {data.securityEvents.length === 0 ? (
            <p>No security events recorded.</p>
          ) : (
            <ul className="plain-list">
              {data.securityEvents.map((e, i) => (
                <li key={i}>{words(e.action)} ({e.actor ?? 'system'}), {when(e.created_at)}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section aria-labelledby="cc-recent" className="dash-section">
        <h2 id="cc-recent">Recent activity</h2>
        {data.recentActivity.length === 0 ? (
          <p>No activity yet.</p>
        ) : (
          <ul className="plain-list">
            {data.recentActivity.map((e, i) => (
              <li key={i}>{words(e.action)} on {words(e.entity)} by {e.actor ?? 'system'}, {when(e.created_at)}</li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
