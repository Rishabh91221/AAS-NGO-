// A preview link works once. A second view, including a refresh, sees the expired page.
import { describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv } from './helpers';
import { randomToken, sha256Hex } from '../src/lib/crypto';

describe('preview links are single use', () => {
  it('serves the first view and refuses the second', async () => {
    const db = createTestDb();
    const env = testEnv(db);
    await seedUser(db, { email: 'issuer@aas.test', name: 'Issuer', password: 'a-long-test-passphrase-1', roles: ['editor'] });
    const issuerId = (db.raw.prepare("SELECT id FROM users WHERE email = 'issuer@aas.test'").get() as { id: string }).id;
    const pageId = (db.raw.prepare('SELECT id FROM pages LIMIT 1').get() as { id: string }).id;
    const raw = randomToken(24);
    const now = Math.floor(Date.now() / 1000);
    db.raw
      .prepare(
        `INSERT INTO preview_tokens (id, token_hash, entity_type, entity_id, locale, viewport, issued_by, expires_at)
         VALUES (?, ?, 'page', ?, 'en', 'desktop', ?, ?)`,
      )
      .run(randomToken(8), await sha256Hex(raw), pageId, issuerId, now + 900);

    const first = await app.request(`/preview/${raw}`, {}, env as never);
    expect(first.status).toBe(200);
    const second = await app.request(`/preview/${raw}`, {}, env as never);
    expect(second.status).toBe(410);
  });
});
