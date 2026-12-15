// Receipt numbers: a number is taken only together with its record, and a number whose PDF
// cannot be produced is kept as a void record rather than silently skipped.
import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb } from './helpers';
import { issueReceipt, type ReceiptInput } from '../src/documents/receipt';
import { insertNumberedDocument } from '../src/documents/numbering';

let db: ReturnType<typeof createTestDb>;
const input: ReceiptInput = {
  orderId: 'ord-1',
  donorName: 'Asha Verma',
  amountPaise: 50000,
  designation: 'general',
  paidAt: new Date('2026-12-14T10:00:00Z'),
  orgName: 'AAS',
  regNumber: 'TEST-REG-001',
  baseUrl: 'https://aas.example.org',
};
const env = (over: Record<string, unknown> = {}) => ({ DB: db, ORG_NAME: 'AAS', ...over }) as never;

beforeEach(() => {
  db = createTestDb();
});

describe('receipt numbers', () => {
  it('issues consecutive numbers when every receipt succeeds', async () => {
    const a = await issueReceipt(env(), input);
    const b = await issueReceipt(env(), { ...input, orderId: 'ord-2' });
    expect(a.number).toBe('AAS/2026-27/000001');
    expect(b.number).toBe('AAS/2026-27/000002');
  });

  it('keeps a number whose PDF cannot be stored as a void record, and does not reuse it', async () => {
    const failingStore = {
      get: async () => null,
      put: async () => {
        throw new Error('storage unavailable');
      },
    };
    await expect(issueReceipt(env({ DOCUMENTS: failingStore }), input)).rejects.toThrow('storage unavailable');

    const voided = db.raw.prepare(`SELECT number, status, revoked_reason FROM documents WHERE number = 'AAS/2026-27/000001'`).get() as {
      number: string;
      status: string;
      revoked_reason: string;
    };
    expect(voided.status).toBe('revoked');
    expect(voided.revoked_reason).toMatch(/^void:/);

    const next = await issueReceipt(env(), { ...input, orderId: 'ord-2' });
    expect(next.number).toBe('AAS/2026-27/000002');
  });

  it('uses no number when the record itself cannot be written', async () => {
    await issueReceipt(env(), input);
    // Reusing a verification code violates its unique constraint, so the insert fails.
    await expect(
      insertNumberedDocument(db, 'receipt:2026-27', '2026-27', {
        id: 'dup-1',
        type: 'receipt',
        subjectName: 'Someone',
        amountPaise: 100,
        language: 'en',
        verificationCode: (db.raw.prepare('SELECT verification_code FROM documents').get() as { verification_code: string }).verification_code,
        relatedType: 'donation_order',
        relatedId: 'ord-x',
        issuedAt: 0,
      }),
    ).rejects.toThrow();

    const counter = db.raw.prepare(`SELECT last_value FROM document_sequences WHERE series = 'receipt:2026-27'`).get() as { last_value: number };
    expect(counter.last_value).toBe(1);
    const next = await issueReceipt(env(), { ...input, orderId: 'ord-3' });
    expect(next.number).toBe('AAS/2026-27/000002');
  });
});
