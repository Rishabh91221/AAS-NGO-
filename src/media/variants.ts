/**
 * Media variant descriptors and URL generation.
 *
 * Architecture:
 * - Original bytes always live in R2 under media/{id}.
 */

import { randomToken } from '../lib/crypto';

export type VariantKey = 'thumb' | 'small' | 'medium' | 'large' | 'original';

export const VARIANT_SPECS: Record<
  Exclude<VariantKey, 'original'>,
  { width: number; quality: number; fit: 'scale-down' }
> = {
  thumb: { width: 160, quality: 70, fit: 'scale-down' },
  small: { width: 480, quality: 75, fit: 'scale-down' },
  medium: { width: 960, quality: 80, fit: 'scale-down' },
  large: { width: 1600, quality: 85, fit: 'scale-down' },
};

export interface VariantRecord {
  id: string;
  mediaId: string;
  variantKey: VariantKey;
  width: number | null;
  height: number | null;
  format: string | null;
  storageKey: string | null;
  status: 'pending' | 'ready' | 'failed' | 'fallback';
}

/** Register the standard variant set for a newly uploaded media object. */
export async function registerDefaultVariants(db: D1Database, mediaId: string, originalWidth?: number | null): Promise<void> {
  const statements = [];
  const keys: VariantKey[] = ['original', 'thumb', 'small', 'medium', 'large'];
  for (const key of keys) {
    const id = randomToken(12);
    const spec = key === 'original' ? null : VARIANT_SPECS[key];
    const width = key === 'original' ? (originalWidth ?? null) : (spec?.width ?? null);
    // Without a real transform pipeline we mark non-original variants as "fallback"
    // so the CMS never pretends a derivative file exists.
    const status = key === 'original' ? 'ready' : 'fallback';
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO media_variants
             (id, media_id, variant_key, width, height, format, storage_key, status)
           VALUES (?, ?, ?, ?, NULL, ?, NULL, ?)`,
        )
        .bind(id, mediaId, key, width, key === 'original' ? 'original' : 'webp', status),
    );
  }
  await db.batch(statements);
}

export const VARIANT_KEYS = ['thumb', 'small', 'medium', 'large'] as const;

/**
 * Public URL for one variant. Only call this for a variant whose status is 'ready'.
 * Any other variant resolves to the original, so the site never links a derivative that does not exist.
 */
export function mediaPublicUrl(
  env: { PUBLIC_BASE_URL: string },
  mediaId: string,
  variant: VariantKey = 'original',
): string {
  const base = env.PUBLIC_BASE_URL.replace(/\/$/, '');
  return variant === 'original' ? `${base}/media/${mediaId}` : `${base}/media/${mediaId}/${variant}`;
}

/**
 * Responsive srcset built only from variants that exist (status 'ready').
 * Returns an empty string when none are ready, so the caller omits srcset and uses the original src.
 */
export function mediaSrcSet(
  env: { PUBLIC_BASE_URL: string },
  mediaId: string,
  ready: readonly VariantRecord[],
): string {
  return ready
    .filter((v) => v.status === 'ready' && v.variantKey !== 'original' && v.width)
    .sort((a, b) => (a.width ?? 0) - (b.width ?? 0))
    .map((v) => `${mediaPublicUrl(env, mediaId, v.variantKey)} ${v.width}w`)
    .join(', ');
}

export async function listVariants(db: D1Database, mediaId: string): Promise<VariantRecord[]> {
  const rows = await db
    .prepare(
      `SELECT id, media_id AS mediaId, variant_key AS variantKey, width, height, format,
              storage_key AS storageKey, status
         FROM media_variants WHERE media_id = ? ORDER BY
           CASE variant_key
             WHEN 'thumb' THEN 1 WHEN 'small' THEN 2 WHEN 'medium' THEN 3
             WHEN 'large' THEN 4 ELSE 5 END`,
    )
    .bind(mediaId)
    .all<VariantRecord>();
  return rows.results ?? [];
}
