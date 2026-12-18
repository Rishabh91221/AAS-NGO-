// Event outbox: delivers recorded events with retries. A row is claimed (leased) before its handler runs,
// so overlapping scheduled runs never deliver the same event twice at the same time.
import { randomToken } from '../lib/crypto';
import type { Env } from '../types';

export type EventHandler = (payload: Record<string, unknown>, env?: Env) => Promise<void>;

export const MAX_ATTEMPTS = 8;
const LEASE_SECONDS = 300;

interface DueEvent {
  id: string;
  event_type: string;
  payload: string;
  attempts: number;
}

export async function enqueueEvent(db: D1Database, type: string, payload: Record<string, unknown>): Promise<void> {
  await db
    .prepare('INSERT INTO event_outbox (id, event_type, payload) VALUES (?, ?, ?)')
    .bind(randomToken(12), type, JSON.stringify(payload))
    .run();
}

/** Exponential backoff: one minute, then two, four ... capped at six hours. */
export function backoffSeconds(attempts: number): number {
  return Math.min(60 * 2 ** attempts, 6 * 60 * 60);
}

export interface DispatchResult {
  sent: number;
  retried: number;
  failed: number;
}

export async function dispatchOutbox(
  db: D1Database,
  handlers: Record<string, EventHandler>,
  now: number = Math.floor(Date.now() / 1000),
  limit = 50,
  env?: Env,
): Promise<DispatchResult> {
  const due = await db
    .prepare(
      `SELECT id, event_type, payload, attempts FROM event_outbox
        WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY created_at LIMIT ?`,
    )
    .bind(now, limit)
    .all<DueEvent>();

  const result: DispatchResult = { sent: 0, retried: 0, failed: 0 };
  for (const ev of due.results) {
    // Claim the event first. If another run already holds it, skip it.
    const lease = await db
      .prepare(`UPDATE event_outbox SET next_attempt_at = ? WHERE id = ? AND status = 'pending' AND next_attempt_at <= ?`)
      .bind(now + LEASE_SECONDS, ev.id, now)
      .run();
    if (!lease.meta.changes) continue;

    try {
      const handler = handlers[ev.event_type];
      if (!handler) throw new Error(`no handler for ${ev.event_type}`);
      await handler(JSON.parse(ev.payload) as Record<string, unknown>, env);
      await db
        .prepare(`UPDATE event_outbox SET status = 'sent', attempts = attempts + 1, processed_at = ?, last_error = NULL WHERE id = ?`)
        .bind(now, ev.id)
        .run();
      result.sent += 1;
    } catch (err) {
      const attempts = ev.attempts + 1;
      const message = String((err as Error).message ?? err).slice(0, 300);
      if (attempts >= MAX_ATTEMPTS) {
        await db
          .prepare(`UPDATE event_outbox SET status = 'failed', attempts = ?, last_error = ? WHERE id = ?`)
          .bind(attempts, message, ev.id)
          .run();
        result.failed += 1;
      } else {
        await db
          .prepare(`UPDATE event_outbox SET attempts = ?, last_error = ?, next_attempt_at = ? WHERE id = ?`)
          .bind(attempts, message, now + backoffSeconds(attempts), ev.id)
          .run();
        result.retried += 1;
      }
    }
  }
  return result;
}
