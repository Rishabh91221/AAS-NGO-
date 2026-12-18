// Translation status for a page and its linked version in the other language.
// Visitors never fall back to the other language, so these messages describe what a visitor actually sees.

export interface TranslationPage {
  lang: string;
  title: string;
  draft_body: string;
  published_at?: number | null;
  archived_at?: number | null;
}

export type TranslationState = 'none' | 'empty' | 'unchanged' | 'unpublished' | 'draft' | 'ready';

export interface TranslationStatus {
  state: TranslationState;
  tone: 'ok' | 'info' | 'warn';
  message: string;
}

const LANG_NAME: Record<string, string> = { en: 'English', hi: 'Hindi' };
const nameOf = (lang: string) => LANG_NAME[lang] ?? lang;
const otherOf = (lang: string) => (lang === 'en' ? 'hi' : 'en');
const isPublished = (p: TranslationPage) => !!p.published_at && !p.archived_at;

export function translationStatus(source: TranslationPage, other: TranslationPage | null): TranslationStatus {
  const otherName = nameOf(otherOf(source.lang));
  if (!other) {
    return {
      state: 'none',
      tone: 'warn',
      message: `There is no ${otherName} version. ${otherName} visitors will see no page at this address until one is created and published.`,
    };
  }
  if (other.title.trim() === '' || other.draft_body.trim() === '') {
    return { state: 'empty', tone: 'warn', message: `The ${otherName} version is empty. Add its text before publishing it.` };
  }
  if (other.title === source.title && other.draft_body === source.draft_body) {
    return {
      state: 'unchanged',
      tone: 'warn',
      message: `The ${otherName} version has the same text as this one. Translate it before sending it for review.`,
    };
  }
  if (isPublished(source) && !isPublished(other)) {
    return {
      state: 'unpublished',
      tone: 'warn',
      message: `The ${otherName} version is not published. ${otherName} visitors will see no page here until it is.`,
    };
  }
  if (!isPublished(other)) {
    return { state: 'draft', tone: 'info', message: `The ${otherName} version is a draft.` };
  }
  return { state: 'ready', tone: 'ok', message: `The ${otherName} version is published and has its own text.` };
}
