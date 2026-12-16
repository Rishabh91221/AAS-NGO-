// Donation reconciliation: every paid donation should match one journal entry of the same amount and one receipt.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/index';
import { createTestDb, seedUser, testEnv } from './helpers';
import { postJournal } from '../src/accounting/journal';
import { classifyDonation } from '../src/api/accounting';

const PASSWORD = 'a-long-test-passphrase-1';
let db: ReturnType<typeof createTestDb>;
let env: Record<string, unknown>;
const req = (path: string, init: RequestInit = {}) => app.request(path, init, env as never);
const jsonReq = (path: string, body: unknown, auth: Record<string, string> = {}) =>
  req(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body) });

async function plainSession(email: string) {
  const login = await jsonReq('/api/auth/login', { email, password: PASSWORD, turnstileToken: 'x' });
  const cookie = (login.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
  const me = await req('/api/auth/me', { headers: { Cookie: cookie } });
  const { csrfToken } = (await me.json()) as { csrfToken: string };
  return { Cookie: cookie, 'X-CSRF-Token': csrfToken };
}

async function addOrder(id: string, amount: number, status: string) {
  await db
    .prepare(`INSERT INTO donation_orders (id, amount_paise, status, paid_at) VALUES (?, ?, ?, ?)`)
    .bind(id, amount, status, status === 'paid' ? 1 : null)
    .run();
}

async function book(orderId: string, amount: number) {
  await postJournal(db, {
    date: '2026-12-01',
    description: `Donation received (order ${orderId})`,
    sourceType: 'donation_order',
    sourceId: orderId,
    lines: [
      { account: '1020', debitPaise: amount },
      { account: '4000', creditPaise: amount },
    ],
  });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
  db = createTestDb();
  env = testEnv(db);
  await seedUser(db, { email: 'finance@aas.test', name: 'Finance', password: PASSWORD, roles: ['finance'] });
});

describe('donation reconciliation', () => {
  it('classifies each case correctly', () => {
    const base = { id: 'x', amount_paise: 10000, status: 'paid', paid_at: 1, journal_count: 1, journal_paise: 10000, receipt_count: 1 };
    expect(classifyDonation(base)).toBe('ok');
    expect(classifyDonation({ ...base, journal_count: 0, journal_paise: 0 })).toBe('not_booked');
    expect(classifyDonation({ ...base, journal_paise: 9000 })).toBe('amount_mismatch');
    expect(classifyDonation({ ...base, journal_count: 2 })).toBe('booked_twice');
    expect(classifyDonation({ ...base, receipt_count: 0 })).toBe('no_receipt');
    expect(classifyDonation({ ...base, receipt_count: 2 })).toBe('receipt_twice');
    expect(classifyDonation({ ...base, status: 'failed' })).toBe('booked_but_not_paid');
  });

  it('lists the exceptions from the books, and counts the clean donations', async () => {
    await addOrder('clean', 50000, 'paid');
    await book('clean', 50000);
    await addOrder('unbooked', 20000, 'paid');
    await addOrder('wrong-amount', 30000, 'paid');
    await book('wrong-amount', 25000);

    const auth = await plainSession('finance@aas.test');
    const res = await req('/api/accounting/reconciliation', { headers: auth });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      checked: number;
      counts: Record<string, number>;
      exceptions: { id: string; kind: string }[];
    };

    expect(body.checked).toBe(3);
    expect(body.counts.ok).toBe(0); // no receipts were issued in this test, so the clean one lacks one
    expect(body.exceptions.map((e) => `${e.id}:${e.kind}`).sort()).toEqual(
      ['clean:no_receipt', 'unbooked:not_booked', 'wrong-amount:amount_mismatch'].sort(),
    );
  });
});
