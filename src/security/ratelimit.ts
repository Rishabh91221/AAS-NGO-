// Fixed-window rate limiter backed by Workers KV.
// KV is eventually consistent, so this is a brake on abuse, not an exact counter.
// For strict per-second limits, move the counter to a Durable Object.

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export async function rateLimit(
  kv: KVNamespace,
  scope: string,
  identifier: string,
  limit: number,
  windowSeconds: number,
  nowMs: number = Date.now(),
): Promise<RateLimitResult> {
  const windowStart = Math.floor(nowMs / 1000 / windowSeconds);
  const key = `rl:${scope}:${identifier}:${windowStart}`;
  const current = Number((await kv.get(key)) ?? '0');
  const retryAfterSeconds = (windowStart + 1) * windowSeconds - Math.floor(nowMs / 1000);

  if (current >= limit) {
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }
  // expirationTtl must be at least 60 seconds in KV.
  await kv.put(key, String(current + 1), { expirationTtl: Math.max(60, windowSeconds * 2) });
  return { allowed: true, remaining: limit - current - 1, retryAfterSeconds };
}

export function clientIp(req: Request): string {
  return req.headers.get('CF-Connecting-IP') ?? 'unknown';
}
