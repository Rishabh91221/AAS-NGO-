import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb } from './helpers';
import { backoffSeconds, dispatchOutbox, enqueueEvent, MAX_ATTEMPTS } from '../src/events/outbox';
import { bumpMetric, metricTotals } from '../src/analytics/metrics';

// Events are stamped by the database clock, so the test clock must start from the real time.
const T0 = Math.floor(Date.now() / 1000) + 10;
let db: ReturnType<typeof createTestDb>;
beforeEach(() => {
  db = createTestDb();
});

const eventRow = (id: string) =>
  db.raw.prepare('SELECT status, attempts, last_error FROM event_outbox WHERE id = ?').get(id) as
    | { status: string; attempts: number; last_error: string | null }
    | undefined;

describe('event outbox', () => {
  it('delivers an event once and marks it sent', async () => {
    await enqueueEvent(db, 'test.ping', { n: 1 });
    const seen: unknown[] = [];
    const result = await dispatchOutbox(db, { 'test.ping': async (p) => void seen.push(p) }, T0);
    expect(result.sent).toBe(1);
    expect(seen).toEqual([{ n: 1 }]);
    const again = await dispatchOutbox(db, { 'test.ping': async (p) => void seen.push(p) }, 2_000_000);
    expect(again.sent).toBe(0);
    expect(seen).toHaveLength(1);
  });

  it('retries a failing handler with backoff, then gives up after the maximum attempts', async () => {
    await enqueueEvent(db, 'test.fail', {});
    const row = db.raw.prepare("SELECT id FROM event_outbox WHERE event_type = 'test.fail'").get() as { id: string };
    const boom = { 'test.fail': async () => { throw new Error('provider down'); } };
    let now = T0;
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await dispatchOutbox(db, boom, now);
      now += 7 * 24 * 60 * 60; // far enough that the backoff has always passed
    }
    const final = eventRow(row.id)!;
    expect(final.status).toBe('failed');
    expect(final.attempts).toBe(MAX_ATTEMPTS);
    expect(final.last_error).toContain('provider down');
  });

  it('waits before retrying', async () => {
    await enqueueEvent(db, 'test.wait', {});
    const row = db.raw.prepare("SELECT id FROM event_outbox WHERE event_type = 'test.wait'").get() as { id: string };
    await dispatchOutbox(db, { 'test.wait': async () => { throw new Error('x'); } }, T0);
    const retry = await dispatchOutbox(db, { 'test.wait': async () => {} }, T0 + 1);
    expect(retry.sent).toBe(0);
    expect(eventRow(row.id)!.status).toBe('pending');
  });

  it('caps the backoff at six hours', () => {
    expect(backoffSeconds(1)).toBe(120);
    expect(backoffSeconds(30)).toBe(6 * 60 * 60);
  });
});

describe('analytics', () => {
  it('adds up daily counts per metric', async () => {
    const now = new Date('2026-12-10T10:00:00Z');
    await bumpMetric(db, 'donations.paid', now);
    await bumpMetric(db, 'donations.paid', now);
    await bumpMetric(db, 'contact.received', now);
    const totals = await metricTotals(db, ['donations.paid', 'contact.received', 'membership.applied'], 30, new Date('2026-12-14T00:00:00Z'));
    expect(totals).toEqual({ 'donations.paid': 2, 'contact.received': 1, 'membership.applied': 0 });
  });

  it('ignores counts older than the window', async () => {
    await bumpMetric(db, 'donations.paid', new Date('2026-01-01T00:00:00Z'));
    const totals = await metricTotals(db, ['donations.paid'], 30, new Date('2026-12-14T00:00:00Z'));
    expect(totals['donations.paid']).toBe(0);
  });

  it('returns nothing for metrics the caller may not see', async () => {
    expect(await metricTotals(db, [], 30)).toEqual({});
  });
});
