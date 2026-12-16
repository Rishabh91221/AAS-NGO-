import { describe, expect, it } from 'vitest';
import { RateLimitDO } from '../src/security/rate-limit-do';
import { rateLimit } from '../src/security/ratelimit';
import { createFakeKv, createFakeRateLimitNamespace } from './helpers';

describe('SQLite-backed rate limiter', () => {
  it('serializes fixed-window limits per hashed scope and identifier', async () => {
    const env = {
      KV: createFakeKv(),
      ENVIRONMENT: 'production',
      RATE_LIMITER: createFakeRateLimitNamespace(),
    };
    const start = 1_700_000_000_000;

    expect(await rateLimit(env, 'login', 'client-a', 2, 60, start)).toMatchObject({ allowed: true, remaining: 1 });
    expect(await rateLimit(env, 'login', 'client-a', 2, 60, start + 1_000)).toMatchObject({ allowed: true, remaining: 0 });
    expect(await rateLimit(env, 'login', 'client-a', 2, 60, start + 2_000)).toMatchObject({ allowed: false, remaining: 0 });
    expect((await rateLimit(env, 'login', 'client-b', 2, 60, start + 2_000)).allowed).toBe(true);
    expect((await rateLimit(env, 'donate', 'client-a', 2, 60, start + 2_000)).allowed).toBe(true);
    expect((await rateLimit(env, 'login', 'client-a', 2, 60, start + 60_000)).allowed).toBe(true);
  });

  it('does not allow concurrent requests to exceed the limit', async () => {
    const env = {
      KV: createFakeKv(),
      ENVIRONMENT: 'production',
      RATE_LIMITER: createFakeRateLimitNamespace(),
    };
    const results = await Promise.all(
      Array.from({ length: 10 }, () => rateLimit(env, 'login', 'same-client', 3, 60, 1_700_000_000_000)),
    );
    expect(results.filter((result) => result.allowed)).toHaveLength(3);
    expect(results.filter((result) => !result.allowed)).toHaveLength(7);
  });

  it('fails explicitly instead of falling back to eventually consistent KV in staging or production', async () => {
    await expect(rateLimit({ KV: createFakeKv(), ENVIRONMENT: 'production', RATE_LIMITER: undefined }, 'login', 'client-a', 2, 60))
      .rejects.toThrow('RATE_LIMITER is required');
  });

  it('removes expired counters while processing later requests', async () => {
    const counters = new Map<string, { window_start: number; expires_at_ms: number; count: number }>();
    const sql = {
      exec: <T extends Record<string, SqlStorageValue> = Record<string, SqlStorageValue>>(
        query: string,
        ...bindings: SqlStorageValue[]
      ) => {
        const normalized = query.replace(/\s+/g, ' ').trim().toLowerCase();
        let rows: T[] = [];
        if (normalized.startsWith('delete from rate_limits')) {
          for (const [key, counter] of counters) {
            if (counter.expires_at_ms <= Number(bindings[0])) counters.delete(key);
          }
        } else if (normalized.startsWith('select window_start')) {
          const current = counters.get(String(bindings[0]));
          rows = current ? [current as unknown as T] : [];
        } else if (normalized.startsWith('insert into rate_limits')) {
          counters.set(String(bindings[0]), {
            window_start: Number(bindings[1]),
            expires_at_ms: Number(bindings[2]),
            count: Number(bindings[3]),
          });
        }
        return { toArray: () => rows } as unknown as SqlStorageCursor<T>;
      },
    };
    const state = {
      storage: {
        sql,
        transactionSync: <T,>(callback: () => T) => callback(),
      },
    } as unknown as DurableObjectState;
    const limiter = new RateLimitDO(state);
    const check = (key: string, nowMs: number) => limiter.fetch(new Request('https://rate-limit.internal/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, limit: 1, windowSeconds: 60, nowMs }),
    }));

    await check('a'.repeat(64), 120_000);
    expect(counters.size).toBe(1);
    await check('b'.repeat(64), 180_000);
    expect(counters.size).toBe(1);
  });
});
