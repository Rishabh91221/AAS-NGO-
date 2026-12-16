interface RateLimitInput {
  key?: unknown;
  limit?: unknown;
  windowSeconds?: unknown;
  nowMs?: unknown;
}

interface Counter {
  [key: string]: SqlStorageValue;
  window_start: number;
  expires_at_ms: number;
  count: number;
}

export class RateLimitDO {
  constructor(private readonly state: DurableObjectState) {
    this.state.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS rate_limits (
        key TEXT PRIMARY KEY,
        window_start INTEGER NOT NULL,
        expires_at_ms INTEGER NOT NULL,
        count INTEGER NOT NULL
      )
    `);
    this.state.storage.sql.exec('CREATE INDEX IF NOT EXISTS rate_limits_expiry ON rate_limits (expires_at_ms)');
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/check') {
      return Response.json({ error: 'not_found' }, { status: 404 });
    }

    const body = await request.json<RateLimitInput>().catch(() => null);
    if (!body) return Response.json({ error: 'invalid_limit' }, { status: 400 });

    const { key, limit, windowSeconds, nowMs } = body;
    if (
      typeof key !== 'string' ||
      !/^[a-f0-9]{64}$/.test(key) ||
      typeof limit !== 'number' ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      typeof windowSeconds !== 'number' ||
      !Number.isSafeInteger(windowSeconds) ||
      windowSeconds < 1 ||
      windowSeconds > 86_400 ||
      typeof nowMs !== 'number' ||
      !Number.isSafeInteger(nowMs) ||
      nowMs < 0
    ) {
      return Response.json({ error: 'invalid_limit' }, { status: 400 });
    }

    const nowSeconds = Math.floor(nowMs / 1000);
    const windowStart = Math.floor(nowSeconds / windowSeconds);
    const expiresAt = (windowStart + 1) * windowSeconds * 1000;
    const retryAfterSeconds = (windowStart + 1) * windowSeconds - nowSeconds;
    const result = this.state.storage.transactionSync(() => {
      this.state.storage.sql.exec('DELETE FROM rate_limits WHERE expires_at_ms <= ?', nowMs);
      const current = this.state.storage.sql
        .exec<Counter>('SELECT window_start, expires_at_ms, count FROM rate_limits WHERE key = ?', key)
        .toArray()[0];
      const count = current?.window_start === windowStart ? current.count : 0;
      if (count >= limit) return { allowed: false, remaining: 0, retryAfterSeconds };

      this.state.storage.sql.exec(
        `INSERT INTO rate_limits (key, window_start, expires_at_ms, count)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           window_start = excluded.window_start,
           expires_at_ms = excluded.expires_at_ms,
           count = excluded.count`,
        key,
        windowStart,
        expiresAt,
        count + 1,
      );
      return { allowed: true, remaining: limit - count - 1, retryAfterSeconds };
    });

    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  }
}
