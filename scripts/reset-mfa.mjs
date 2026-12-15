// Offline recovery when an administrator loses their authenticator device and no other
// administrator can sign in. Run this only with database access (wrangler / Cloudflare account).
// It clears two-factor sign-in and ends the user's sessions. The user enrols a new device at next sign-in.
// Usage:
//   ADMIN_EMAIL=you@org.in node scripts/reset-mfa.mjs > reset-mfa.sql
//   npx wrangler d1 execute aas-db --remote --file=reset-mfa.sql
//   rm reset-mfa.sql
const email = process.env.ADMIN_EMAIL;
if (!email || !/^[^@\s]+@[^@\s]+$/.test(email)) {
  console.error('Set ADMIN_EMAIL to the account email address.');
  process.exit(1);
}
const e = email.toLowerCase().replace(/'/g, "''");
console.log(`UPDATE users SET mfa_enabled = 0, mfa_secret_enc = NULL, mfa_last_step = -1 WHERE email = '${e}';`);
console.log(`DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email = '${e}');`);
