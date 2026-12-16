// Daily business counts for the Command Centre trends. Counts only: no names, emails or other personal details.
export const METRICS = {
  'donations.paid': 'donations',
  'contact.received': 'programmes',
  'membership.applied': 'programmes',
} as const;

export type MetricName = keyof typeof METRICS;

export function dayOf(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** Adds one to today's count. Used after the business change succeeds. */
export async function bumpMetric(db: D1Database, metric: MetricName, now: Date = new Date()): Promise<void> {
  await db
    .prepare(
      `INSERT INTO analytics_daily (day, metric, value) VALUES (?, ?, 1)
       ON CONFLICT (day, metric) DO UPDATE SET value = value + 1`,
    )
    .bind(dayOf(now), metric)
    .run();
}

/** Totals per metric over the last `days` days, limited to the metrics the caller may see. */
export async function metricTotals(
  db: D1Database,
  metrics: MetricName[],
  days = 30,
  now: Date = new Date(),
): Promise<Record<string, number>> {
  if (metrics.length === 0) return {};
  const since = dayOf(new Date(now.getTime() - days * 24 * 60 * 60 * 1000));
  const placeholders = metrics.map(() => '?').join(', ');
  const rows = await db
    .prepare(
      `SELECT metric, SUM(value) AS total FROM analytics_daily
        WHERE day >= ? AND metric IN (${placeholders}) GROUP BY metric`,
    )
    .bind(since, ...metrics)
    .all<{ metric: string; total: number }>();
  const totals: Record<string, number> = Object.fromEntries(metrics.map((m) => [m, 0]));
  for (const row of rows.results) totals[row.metric] = row.total;
  return totals;
}

export const FORMS = ['membership', 'volunteer', 'contact'] as const;
export type FormName = (typeof FORMS)[number];

/** Adds one to today's submitted or rejected count for a public form. Counts only. */
export async function bumpFormMetric(
  db: D1Database,
  form: FormName,
  outcome: 'submitted' | 'rejected',
  now: Date = new Date(),
): Promise<void> {
  // The column name comes from this fixed pair, never from a request.
  const column = outcome === 'submitted' ? 'submitted' : 'rejected';
  await db
    .prepare(
      `INSERT INTO form_metrics_daily (day, form, submitted, rejected) VALUES (?, ?, ?, ?)
       ON CONFLICT (day, form) DO UPDATE SET ${column} = ${column} + 1`,
    )
    .bind(dayOf(now), form, outcome === 'submitted' ? 1 : 0, outcome === 'rejected' ? 1 : 0)
    .run();
}

/** Submitted and rejected totals per form over the last `days` days. */
export async function formTotals(
  db: D1Database,
  days = 30,
  now: Date = new Date(),
): Promise<Record<FormName, { submitted: number; rejected: number }>> {
  const since = dayOf(new Date(now.getTime() - days * 24 * 60 * 60 * 1000));
  const rows = await db
    .prepare(
      `SELECT form, SUM(submitted) AS submitted, SUM(rejected) AS rejected
         FROM form_metrics_daily WHERE day >= ? GROUP BY form`,
    )
    .bind(since)
    .all<{ form: FormName; submitted: number; rejected: number }>();
  const totals = Object.fromEntries(FORMS.map((f) => [f, { submitted: 0, rejected: 0 }])) as Record<
    FormName,
    { submitted: number; rejected: number }
  >;
  for (const row of rows.results) totals[row.form] = { submitted: row.submitted, rejected: row.rejected };
  return totals;
}
