// Recovery codes: ten single-use codes issued when two-factor sign-in is set up.
// They let an administrator sign in without their authenticator app. Codes are
// random (60 bits each), shown once, and stored only as SHA-256 hashes.
import { randomToken, sha256Hex } from '../lib/crypto';

export const RECOVERY_CODE_COUNT = 10;

// 31 characters without the easily confused 0, O, 1, I and L.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 12;

function randomChar(): string {
  // Rejection sampling keeps each character uniform: 248 is the largest multiple of 31 below 256.
  for (;;) {
    const b = crypto.getRandomValues(new Uint8Array(1))[0] ?? 0;
    if (b < 248) return ALPHABET[b % ALPHABET.length] as string;
  }
}

/** Formats a code as XXXX-XXXX-XXXX for display. */
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => {
    const chars = Array.from({ length: CODE_LENGTH }, randomChar).join('');
    return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8)}`;
  });
}

/** Upper-cases and removes separators, so "abcd-efgh-jklm" and "ABCDEFGHJKLM" match. */
export function normaliseRecoveryCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** True when the input has the shape of a recovery code (TOTP codes are six digits). */
export function looksLikeRecoveryCode(input: string): boolean {
  return normaliseRecoveryCode(input).length === CODE_LENGTH;
}

/** Replaces all of a user's recovery codes with a new set, in one batch. */
export async function storeRecoveryCodes(db: D1Database, userId: string, codes: string[]): Promise<void> {
  const statements = [db.prepare('DELETE FROM recovery_codes WHERE user_id = ?').bind(userId)];
  for (const code of codes) {
    statements.push(
      db
        .prepare('INSERT INTO recovery_codes (id, user_id, code_hash) VALUES (?, ?, ?)')
        .bind(randomToken(8), userId, await sha256Hex(normaliseRecoveryCode(code))),
    );
  }
  await db.batch(statements);
}

/**
 * Redeems a code. The update is conditional on the code being unused, so two concurrent
 * attempts with the same code cannot both succeed.
 */
export async function consumeRecoveryCode(db: D1Database, userId: string, input: string): Promise<boolean> {
  const normalised = normaliseRecoveryCode(input);
  if (normalised.length !== CODE_LENGTH) return false;
  const result = await db
    .prepare('UPDATE recovery_codes SET used_at = unixepoch() WHERE user_id = ? AND code_hash = ? AND used_at IS NULL')
    .bind(userId, await sha256Hex(normalised))
    .run();
  return result.meta.changes === 1;
}

export async function remainingRecoveryCodes(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL')
    .bind(userId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}
