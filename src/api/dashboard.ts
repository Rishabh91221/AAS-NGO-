import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { hasPermission } from '../security/rbac';
import { requireSession } from '../security/session';
import { formTotals, metricTotals, type MetricName } from '../analytics/metrics';

/**
 * Command Centre: one read-only summary for the admin landing page.
 * Each section is included only when the signed-in role may see it, so the server, not the browser, decides.
 * Everything here is a count or a short list. Nothing returned is a secret, and no audit detail is exposed.
 */
export const dashboardRoutes = new Hono<AppEnv>();
dashboardRoutes.use('*', requireSession);

// Every table here has a review_status column. The names are fixed in code, never taken from a request.
const REVIEW_QUEUES = [
  { table: 'pages', label: 'Website pages', module: 'pages' },
  { table: 'saved_sections', label: 'Saved sections', module: 'studio' },
  { table: 'stories', label: 'Stories', module: 'stories' },
  { table: 'activities', label: 'Activities', module: 'activities' },
  { table: 'impact_metrics', label: 'Impact figures', module: 'impact' },
  { table: 'reports', label: 'Reports', module: 'reports' },
  { table: 'governance_items', label: 'Governance records', module: 'governance' },
  { table: 'email_templates', label: 'Email templates', module: 'templates' },
  { table: 'campaigns', label: 'Email campaigns', module: 'campaigns' },
  { table: 'document_requests', label: 'Document approvals', module: 'document-approvals' },
] as const;

// Audit actions that matter to administrators. Each name is one the code writes.
const SECURITY_ACTIONS = ['payment.amount_mismatch', 'user.password_changed', 'campaign.stopped'];

async function count(db: D1Database, sql: string, ...binds: (string | number)[]): Promise<number> {
  const row = await db.prepare(sql).bind(...binds).first<{ n: number }>();
  return row?.n ?? 0;
}

dashboardRoutes.get('/', async (c) => {
  const user = c.get('user');
  const db = c.env.DB;
  const roles = user.roles;
  const now = Math.floor(Date.now() / 1000);

  const queues = [];
  for (const q of REVIEW_QUEUES) {
    queues.push({
      label: q.label,
      module: q.module,
      awaitingApproval: await count(db, `SELECT COUNT(*) AS n FROM ${q.table} WHERE review_status = 'submitted'`),
    });
  }

  const body: Record<string, unknown> = {
    generatedAt: now,
    user: { name: user.name, roles },
    // Page counts are for people who can read the CMS; anyone else sees no website figures.
    website: hasPermission(roles, 'cms.read')
      ? {
          published: await count(db, 'SELECT COUNT(*) AS n FROM pages WHERE published_at IS NOT NULL'),
          drafts: await count(db, `SELECT COUNT(*) AS n FROM pages WHERE review_status = 'draft'`),
        }
      : null,
    // Only people who can approve see what is waiting for approval; everyone else sees no queue counts.
    approvalQueue: hasPermission(roles, 'cms.publish') ? queues.filter((q) => q.awaitingApproval > 0) : [],
  };

  if (hasPermission(roles, 'programmes.read')) {
    body.operations = {
      unhandledMessages: await count(db, 'SELECT COUNT(*) AS n FROM contact_messages WHERE handled = 0'),
      ...(hasPermission(roles, 'members.decide')
        ? { pendingMemberships: await count(db, `SELECT COUNT(*) AS n FROM members WHERE status = 'pending'`) }
        : {}),
    };
  }

  if (hasPermission(roles, 'donations.read')) {
    const since = now - 30 * 24 * 60 * 60;
    const paid = await db
      .prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(amount_paise), 0) AS total FROM donation_orders WHERE status = 'paid' AND paid_at >= ?`)
      .bind(since)
      .first<{ n: number; total: number }>();
    body.donations30Days = { count: paid?.n ?? 0, amountPaise: paid?.total ?? 0 };
  }

  if (hasPermission(roles, 'accounting.read')) {
    body.finance = {
      expensesAwaitingDecision: await count(db, `SELECT COUNT(*) AS n FROM expenses WHERE status = 'submitted'`),
    };
  }

  if (roles.includes('admin')) {
    const placeholders = SECURITY_ACTIONS.map(() => '?').join(', ');
    const rows = await db
      .prepare(
        `SELECT a.action, a.entity, a.created_at, u.name AS actor
           FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
          WHERE a.action IN (${placeholders})
          ORDER BY a.created_at DESC LIMIT 10`,
      )
      .bind(...SECURITY_ACTIONS)
      .all<{ action: string; entity: string; created_at: number; actor: string | null }>();
    body.securityEvents = rows.results;
  }

  const trendMetrics: MetricName[] = [];
  if (hasPermission(roles, 'donations.read')) trendMetrics.push('donations.paid');
  if (hasPermission(roles, 'programmes.read')) trendMetrics.push('contact.received', 'membership.applied');
  body.trends30Days = await metricTotals(db, trendMetrics, 30, new Date(now * 1000));
  if (hasPermission(roles, 'programmes.read')) body.formSubmissions30Days = await formTotals(db, 30, new Date(now * 1000));

  const recent = await db
    .prepare(
      `SELECT a.action, a.entity, a.created_at, u.name AS actor
         FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
        ORDER BY a.created_at DESC LIMIT 12`,
    )
    .all<{ action: string; entity: string; created_at: number; actor: string | null }>();
  body.recentActivity = recent.results;

  return c.json(body);
});
