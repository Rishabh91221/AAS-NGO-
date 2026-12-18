// Shared second-factor attempt counter for sign-in and step-up. One atomic D1 statement per attempt,
// so parallel requests each receive a distinct count and cannot exceed the limit.
export const MAX_MFA_ATTEMPTS_PER_WINDOW = 5;
const MFA_ATTEMPT_WINDOW_SECONDS = 15 * 60;

/**
 * Atomically counts one second-factor attempt for a user in a fixed 15-minute window.
 * Returns false when the window's limit is already used up. The increment happens
 * before the code is checked, so concurrent requests each get a distinct count.
 */
export async function reserveMfaAttempt(db: D1Database, userId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `UPDATE users SET
         mfa_attempts = CASE WHEN mfa_attempt_reset_at IS NULL OR mfa_attempt_reset_at <= unixepoch()
                             THEN 1 ELSE mfa_attempts + 1 END,
         mfa_attempt_reset_at = CASE WHEN mfa_attempt_reset_at IS NULL OR mfa_attempt_reset_at <= unixepoch()
                                     THEN unixepoch() + ${MFA_ATTEMPT_WINDOW_SECONDS} ELSE mfa_attempt_reset_at END
       WHERE id = ?
       RETURNING mfa_attempts`,
    )
    .bind(userId)
    .first<{ mfa_attempts: number }>();
  return row !== null && row.mfa_attempts <= MAX_MFA_ATTEMPTS_PER_WINDOW;
}

