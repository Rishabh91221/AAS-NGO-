import { randomToken } from './lib/crypto';

export interface AuditEntry {
  actorId: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  detail?: Record<string, unknown>;
}

/** Appends one audit record. The database blocks any later change to it. */
export async function logAudit(db: D1Database, entry: AuditEntry): Promise<void> {
  await db
    .prepare('INSERT INTO audit_log (id, actor_id, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(
      randomToken(16),
      entry.actorId,
      entry.action,
      entry.entity,
      entry.entityId ?? null,
      entry.detail ? JSON.stringify(entry.detail) : null,
    )
    .run();
}
