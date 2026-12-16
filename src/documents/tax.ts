// Donor statements and 80G certificates, built from a donor's paid donations for one financial year.
// A financial year runs from 1 April to 31 March, matching financialYear() in numbering.ts.
import type { Env } from '../types';

export const TAX_KINDS = ['annual_statement', 'tax_certificate_80g'] as const;
export type TaxKind = (typeof TAX_KINDS)[number];

export const TAX_TITLES: Record<TaxKind, string> = {
  annual_statement: 'ANNUAL DONOR STATEMENT',
  tax_certificate_80g: 'CERTIFICATE UNDER SECTION 80G',
};

export function isTaxKind(value: unknown): value is TaxKind {
  return typeof value === 'string' && (TAX_KINDS as readonly string[]).includes(value);
}

/** "2026-27" becomes the UTC seconds bounding 1 April 2026 to 31 March 2027. Null if malformed. */
export function parseFinancialYear(fy: string): { start: number; end: number } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(fy);
  if (!m) return null;
  const year = Number(m[1]);
  if (Number(m[2]) !== (year + 1) % 100) return null;
  return { start: Date.UTC(year, 3, 1) / 1000, end: Date.UTC(year + 1, 3, 1) / 1000 };
}

/** A real approval number is required. Empty values and the deployment placeholder are refused. */
export function is80GConfigured(value: string | undefined): boolean {
  const v = (value ?? '').trim();
  return v.length > 0 && !/NOT[- ]CONFIGURED/i.test(v);
}

export function formatInr(paise: number): string {
  const rupees = (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `INR ${rupees}`;
}

export function taxBody(
  kind: TaxKind,
  p: { orgName: string; financialYear: string; count: number; totalPaise: number; g80Number?: string },
): string {
  const period = `the financial year ${p.financialYear} (1 April to 31 March)`;
  const gifts = `${p.count} ${p.count === 1 ? 'payment' : 'payments'}`;
  if (kind === 'annual_statement') {
    return `This statement lists the donations received from you by ${p.orgName} in ${period}. Total: ${formatInr(p.totalPaise)}, from ${gifts}. Thank you for your support.`;
  }
  return `${p.orgName} confirms that donations totalling ${formatInr(p.totalPaise)} were received from you in ${period}, in ${gifts}. Approval number under section 80G of the Income Tax Act, 1961: ${p.g80Number}.`;
}

export type TaxBuild = { ok: true; body: string } | { ok: false; error: string; status: 400 | 409 };

/**
 * Totals the donor's paid donations in the requested year and writes the certificate text.
 * Runs before any document number is taken, so a refused request uses no number.
 */
export async function buildTaxBody(
  env: Env,
  request: { kind: TaxKind; donor_id: string | null; financial_year: string | null },
): Promise<TaxBuild> {
  if (!request.donor_id) return { ok: false, error: 'invalid_donor', status: 400 };
  const fy = request.financial_year ?? '';
  const range = parseFinancialYear(fy);
  if (!range) return { ok: false, error: 'invalid_financial_year', status: 400 };
  if (request.kind === 'tax_certificate_80g' && !is80GConfigured(env.ORG_80G_NUMBER)) {
    return { ok: false, error: 'org_80g_not_configured', status: 409 };
  }
  const row = await env.DB
    .prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(amount_paise), 0) AS total FROM donation_orders
        WHERE donor_id = ? AND status = 'paid' AND paid_at >= ? AND paid_at < ?`,
    )
    .bind(request.donor_id, range.start, range.end)
    .first<{ n: number; total: number }>();
  if (!row || row.n === 0) return { ok: false, error: 'no_paid_donations', status: 409 };
  return {
    ok: true,
    body: taxBody(request.kind, {
      orgName: env.ORG_NAME,
      financialYear: fy,
      count: row.n,
      totalPaise: row.total,
      g80Number: env.ORG_80G_NUMBER,
    }),
  };
}
