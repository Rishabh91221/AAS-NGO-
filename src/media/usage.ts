import { randomToken } from '../lib/crypto';

export interface MediaReference {
  mediaId: string;
  fieldKey: string;
}

/**
 * Replace one namespace of usage references without disturbing other fields on the same record.
 * Call only after the owning record has been validated and saved.
 */
export async function syncMediaUsage(
  db: D1Database,
  entityType: 'page' | 'section' | 'content_entry' | 'project' | 'site_config',
  entityId: string,
  namespace: string,
  references: MediaReference[],
): Promise<void> {
  if (!/^[a-z][a-z0-9_-]{0,30}$/.test(namespace)) throw new Error('invalid_media_usage_namespace');
  const unique = new Map<string, string>();
  for (const ref of references) {
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(ref.mediaId) || !/^[a-z][a-z0-9_-]{0,40}$/.test(ref.fieldKey)) {
      throw new Error('invalid_media_reference');
    }
    unique.set(`${ref.mediaId}:${ref.fieldKey}`, ref.mediaId);
  }
  const ids = [...new Set([...unique.values()])];
  if (ids.length) {
    const placeholders = ids.map(() => '?').join(', ');
    const found = await db.prepare(
      `SELECT id FROM media WHERE consent_recorded = 1 AND consent_revoked_at IS NULL AND id IN (${placeholders})`,
    ).bind(...ids).all<{ id: string }>();
    if (found.results.length !== ids.length) throw new Error('invalid_media_reference');
  }
  const statements = [db.prepare(
    `DELETE FROM media_usage WHERE entity_type = ? AND entity_id = ? AND substr(field_key, 1, ?) = ?`,
  ).bind(entityType, entityId, namespace.length + 1, `${namespace}:`)];
  for (const [key, mediaId] of unique) {
    const field = key.slice(key.indexOf(':') + 1);
    statements.push(db.prepare(
      'INSERT INTO media_usage(id, media_id, entity_type, entity_id, field_key) VALUES (?, ?, ?, ?, ?)',
    ).bind(randomToken(12), mediaId, entityType, entityId, `${namespace}:${field}`));
  }
  await db.batch(statements);
}
