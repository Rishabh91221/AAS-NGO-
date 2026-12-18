// Editing and removing content fields. The key and kind are fixed; entries are checked against the current fields.
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv } from './helpers';
import { base32Decode, hotp } from '../src/security/totp';

const PASSWORD = 'a-long-test-passphrase-1';
let db: ReturnType<typeof createTestDb>;
let env: Record<string, unknown>;
beforeEach(async () => {
  db = createTestDb();
  env = testEnv(db);
  await seedUser(db, { email: 'editor@aas.test', name: 'Editor', password: PASSWORD, roles: ['editor'] });
});

const req = (path: string, init: RequestInit = {}) => app.request(path, init, env as never);
const send = (method: string, path: string, body: unknown, headers: Record<string, string>) =>
  req(path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

async function editor() {
  const res = await send('POST', '/api/auth/login', { email: 'editor@aas.test', password: PASSWORD, turnstileToken: 'x' }, {});
  return { Cookie: (res.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '', 'X-CSRF-Token': ((await res.json()) as { csrfToken: string }).csrfToken };
}

async function typeWithFields() {
  const h = await editor();
  const type = (await (await send('POST', '/api/content/types', { key: 'news', label: 'News' }, h)).json()) as { id: string };
  const summary = (await (await send('POST', `/api/content/types/${type.id}/fields`, { key: 'summary', label: 'Summary', kind: 'text', required: false }, h)).json()) as { id: string };
  const kind = (await (await send('POST', `/api/content/types/${type.id}/fields`, { key: 'kind', label: 'Kind', kind: 'select', options: ['update', 'event'] }, h)).json()) as { id: string };
  return { h, typeId: type.id, summaryId: summary.id, kindId: kind.id };
}

describe('editing a field', () => {
  it('changes the label, required flag and choices, but not the key or kind', async () => {
    const { h, typeId, kindId } = await typeWithFields();
    const res = await send('PUT', `/api/content/types/${typeId}/fields/${kindId}`, { label: 'Type of news', required: true, options: ['update', 'event', 'appeal'] }, h);
    expect(res.status).toBe(200);
    const row = db.raw.prepare('SELECT label, required, options_json, key, kind FROM content_fields WHERE id = ?').get(kindId) as Record<string, unknown>;
    expect(row).toMatchObject({ label: 'Type of news', required: 1, key: 'kind', kind: 'select' });
    expect(JSON.parse(String(row['options_json']))).toEqual(['update', 'event', 'appeal']);
  });

  it('refuses an empty choice list for a select field', async () => {
    const { h, typeId, kindId } = await typeWithFields();
    const res = await send('PUT', `/api/content/types/${typeId}/fields/${kindId}`, { label: 'Kind', options: [] }, h);
    expect(res.status).toBe(400);
  });

  it('applies a new required flag to the next save of an entry', async () => {
    const { h, typeId, summaryId } = await typeWithFields();
    const entry = (await (await send('POST', '/api/content/entries', { type: 'news', slug: 'one', title: 'One', data: { kind: 'update' } }, h)).json()) as { id: string };
    expect(entry.id).toBeTruthy();
    await send('PUT', `/api/content/types/${typeId}/fields/${summaryId}`, { label: 'Summary', required: true }, h);
    const refused = await send('PUT', `/api/content/entries/${entry.id}`, { type: 'news', slug: 'one', title: 'One', data: { kind: 'update' } }, h);
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toBe('missing_summary');
  });
});

describe('removing a field', () => {
  it('removes the field, and an entry saved afterwards drops its value', async () => {
    const { h, typeId, summaryId, kindId } = await typeWithFields();
    const entry = (await (await send('POST', '/api/content/entries', { type: 'news', slug: 'two', title: 'Two', data: { summary: 'Old text', kind: 'event' } }, h)).json()) as { id: string };
    expect((await req(`/api/content/types/${typeId}/fields/${summaryId}`, { method: 'DELETE', headers: h })).status).toBe(200);

    const types = (await (await req('/api/content/types', { headers: h })).json()) as { types: { fields: { key: string }[] }[] };
    expect(types.types[0]!.fields.map((f) => f.key)).toEqual(['kind']);

    expect((await send('PUT', `/api/content/entries/${entry.id}`, { type: 'news', slug: 'two', title: 'Two', data: { summary: 'Old text', kind: 'event' } }, h)).status).toBe(200);
    const stored = db.raw.prepare('SELECT data_json FROM content_entries WHERE id = ?').get(entry.id) as { data_json: string };
    expect(JSON.parse(stored.data_json)).toEqual({ kind: 'event' });
    expect(kindId).toBeTruthy();
  });

  it('returns not found for a field of another type', async () => {
    const { h, summaryId } = await typeWithFields();
    const other = (await (await send('POST', '/api/content/types', { key: 'events', label: 'Events' }, h)).json()) as { id: string };
    expect((await req(`/api/content/types/${other.id}/fields/${summaryId}`, { method: 'DELETE', headers: h })).status).toBe(404);
  });
});
