// Letters and certificates issued after approval. Every page is generated from the approved request.
import type { Env } from '../types';
import { MUTED, PageWriter, openDocument } from './pdf-helpers';

export const DOCUMENT_TITLES: Record<string, string> = {
  letter: 'LETTER',
  appreciation: 'CERTIFICATE OF APPRECIATION',
  membership: 'MEMBERSHIP CERTIFICATE',
  volunteer_certificate: 'VOLUNTEER CERTIFICATE',
};

export interface LetterInput {
  type: string;
  /** Overrides the title for documents such as donor statements. */
  title?: string;
  number: string;
  verificationCode: string;
  subjectName: string;
  body: string;
  issuedAt: Date;
  orgName: string;
  regNumber: string;
  baseUrl: string;
}

export async function buildLetterPdf(env: Env, input: LetterInput): Promise<Uint8Array> {
  const doc = await openDocument(env);
  const w = new PageWriter(doc, 790);
  w.text(input.orgName, { size: 18, bold: true, gap: 4 });
  w.text(`Registration: ${input.regNumber}`, { size: 9, color: MUTED, gap: 26 });
  w.text(input.title ?? DOCUMENT_TITLES[input.type] ?? 'DOCUMENT', { size: 14, bold: true, gap: 10 });
  w.text(`Number: ${input.number}`, { size: 10, color: MUTED });
  w.text(`Date: ${input.issuedAt.toISOString().slice(0, 10)}`, { size: 10, color: MUTED, gap: 24 });
  w.text(`To: ${input.subjectName}`, { size: 12, bold: true, gap: 16 });
  w.text(input.body || '', { size: 11, gap: 28 });
  w.text(`Issued by ${input.orgName}`, { size: 10, color: MUTED });

  const verifyUrl = `${input.baseUrl.replace(/\/$/, '')}/verify/${input.verificationCode}`;
  w.verificationQr(verifyUrl, 'Scan to verify');
  w.text(`Verify at: ${verifyUrl}`, { size: 8, color: MUTED });
  return doc.pdf.save();
}
