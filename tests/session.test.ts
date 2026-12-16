import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSession, resolveSession } from '../src/security/session';
import { createTestDb, seedUser } from './helpers';

afterEach(() => {
  vi.useRealTimers();
});

describe('session activity writes', () => {
  it('refreshes last_seen_at no more than once per minute', async () => {
    const start = new Date('2026-12-15T12:00:00Z');
    vi.useFakeTimers();
    vi.setSystemTime(start);

    const db = createTestDb();
    const userId = await seedUser(db, {
      email: 'session@aas.test',
      name: 'Session user',
      password: 'a-long-test-passphrase-1',
      roles: ['editor'],
    });
    const session = await createSession(db, userId);
    const initial = db.raw.prepare('SELECT last_seen_at FROM sessions WHERE user_id = ?').get(userId) as { last_seen_at: number };

    vi.setSystemTime(new Date(start.getTime() + 30_000));
    expect(await resolveSession(db, session.token)).not.toBeNull();
    const afterThirtySeconds = db.raw.prepare('SELECT last_seen_at FROM sessions WHERE user_id = ?').get(userId) as { last_seen_at: number };
    expect(afterThirtySeconds.last_seen_at).toBe(initial.last_seen_at);

    vi.setSystemTime(new Date(start.getTime() + 60_000));
    expect(await resolveSession(db, session.token)).not.toBeNull();
    const afterOneMinute = db.raw.prepare('SELECT last_seen_at FROM sessions WHERE user_id = ?').get(userId) as { last_seen_at: number };
    expect(afterOneMinute.last_seen_at).toBe(initial.last_seen_at + 60);
  });
});
