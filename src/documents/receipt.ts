// Issues a donation receipt: number, verification code, PDF in private storage.
// Stored PDFs are private: the Worker streams them only to authorised requests.
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import QRCode from 'qrcode';
import type { Env } from '../types';
import { randomToken } from '../lib/crypto';
import { financialYear, insertNumberedDocument, voidDocument } from './numbering';

export interface ReceiptInput {
  orderId: string;
  donorName: string;
  amountPaise: number;
  designation: string;
  paidAt: Date;
  orgName: string;
  regNumber: string;
  baseUrl: string;
}

export interface IssuedDocument {
  id: string;
  number: string;
  verificationCode: string;
  storageKey: string | null;
  pdf: Uint8Array;
}

/** Private R2 key for the Devanagari font. Upload once: see README (fonts). */
export const RECEIPT_FONT_KEY = 'fonts/NotoSansDevanagari-Regular.ttf';
let cachedFont: ArrayBuffer | null = null;

/** Loads the Devanagari font from private storage, if it has been uploaded. Null means fall back to Helvetica. */
export async function loadReceiptFont(env: Env): Promise<ArrayBuffer | null> {
  if (cachedFont) return cachedFont;
  if (!env.DOCUMENTS) return null;
  const obj = await env.DOCUMENTS.get(RECEIPT_FONT_KEY);
  if (!obj) return null;
  cachedFont = await obj.arrayBuffer();
  return cachedFont;
}

/** Keeps the characters Helvetica (standard PDF font) can draw. Unicode names need an embedded font. */
export function asciiSafe(text: string): string {
  return text.normalize('NFKD').replace(/[^\x20-\x7e]/g, '?');
}

export function formatInr(paise: number): string {
  const rupees = (paise / 100).toFixed(2);
  const [whole, frac] = rupees.split('.');
  // Indian digit grouping: last three digits, then groups of two.
  const last3 = (whole ?? '').slice(-3);
  const rest = (whole ?? '').slice(0, -3);
  const grouped = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3;
  return `Rs. ${grouped}.${frac}`;
}

export async function issueReceipt(env: Env, input: ReceiptInput): Promise<IssuedDocument> {
  const fy = financialYear(input.paidAt);
  const id = randomToken(12);
  const verificationCode = randomToken(9);
  // The number and the record are written together, so a failed insert uses no number.
  const number = await insertNumberedDocument(env.DB, `receipt:${fy}`, fy, {
    id,
    type: 'receipt',
    subjectName: input.donorName,
    amountPaise: input.amountPaise,
    language: 'en',
    verificationCode,
    relatedType: 'donation_order',
    relatedId: input.orderId,
    issuedAt: Math.floor(input.paidAt.getTime() / 1000),
  });
  try {
    const fontBytes = await loadReceiptFont(env);
    const pdf = await buildReceiptPdf({ ...input, number, verificationCode }, fontBytes);
    let storageKey: string | null = null;
    if (env.DOCUMENTS) {
      storageKey = `receipts/${fy}/${id}.pdf`;
      await env.DOCUMENTS.put(storageKey, pdf, {
        httpMetadata: { contentType: 'application/pdf' },
        customMetadata: { number },
      });
      await env.DB.prepare('UPDATE documents SET storage_key = ? WHERE id = ?').bind(storageKey, id).run();
    }
    return { id, number, verificationCode, storageKey, pdf };
  } catch (err) {
    await voidDocument(env.DB, id, 'void: the receipt PDF could not be generated or stored');
    throw err;
  }
}

async function buildReceiptPdf(
  data: ReceiptInput & { number: string; verificationCode: string },
  fontBytes: ArrayBuffer | null,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]); // A4
  let font: PDFFont;
  let bold: PDFFont;
  // With the Devanagari font, names and text are drawn as written (Hindi included).
  // Without it, text is reduced to ASCII so the standard font can draw it.
  const t = fontBytes ? (s: string) => s : asciiSafe;
  if (fontBytes) {
    pdf.registerFontkit(fontkit);
    font = await pdf.embedFont(fontBytes, { subset: true });
    bold = font;
  } else {
    font = await pdf.embedFont(StandardFonts.Helvetica);
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  }
  const ink = rgb(0.06, 0.09, 0.08);
  const muted = rgb(0.33, 0.38, 0.35);

  const verifyUrl = `${data.baseUrl.replace(/\/$/, '')}/verify/${data.verificationCode}`;

  page.drawText(t(data.orgName), { x: 50, y: 790, size: 18, font: bold, color: ink });
  page.drawText(t(`Registration: ${data.regNumber}`), { x: 50, y: 772, size: 9, font, color: muted });
  page.drawText('DONATION RECEIPT', { x: 50, y: 730, size: 14, font: bold, color: ink });

  const rows: [string, string][] = [
    ['Receipt number', data.number],
    ['Date of payment', data.paidAt.toISOString().slice(0, 10)],
    ['Received from', t(data.donorName)],
    ['Amount', formatInr(data.amountPaise)],
    ['Designation', t(data.designation)],
    ['Payment reference', t(data.orderId)],
  ];
  let y = 690;
  for (const [label, value] of rows) {
    page.drawText(label, { x: 50, y, size: 10, font: bold, color: muted });
    page.drawText(value, { x: 200, y, size: 10, font, color: ink });
    y -= 24;
  }

  // QR code linking to the public verification page.
  const qr = QRCode.create(verifyUrl, { errorCorrectionLevel: 'M' });
  const modules = qr.modules;
  const cell = 3;
  const qrSize = modules.size * cell;
  const qrX = 595 - 50 - qrSize;
  const qrY = 600;
  for (let r = 0; r < modules.size; r++) {
    for (let col = 0; col < modules.size; col++) {
      if (modules.get(col, r)) {
        page.drawRectangle({ x: qrX + col * cell, y: qrY + qrSize - (r + 1) * cell, width: cell, height: cell, color: ink });
      }
    }
  }
  page.drawText('Scan to verify this receipt', { x: qrX - 10, y: qrY - 14, size: 8, font, color: muted });

  page.drawText('This receipt confirms a donation received. It is not a statutory tax certificate.', {
    x: 50,
    y: 130,
    size: 9,
    font,
    color: muted,
  });
  page.drawText(t(`Verify at: ${verifyUrl}`), { x: 50, y: 116, size: 8, font, color: muted });

  return pdf.save();
}
