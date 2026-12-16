import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret } from '../src/lib/vault';
import { verifyTurnstile } from '../src/security/turnstile';
import { rateLimit } from '../src/security/ratelimit';
import { scanFile } from '../src/security/scan';
import { randomKey, createFakeKv } from './helpers';
import type { Env } from '../src/types';

describe('vault (AES-GCM)', () => {
  it('round-trips a secret and fails on tampering', async () => {
    const key = randomKey();
    const plain = new TextEncoder().encode('mfa-secret-bytes');
    const sealed = await encryptSecret(key, plain);
    expect(new TextDecoder().decode(await decryptSecret(key, sealed))).toBe('mfa-secret-bytes');

    const tampered = sealed.slice(0, -2) + (sealed.endsWith('AA') ? 'BB' : 'AA');
    await expect(decryptSecret(key, tampered)).rejects.toThrow();
  });

  it('refuses a key of the wrong length', async () => {
    await expect(encryptSecret(btoa('short'), new Uint8Array(4))).rejects.toThrow('32 bytes');
  });
});

describe('Turnstile', () => {
  const base = { DB: null, ENVIRONMENT: 'production' } as unknown as Env;

  it('fails closed in production when no secret is configured', async () => {
    const r = await verifyTurnstile({ ...base, TURNSTILE_SECRET_KEY: undefined }, 'token', null);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('not_configured');
  });

  it('ignores the bypass flag outside development', async () => {
    const r = await verifyTurnstile({ ...base, TURNSTILE_BYPASS: 'true', TURNSTILE_SECRET_KEY: undefined }, null, null);
    expect(r.ok).toBe(false);
  });

  it('accepts a token that Cloudflare confirms, and sends the secret and IP', async () => {
    let sent: FormData | undefined;
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      sent = init.body as FormData;
      return new Response(JSON.stringify({ success: true }));
    }) as unknown as typeof fetch;
    const r = await verifyTurnstile(
      { ...base, TURNSTILE_SECRET_KEY: 'secret' } as Env,
      'tok-123',
      '203.0.113.7',
      fakeFetch,
    );
    expect(r.ok).toBe(true);
    expect(sent?.get('secret')).toBe('secret');
    expect(sent?.get('response')).toBe('tok-123');
    expect(sent?.get('remoteip')).toBe('203.0.113.7');
  });

  it('rejects a token Cloudflare refuses, and treats a network failure as a refusal', async () => {
    const refuse = (async () => new Response(JSON.stringify({ success: false }))) as unknown as typeof fetch;
    const down = (async () => {
      throw new Error('network');
    }) as unknown as typeof fetch;
    const env = { ...base, TURNSTILE_SECRET_KEY: 'secret' } as Env;
    expect((await verifyTurnstile(env, 'x', null, refuse)).ok).toBe(false);
    expect((await verifyTurnstile(env, 'x', null, down)).reason).toBe('unreachable');
  });

  it('requires a token', async () => {
    const env = { ...base, TURNSTILE_SECRET_KEY: 'secret' } as Env;
    expect((await verifyTurnstile(env, '', null)).reason).toBe('missing_token');
  });
});

describe('rate limiting', () => {
  it('allows up to the limit in a window, then blocks', async () => {
    const kv = createFakeKv();
    const env = { KV: kv, ENVIRONMENT: 'development' };
    const now = 1_700_000_000_000;
    const results = [];
    for (let i = 0; i < 4; i++) results.push((await rateLimit(env, 'login', '198.51.100.1', 3, 900, now)).allowed);
    expect(results).toEqual([true, true, true, false]);
  });

  it('keeps separate counters per client and per scope', async () => {
    const kv = createFakeKv();
    const env = { KV: kv, ENVIRONMENT: 'development' };
    const now = 1_700_000_000_000;
    for (let i = 0; i < 3; i++) await rateLimit(env, 'login', 'a', 3, 900, now);
    expect((await rateLimit(env, 'login', 'a', 3, 900, now)).allowed).toBe(false);
    expect((await rateLimit(env, 'login', 'b', 3, 900, now)).allowed).toBe(true);
    expect((await rateLimit(env, 'donate', 'a', 3, 900, now)).allowed).toBe(true);
  });
});

describe('malware scanning client', () => {
  it('refuses missing or unsafe scanner endpoints without making a request', async () => {
    let requests = 0;
    const fetchImpl: typeof fetch = async () => {
      requests++;
      return new Response(JSON.stringify({ status: 'clean' }));
    };

    for (const SCANNER_URL of [undefined, 'http://scanner.example.org/scan', 'https://user:pass@scanner.example.org/scan', 'https://scanner.local/scan']) {
      const result = await scanFile(
        { SCANNER_URL, SCANNER_TOKEN: 'scanner-token' },
        Uint8Array.of(1),
        'file.pdf',
        'application/pdf',
        fetchImpl,
      );
      expect(result.status).toBe('unavailable');
    }

    expect(requests).toBe(0);
  });

  it('authenticates to the configured scanner and accepts only its clean response', async () => {
    let authorization: string | null = null;
    const cleanFetch: typeof fetch = async (_input, init) => {
      authorization = new Headers(init?.headers).get('Authorization');
      return new Response(JSON.stringify({ status: 'clean' }), { status: 200 });
    };
    const env = { SCANNER_URL: 'https://scanner.example.org/scan', SCANNER_TOKEN: 'scanner-token' };

    expect(await scanFile(env, Uint8Array.of(1), 'file.pdf', 'application/pdf', cleanFetch)).toEqual({ status: 'clean' });
    expect(authorization).toBe('Bearer scanner-token');

    const unexpectedFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ status: 'unknown' }), { status: 200 });
    expect((await scanFile(env, Uint8Array.of(1), 'file.pdf', 'application/pdf', unexpectedFetch)).status).toBe('unavailable');
  });
});
