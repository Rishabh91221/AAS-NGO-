// Confirms the Worker holds every secret it needs. Run by deploy.sh before migrations, so a missing secret
// stops the deploy before the database changes. Secrets are only ever listed by name, never read.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const config = readFileSync('wrangler.generated.toml', 'utf8');
const provider = config.match(/^PAYMENT_PROVIDER = "(\w+)"/m)?.[1] ?? 'razorpay';

const required = ['TURNSTILE_SECRET_KEY', 'MFA_ENCRYPTION_KEY', 'RESEND_API_KEY'];
if (provider === 'cashfree') required.push('CASHFREE_CLIENT_ID', 'CASHFREE_CLIENT_SECRET');
else required.push('RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET');
if (/^SCANNER_URL = /m.test(config)) required.push('SCANNER_TOKEN');

let listing;
try {
  listing = execFileSync('npx', ['wrangler', 'secret', 'list', '--format', 'json', '--config', 'wrangler.generated.toml'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
} catch (err) {
  const text = `${err.stderr ?? ''}${err.stdout ?? ''}`;
  // A brand-new Worker has no secrets yet. That is expected on the first deploy: the Worker then fails closed
  // (sign-in and donations refuse until the secrets are set), and the guide says to set them and deploy again.
  // FIRST_DEPLOY=true is set once, by hand, for the very first deploy, and removed afterwards.
  if (/not found|does not exist|could not find/i.test(text) || process.env.FIRST_DEPLOY === 'true') {
    console.warn('The Worker does not exist yet, so its secrets cannot be checked. Set them after this deploy (see docs/DEPLOY-CLOUDFLARE.md).');
    process.exit(0);
  }
  console.error('Could not list the Worker secrets:', text.trim() || err.message);
  process.exit(1);
}

const names = new Set(
  (JSON.parse(listing) || []).map((s) => (typeof s === 'string' ? s : s.name)),
);
const missing = required.filter((k) => !names.has(k));
if (missing.length) {
  console.error(`The Worker is missing secrets: ${missing.join(', ')}`);
  console.error('Set each one with: npx wrangler secret put <NAME> --config wrangler.generated.toml');
  process.exit(1);
}
console.log(`All ${required.length} required secrets are set (${provider}).`);
