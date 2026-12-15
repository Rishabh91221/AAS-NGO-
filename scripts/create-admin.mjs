// Creates the first administrator. Prints SQL to stdout; apply it with wrangler.
// Usage:
//   ADMIN_EMAIL=you@org.in ADMIN_NAME="Your Name" ADMIN_PASSWORD='long passphrase' \
//     node scripts/create-admin.mjs > first-admin.sql
//   npx wrangler d1 execute aas-db --remote --file=first-admin.sql
//   rm first-admin.sql
// Afterwards, sign in and enrol two-factor authentication (required for admins).
// The password is never written to disk by this script. Delete the SQL file after use.
import { webcrypto } from 'node:crypto';
import { randomUUID } from 'node:crypto';

const { ADMIN_EMAIL, ADMIN_NAME, ADMIN_PASSWORD } = process.env;
if (!ADMIN_EMAIL || !ADMIN_NAME || !ADMIN_PASSWORD) {
  console.error('Set ADMIN_EMAIL, ADMIN_NAME and ADMIN_PASSWORD.');
  process.exit(1);
}
if (ADMIN_PASSWORD.length < 14) {
  console.error('Use a password of at least 14 characters.');
  process.exit(1);
}

const ITERATIONS = 100_000;
const salt = webcrypto.getRandomValues(new Uint8Array(16));
const key = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(ADMIN_PASSWORD), 'PBKDF2', false, ['deriveBits']);
const bits = await webcrypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' }, key, 256);
const hash = `pbkdf2$${ITERATIONS}$${Buffer.from(salt).toString('base64url')}$${Buffer.from(bits).toString('base64url')}`;

const id = randomUUID();
const esc = (s) => s.replace(/'/g, "''");
console.log(`INSERT INTO users (id, email, name, password_hash) VALUES ('${id}', '${esc(ADMIN_EMAIL)}', '${esc(ADMIN_NAME)}', '${hash}');`);
console.log(`INSERT INTO user_roles (user_id, role) VALUES ('${id}', 'admin');`);
