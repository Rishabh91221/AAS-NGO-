// Writes wrangler.generated.toml for one environment, from environment variables.
// CI supplies the values from GitHub environment settings, so Cloudflare IDs and keys never sit in the repository.
// The script refuses to write a config that is incomplete, mixes staging with production, or still holds a placeholder.
import { readFileSync, writeFileSync } from 'node:fs';

const env = process.env;

const required = [
  'WORKER_NAME', 'D1_DATABASE_NAME', 'D1_DATABASE_ID', 'KV_NAMESPACE_ID',
  'MEDIA_BUCKET', 'DOCUMENTS_BUCKET', 'DEPLOY_ENVIRONMENT', 'PUBLIC_BASE_URL',
  'TURNSTILE_SITE_KEY', 'RAZORPAY_KEY_ID', 'MAIL_FROM', 'ORG_NAME', 'ORG_REG_NUMBER',
];
const missing = required.filter((k) => !env[k]);
if (missing.length) {
  console.error(`Missing environment values: ${missing.join(', ')}`);
  process.exit(1);
}

// Rules that stop a mistake from reaching donors or real data. Each problem is reported, not just the first.
const problems = [];
const prod = env.DEPLOY_ENVIRONMENT === 'production';
if (!['staging', 'production'].includes(env.DEPLOY_ENVIRONMENT)) {
  problems.push('DEPLOY_ENVIRONMENT must be "staging" or "production"');
}

let site;
try {
  site = new URL(env.PUBLIC_BASE_URL);
} catch {
  problems.push('PUBLIC_BASE_URL is not a valid URL');
}
if (site) {
  if (site.protocol !== 'https:') problems.push('PUBLIC_BASE_URL must start with https://');
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(site.hostname)) problems.push('PUBLIC_BASE_URL must not be localhost');
  if (site.pathname !== '/' || site.search || site.hash) problems.push('PUBLIC_BASE_URL must be the site root, with no path');
}

if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$|^.+ <[^@\s]+@[^@\s]+\.[^@\s]+>$/.test(env.MAIL_FROM)) {
  problems.push('MAIL_FROM must be an email address, such as "AAS <no-reply@example.org>"');
}

// Staging and production resources are named apart, so a staging deploy cannot write to production data.
for (const name of ['WORKER_NAME', 'D1_DATABASE_NAME', 'MEDIA_BUCKET', 'DOCUMENTS_BUCKET']) {
  const isStaging = /staging/i.test(env[name]);
  if (prod && isStaging) problems.push(`${name} names a staging resource (${env[name]}); production must not use it`);
  if (!prod && !isStaging) problems.push(`${name} must name a staging resource (include "staging"); staging must not touch production data`);
}

// Payment keys: live keys only in production, test keys only in staging.
if (prod && !env.RAZORPAY_KEY_ID.startsWith('rzp_live_')) problems.push('production needs a live RAZORPAY_KEY_ID (starts rzp_live_)');
if (!prod && !env.RAZORPAY_KEY_ID.startsWith('rzp_test_')) problems.push('staging needs a test RAZORPAY_KEY_ID (starts rzp_test_)');

// Cloudflare's published Turnstile test keys always pass or always block. Never ship one to production.
const TURNSTILE_TEST_KEYS = ['1x00000000000000000000AA', '2x00000000000000000000AB', '3x00000000000000000000FF'];
if (prod && TURNSTILE_TEST_KEYS.includes(env.TURNSTILE_SITE_KEY)) {
  problems.push('production must use the real Turnstile site key, not a test key');
}

if (problems.length) {
  console.error('Refusing to write the configuration:');
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

let toml = readFileSync('wrangler.toml', 'utf8');
const set = (pattern, replacement) => {
  const next = toml.replace(pattern, replacement);
  if (next === toml) throw new Error(`Setting not found in wrangler.toml: ${pattern}`);
  toml = next;
};
set(/^name = ".*"$/m, `name = "${env.WORKER_NAME}"`);
set(/database_name = ".*"/, `database_name = "${env.D1_DATABASE_NAME}"`);
set(/database_id = ".*"/, `database_id = "${env.D1_DATABASE_ID}"`);
set(/id = "REPLACE_WITH_KV_ID"/, `id = "${env.KV_NAMESPACE_ID}"`);
set(/bucket_name = "aas-media"/, `bucket_name = "${env.MEDIA_BUCKET}"`);
set(/bucket_name = "aas-documents-private"/, `bucket_name = "${env.DOCUMENTS_BUCKET}"`);
set(/^ENVIRONMENT = ".*"$/m, `ENVIRONMENT = "${env.DEPLOY_ENVIRONMENT}"`);
set(/^PUBLIC_BASE_URL = ".*"$/m, `PUBLIC_BASE_URL = "${site.origin}"`);
set(/^TURNSTILE_SITE_KEY = ".*"$/m, `TURNSTILE_SITE_KEY = "${env.TURNSTILE_SITE_KEY}"`);
set(/^RAZORPAY_KEY_ID = ".*"$/m, `RAZORPAY_KEY_ID = "${env.RAZORPAY_KEY_ID}"`);
set(/^MAIL_FROM = ".*"$/m, `MAIL_FROM = "${env.MAIL_FROM}"`);
if (env.OPS_NOTIFICATION_EMAIL) {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(env.OPS_NOTIFICATION_EMAIL)) {
    console.error('OPS_NOTIFICATION_EMAIL must be a valid organisation-controlled email address');
    process.exit(1);
  }
  set(/^# OPS_NOTIFICATION_EMAIL = .*$/m, `OPS_NOTIFICATION_EMAIL = \"${env.OPS_NOTIFICATION_EMAIL}\"`);
}
set(/^ORG_NAME = ".*"$/m, `ORG_NAME = "${env.ORG_NAME}"`);
set(/^ORG_REG_NUMBER = ".*"$/m, `ORG_REG_NUMBER = "${env.ORG_REG_NUMBER}"`);

const leftover = toml.match(/REPLACE_WITH_\w+|rzp_test_REPLACE|Your Organisation Name|REGISTRATION-NUMBER/g);
if (leftover) {
  console.error(`Refusing to deploy: placeholders remain (${[...new Set(leftover)].join(', ')})`);
  process.exit(1);
}
writeFileSync('wrangler.generated.toml', toml);
console.log(`Wrote wrangler.generated.toml for ${env.DEPLOY_ENVIRONMENT} (${env.WORKER_NAME})`);
