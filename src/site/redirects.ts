// Redirects: validation (admin input) and lookup (public visitors). A redirect is exact-match and one hop only.
// Site and API paths are never redirected, so a redirect cannot hide a real page or the admin.

export const RESERVED_PREFIXES = ['api', 's', 'media', 'files', 'verify', 'unsubscribe'];
export const RESERVED_PATH = new RegExp(`^/(${RESERVED_PREFIXES.join('|')})(/|$)`);

const FROM_PATTERN = /^\/[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*)*$/;

export type RedirectValidation =
  | { ok: true; value: { from: string; to: string; status: 301 | 302 } }
  | { ok: false; error: string };

export function validateRedirect(input: { from?: unknown; to?: unknown; status?: unknown }): RedirectValidation {
  const fail = (error: string): RedirectValidation => ({ ok: false, error });

  const from = typeof input.from === 'string' ? input.from.trim().toLowerCase() : '';
  if (!FROM_PATTERN.test(from) || from.length > 200) {
    return fail('from_path must look like /about-us: lowercase letters, digits and hyphens, separated by single slashes');
  }
  if (RESERVED_PATH.test(from)) return fail('that address belongs to the site or the admin and cannot be redirected');

  const to = typeof input.to === 'string' ? input.to.trim() : '';
  if (!to || to.length > 500) return fail('to_path is required');
  if (to.startsWith('/')) {
    if (to.startsWith('//') || to.includes('\\') || /\s/.test(to)) return fail('to_path must be a path on this site');
  } else if (to.startsWith('https://')) {
    let url: URL;
    try {
      url = new URL(to);
    } catch {
      return fail('to_path is not a valid address');
    }
    if (url.protocol !== 'https:' || !url.hostname) return fail('to_path must be a valid https address');
  } else {
    return fail('to_path must start with / (a page on this site) or https://');
  }
  if (to === from) return fail('a page cannot redirect to itself');

  const status = Number(input.status ?? 301);
  if (status !== 301 && status !== 302) return fail('status must be 301 (permanent) or 302 (temporary)');

  return { ok: true, value: { from, to, status } };
}

/** The redirect for an exact path, if one exists. Trailing slashes and letter case are ignored. */
export async function findRedirect(db: D1Database, path: string): Promise<{ to: string; status: 301 | 302 } | null> {
  let key = path.toLowerCase();
  if (key.length > 1 && key.endsWith('/')) key = key.slice(0, -1);
  const row = await db
    .prepare('SELECT to_path, status_code FROM redirects WHERE from_path = ?')
    .bind(key)
    .first<{ to_path: string; status_code: number }>();
  if (!row) return null;
  return { to: row.to_path, status: row.status_code === 302 ? 302 : 301 };
}
