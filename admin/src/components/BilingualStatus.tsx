import { AlertTriangle, Check, Languages } from 'lucide-react';

export interface LocalePresence {
  en: boolean;
  hi: boolean;
}

/**
 * Compact translation completeness indicator for CMS lists and editors.
 * - both: green check
 * - one missing: amber warning with which language is missing
 * - neither: muted empty state
 */
export function BilingualStatus({
  en,
  hi,
  labelEn = 'English',
  labelHi = 'हिन्दी',
}: LocalePresence & { labelEn?: string; labelHi?: string }) {
  if (en && hi) {
    return (
      <span className="bilingual-status bilingual-status--complete" title={`${labelEn} and ${labelHi} present`}>
        <Check size={14} aria-hidden />
        <span className="sr-only">Both languages present</span>
        <Languages size={14} aria-hidden />
      </span>
    );
  }
  if (!en && !hi) {
    return (
      <span className="bilingual-status bilingual-status--empty muted" title="No language content yet">
        <Languages size={14} aria-hidden />
        <span className="sr-only">No translations</span>
      </span>
    );
  }
  const missing = !en ? labelEn : labelHi;
  return (
    <span
      className="bilingual-status bilingual-status--partial"
      title={`Missing ${missing}`}
      style={{ color: '#b45309', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
    >
      <AlertTriangle size={14} aria-hidden />
      <span>Missing {missing}</span>
    </span>
  );
}

/** True when a string field has usable content. */
export function hasText(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Given parallel field maps for EN and HI (e.g. titleEn/titleHi or linked translation entries),
 * compute presence flags for the completeness indicator.
 */
export function completenessFromPair(enValue: unknown, hiValue: unknown): LocalePresence {
  return { en: hasText(enValue), hi: hasText(hiValue) };
}
