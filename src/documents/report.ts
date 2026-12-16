// Report PDF. It is built only from approved records in the report's period, so a generated
// file always matches what was approved. The footer states how many records were included.
import type { Env } from '../types';
import { MUTED, PageWriter, openDocument } from './pdf-helpers';

export interface ActivityRow {
  title: string;
  category: string;
  activity_date: string;
  location: string | null;
  participants: number;
}

export interface ImpactRow {
  label: string;
  value_number: number;
  unit: string | null;
  period_start: string;
  period_end: string;
  source_note: string;
}

export interface ReportInput {
  title: string;
  reportType: string;
  periodStart: string;
  periodEnd: string;
  summary: string | null;
  orgName: string;
  regNumber: string;
  generatedAt: Date;
  activities: ActivityRow[];
  impacts: ImpactRow[];
}

const number = (n: number) => Number(n).toLocaleString('en-IN');

export async function buildReportPdf(env: Env, input: ReportInput): Promise<Uint8Array> {
  const doc = await openDocument(env);
  const w = new PageWriter(doc, 790);
  w.text(input.orgName, { size: 16, bold: true, gap: 4 });
  w.text(`Registration: ${input.regNumber}`, { size: 9, color: MUTED, gap: 22 });
  w.text(input.title, { size: 15, bold: true, gap: 6 });
  w.text(`${input.reportType} report · period ${input.periodStart} to ${input.periodEnd}`, { size: 10, color: MUTED, gap: 16 });
  if (input.summary) w.text(input.summary, { size: 11, gap: 18 });

  w.text(`Activities (${input.activities.length})`, { size: 12, bold: true, gap: 6 });
  if (input.activities.length === 0) w.text('No approved activities in this period.', { size: 10, color: MUTED, gap: 12 });
  for (const a of input.activities) {
    w.text(`${a.activity_date}  ${a.title} (${a.category.replace(/_/g, ' ')}${a.location ? `, ${a.location}` : ''}): ${number(a.participants)} participants`, {
      size: 10,
      indent: 8,
      gap: 3,
    });
  }
  w.space(12);

  w.text(`Impact figures (${input.impacts.length})`, { size: 12, bold: true, gap: 6 });
  if (input.impacts.length === 0) w.text('No approved impact figures in this period.', { size: 10, color: MUTED, gap: 12 });
  for (const m of input.impacts) {
    w.text(`${m.label}: ${number(m.value_number)}${m.unit ? ` ${m.unit}` : ''} (${m.period_start} to ${m.period_end}). Source: ${m.source_note}`, {
      size: 10,
      indent: 8,
      gap: 4,
    });
  }
  w.space(16);
  w.text(
    `Generated ${input.generatedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC from approved records only. Records not yet approved are excluded.`,
    { size: 8, color: MUTED },
  );
  return doc.pdf.save();
}
