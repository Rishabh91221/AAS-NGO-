import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../types';
import { timingSafeEqual } from '../lib/crypto';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Rejects state-changing requests unless the X-CSRF-Token header matches the
 * token stored with the session. Must run after requireSession.
 */
export const requireCsrf: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (SAFE_METHODS.has(c.req.method)) return next();
  const sent = c.req.header('X-CSRF-Token') ?? '';
  const expected = c.get('csrfToken') ?? '';
  if (!sent || !expected || !timingSafeEqual(sent, expected)) {
    return c.json({ error: 'csrf_failed' }, 403);
  }
  await next();
};
