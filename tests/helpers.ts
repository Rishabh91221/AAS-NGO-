// Test harness: runs the real SQL migrations in an in-memory SQLite database,
// exposing the same D1 methods the application uses (prepare/bind/run/first/all/batch).
// Triggers, CHECK constraints and foreign keys therefore behave as they do in D1.
import { createRequire } from 'node:module';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';

// Loaded through Node's own require: the bundler does not know the newer node:sqlite builtin.
const nodeRequire = createRequire(import.meta.url);
const { DatabaseSync } = nodeRequire('node:sqlite') as { DatabaseSync: new (path: string) => DatabaseSyncType };
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomToken, hashPassword } from '../src/lib/crypto';

const MIGRATIONS = join(process.cwd(), 'migrations');

type Bindable = string | number | null;

interface RunResult {
  meta: { changes: number };
  success: true;
  results: unknown[];
}

export function createTestDb(): D1Database & { raw: DatabaseSyncType } {
  const raw: DatabaseSyncType = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON');
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    raw.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
  }

  function stmt(sql: string, params: Bindable[]) {
    const api = {
      bind(...args: Bindable[]) {
        return stmt(sql, args);
      },
      __run(): RunResult {
        const info = raw.prepare(sql).run(...params);
        return { meta: { changes: Number(info.changes) }, success: true, results: [] };
      },
      async run(): Promise<RunResult> {
        return api.__run();
      },
      async first<T = unknown>(): Promise<T | null> {
        return (raw.prepare(sql).get(...params) as T | undefined) ?? null;
      },
      async all<T = unknown>() {
        return { results: raw.prepare(sql).all(...params) as T[], success: true, meta: {} };
      },
    };
    return api;
  }

  const db = {
    raw,
    prepare(sql: string) {
      return stmt(sql, []);
    },
    async batch(statements: { __run(): RunResult }[]) {
      raw.exec('BEGIN');
      try {
        const results = statements.map((s) => s.__run());
        raw.exec('COMMIT');
        return results;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
  };
  return db as unknown as D1Database & { raw: DatabaseSyncType };
}

/** In-memory KV with the subset of the API the application uses. */
export function createFakeKv(): KVNamespace {
  const store = new Map<string, string>();
  const kv = {
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
  return kv as unknown as KVNamespace;
}

export async function seedUser(
  db: D1Database,
  opts: { email: string; name: string; password: string; roles: string[] },
): Promise<string> {
  const id = randomToken(8);
  await db
    .prepare('INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, ?)')
    .bind(id, opts.email, opts.name, await hashPassword(opts.password))
    .run();
  for (const role of opts.roles) {
    await db.prepare('INSERT INTO user_roles (user_id, role) VALUES (?, ?)').bind(id, role).run();
  }
  return id;
}

/** Environment for the Worker, using development mode so Turnstile is bypassed locally. */
export function testEnv(db: D1Database, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    DB: db,
    KV: createFakeKv(),
    ASSETS: { fetch: async () => new Response('asset', { status: 404 }) },
    MEDIA: undefined,
    DOCUMENTS: undefined,
    ENVIRONMENT: 'development',
    TURNSTILE_BYPASS: 'true',
    PUBLIC_BASE_URL: 'https://aas.example.org',
    ORG_NAME: 'AAS',
    ORG_REG_NUMBER: 'TEST-REG-001',
    TURNSTILE_SITE_KEY: 'test-site-key',
    RAZORPAY_KEY_ID: 'rzp_test_key',
    RAZORPAY_KEY_SECRET: 'rzp_secret',
    RAZORPAY_WEBHOOK_SECRET: 'webhook-secret',
    MFA_ENCRYPTION_KEY: randomKey(),
    ...overrides,
  };
}

export function randomKey(): string {
  const buf = new Uint8Array(32);
  crypto.getRandomValues(buf);
  let s = '';
  for (const b of buf) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** An approved, accepting contact form, as an administrator would publish it. */
export function seedContactForm(db: D1Database & { raw: DatabaseSyncType }): string {
  const id = randomKey();
  db.raw
    .prepare(
      `INSERT INTO form_definitions (id, key, title, intro, fields_json, review_status, accepting)
       VALUES (?, 'contact', 'Contact us', 'Send us a message.', ?, 'approved', 1)`,
    )
    .run(
      id,
      JSON.stringify([
        { key: 'name', label: 'Name', kind: 'text', required: true },
        { key: 'email', label: 'Email', kind: 'email', required: true },
        { key: 'message', label: 'Message', kind: 'longtext', required: true },
      ]),
    );
  return id;
}
