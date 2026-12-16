import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const renderScript = join(root, 'scripts/render-wrangler.mjs');
const config = readFileSync(join(root, 'wrangler.toml'), 'utf8');

function renderConfig(paymentProvider: 'cashfree' | 'razorpay', environment: 'staging' | 'production'): string {
  const directory = mkdtempSync(join(tmpdir(), 'aas-wrangler-config-'));
  try {
    writeFileSync(join(directory, 'wrangler.toml'), config);
    const env = {
      WORKER_NAME: `aas-platform-${environment}`,
      D1_DATABASE_NAME: `aas-db-${environment}`,
      D1_DATABASE_ID: '00000000-0000-0000-0000-000000000001',
      KV_NAMESPACE_ID: '00000000000000000000000000000001',
      MEDIA_BUCKET: `aas-media-${environment}`,
      DOCUMENTS_BUCKET: `aas-documents-${environment}`,
      DEPLOY_ENVIRONMENT: environment,
      PUBLIC_BASE_URL: `https://${environment}.example.org`,
      TURNSTILE_SITE_KEY: 'site-key',
      SCANNER_URL: `https://scanner-${environment}.example.org/scan`,
      MAIL_FROM: 'AAS <noreply@example.org>',
      ORG_NAME: 'AAS "Trust" $&',
      ORG_REG_NUMBER: 'TEST-1',
      PAYMENT_PROVIDER: paymentProvider,
      ...(paymentProvider === 'razorpay'
        ? { RAZORPAY_KEY_ID: environment === 'production' ? 'rzp_live_example' : 'rzp_test_example' }
        : {}),
    };

    execFileSync(process.execPath, [renderScript], { cwd: directory, env });
    return readFileSync(join(directory, 'wrangler.generated.toml'), 'utf8');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe('deployment config rendering', () => {
  it('renders Cashfree with the environment-specific API mode without Razorpay placeholders', () => {
    const rendered = renderConfig('cashfree', 'production');
    expect(rendered).toContain('PAYMENT_PROVIDER = "cashfree"');
    expect(rendered).toContain('CASHFREE_ENV = "production"');
    expect(rendered).toContain('SCANNER_URL = "https://scanner-production.example.org/scan"');
    expect(rendered).toContain('RAZORPAY_KEY_ID = ""');
    expect(rendered).toContain('[exports.RateLimitDO]');
    expect(rendered).toContain('storage = "sqlite"');
    expect(rendered).toContain(String.raw`ORG_NAME = "AAS \"Trust\" $&"`);
    expect(rendered).not.toContain('[env.staging]');
    expect(rendered).not.toMatch(/REPLACE_WITH_|rzp_test_REPLACE/);
  });

  it('requires and renders a mode-appropriate Razorpay key when selected', () => {
    const rendered = renderConfig('razorpay', 'staging');
    expect(rendered).toContain('PAYMENT_PROVIDER = "razorpay"');
    expect(rendered).toContain('CASHFREE_ENV = "sandbox"');
    expect(rendered).toContain('RAZORPAY_KEY_ID = "rzp_test_example"');
    expect(rendered).not.toContain('[env.staging]');
    expect(rendered).not.toMatch(/REPLACE_WITH_|rzp_test_REPLACE/);
  });
});
