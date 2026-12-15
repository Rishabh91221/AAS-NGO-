// Shared PDF layout: A4 pages, wrapped text that breaks onto new pages, and a verification QR code.
// Text uses the Devanagari font when it has been uploaded, otherwise it is reduced to ASCII.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import QRCode from 'qrcode';
import type { Env } from '../types';
import { asciiSafe, loadReceiptFont } from './receipt';

export const INK = rgb(0.06, 0.09, 0.08);
export const MUTED = rgb(0.33, 0.38, 0.35);
const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN = 50;
const TEXT_WIDTH = PAGE_WIDTH - 2 * MARGIN;

export interface OpenDoc {
  pdf: PDFDocument;
  font: PDFFont;
  bold: PDFFont;
  /** Makes a string drawable with the fonts in use. */
  t: (s: string) => string;
}

export async function openDocument(env: Env): Promise<OpenDoc> {
  const pdf = await PDFDocument.create();
  const fontBytes = await loadReceiptFont(env);
  let font: PDFFont;
  let bold: PDFFont;
  if (fontBytes) {
    pdf.registerFontkit(fontkit);
    font = await pdf.embedFont(fontBytes, { subset: true });
    bold = font;
  } else {
    font = await pdf.embedFont(StandardFonts.Helvetica);
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  }
  return { pdf, font, bold, t: fontBytes ? (s) => s : asciiSafe };
}

/** Splits text into lines that fit the width. Words are kept whole. */
export function wrapText(font: PDFFont, text: string, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth || !line) {
        line = candidate;
      } else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Writes wrapped text top to bottom and starts a new page when the current one is full. */
export class PageWriter {
  page: PDFPage;
  y: number;

  constructor(private doc: OpenDoc, private top = PAGE_HEIGHT - 60, private bottom = 90) {
    this.page = doc.pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    this.y = top;
  }

  private newPage() {
    this.page = this.doc.pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    this.y = this.top;
  }

  text(s: string, opts: { size?: number; bold?: boolean; color?: RGB; indent?: number; gap?: number } = {}) {
    const size = opts.size ?? 11;
    const indent = opts.indent ?? 0;
    const font = opts.bold ? this.doc.bold : this.doc.font;
    for (const line of wrapText(font, this.doc.t(s), size, TEXT_WIDTH - indent)) {
      if (this.y - size < this.bottom) this.newPage();
      this.page.drawText(line, { x: MARGIN + indent, y: this.y - size, size, font, color: opts.color ?? INK });
      this.y -= size * 1.45;
    }
    this.y -= opts.gap ?? 0;
  }

  space(points: number) {
    this.y -= points;
    if (this.y < this.bottom) this.newPage();
  }

  /** Puts a QR code at the bottom right of the current page, with a caption under it. */
  verificationQr(url: string, caption: string) {
    const modules = QRCode.create(url, { errorCorrectionLevel: 'M' }).modules;
    const cell = 3;
    const size = modules.size * cell;
    const x = PAGE_WIDTH - MARGIN - size;
    const y = 110;
    for (let r = 0; r < modules.size; r++) {
      for (let col = 0; col < modules.size; col++) {
        if (modules.get(col, r)) {
          this.page.drawRectangle({ x: x + col * cell, y: y + size - (r + 1) * cell, width: cell, height: cell, color: INK });
        }
      }
    }
    this.page.drawText(this.doc.t(caption), { x: x - 40, y: y - 12, size: 8, font: this.doc.font, color: MUTED });
  }
}

export { PAGE_WIDTH, PAGE_HEIGHT };
