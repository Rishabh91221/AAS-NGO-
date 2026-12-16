// Access control on every route that names a permission. Reads the route table in docs/API.md, which is generated
// from the code (regenerate it after adding routes). A signed-in user with no roles must be refused everywhere,
// and an anonymous request must never get a success response.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv } from './helpers';

const PASSWORD = 'a-long-test-passphrase-1';
let env: Record<string, unknown>;
const req = (path: string, init: RequestInit = {}) => app.request(path, init, env as never);

interface Route { method: string; path: string; permission: string | null }
const routes: Route[] = readFileSync('docs/API.md', 'utf8')
  .split('\n')
  .filter((l) => /^\| (GET|POST|PUT|PATCH|DELETE) \|/.test(l))
  .map((l) => {
    const [, method = '', path = '', permission = ''] = l.split('|').map((s) => s.trim());
    // "Public..." rows are open by design; they are not permission-guarded.
    return { method, path, permission: permission === '—' || !permission || /^public/i.test(permission) ? null : permission };
  });

// Stand-in values for route parameters. Permission checks run before any lookup, so the value is never used.
const concrete = (p: string) => p.replace(/:[A-Za-z]+/g, 'probe-id');

beforeAll(async () => {
  const db = createTestDb();
  env = testEnv(db);
  await seedUser(db, { email: 'noroles@aas.test', name: 'No roles', password: PASSWORD, roles: [] });
});

describe('access control on permission-guarded routes', () => {
  const guarded = routes.filter((r) => r.permission && r.path.startsWith('/api/'));

  it('the route table was read', () => {
    expect(guarded.length).toBeGreaterThan(50);
  });

  it('refuses anonymous requests to every guarded route', async () => {
    const leaks: string[] = [];
    for (const r of guarded) {
      const res = await req(concrete(r.path), { method: r.method, headers: { 'Content-Type': 'application/json' }, body: r.method === 'GET' ? undefined : '{}' });
      if (res.status < 400 || res.status >= 500) leaks.push(`${r.method} ${r.path} -> ${res.status}`);
    }
    expect(leaks).toEqual([]);
  });

  it('refuses a signed-in user with no roles on every guarded route', async () => {
    const login = await req('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'noroles@aas.test', password: PASSWORD, turnstileToken: 'x' }),
    });
    const cookie = (login.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
    const me = await req('/api/auth/me', { headers: { Cookie: cookie } });
    const csrf = ((await me.json()) as { csrfToken?: string }).csrfToken ?? '';
    const auth = { Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' };

    const leaks: string[] = [];
    for (const r of guarded) {
      const res = await req(concrete(r.path), { method: r.method, headers: auth, body: r.method === 'GET' ? undefined : '{}' });
      if (res.status !== 403) leaks.push(`${r.method} ${r.path} -> ${res.status}`);
    }
    expect(leaks).toEqual([]);
  });
});
