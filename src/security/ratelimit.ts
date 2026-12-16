import { sha256Hex } from '../lib/crypto';
import type { Env } from '../types';

// Production requests use a strongly consistent Durable Object counter. KV remains a
// development-only fallback because its eventual consistency cannot enforce a strict limit.

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export async function rateLimit(
  env: Pick<Env, 'KV' | 'ENVIRONMENT' | 'RATE_LIMITER'>,
  scope: string,
  identifier: string,
  limit: number,
  windowSeconds: number,
  nowMs: number = Date.now(),
): Promise<RateLimitResult> {
  if (env.RATE_LIMITER) {
    const key = await sha256Hex(`${scope}\u0000${identifier}`);
    const id = env.RATE_LIMITER.idFromName(`rate-limit-shard-${key[0]}`);
    const response = await env.RATE_LIMITER.get(id).fetch('https://rate-limit.internal/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, limit, windowSeconds, nowMs }),
    });
    if (!response.ok) throw new Error(`Rate limiter returned HTTP ${response.status}`);
    const result = await response.json() as RateLimitResult;
    if (
      typeof result.allowed !== 'boolean' ||
      !Number.isSafeInteger(result.remaining) ||
      !Number.isSafeInteger(result.retryAfterSeconds)
    ) {
      throw new Error('Rate limiter returned an invalid response');
    }
    return result;
  }
  if (env.ENVIRONMENT !== 'development') throw new Error('RATE_LIMITER is required outside development');

  const kv = env.KV;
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
