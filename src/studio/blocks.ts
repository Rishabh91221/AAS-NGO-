// Visual Website Studio: a page is a list of blocks. The schema is closed: only the block types
// below exist, every text field is plain text, and links must be relative paths or https.
// Blocks are validated when saved and again when read back, and rendered with escaping.
import { escapeHtml } from '../lib/escape';

export const MAX_BLOCKS = 40;

export const FEED_SOURCES = ['impact', 'activities', 'reports', 'transparency'] as const;
export type FeedSource = (typeof FEED_SOURCES)[number];

const FEED_LABELS: Record<FeedSource, string> = {
  impact: 'Impact figures',
  activities: 'Activities',
  reports: 'Reports',
  transparency: 'Governance records',
};

/** Page layouts. Sections are arranged inside a template; the template sets the frame. */
export const TEMPLATES = ['article', 'landing', 'narrow'] as const;
export type Template = (typeof TEMPLATES)[number];

export interface CardItem {
  title: string;
  text?: string;
  href?: string;
}
export interface StatItem {
  value: string;
  label: string;
}
export interface FaqItem {
  question: string;
  answer: string;
}
export type MediaSliderSlide =
  | {
  type: 'image';
  mediaId: string;
  alt: string;
  caption?: string;
} | {
  type: 'video';
  mediaId: string;
  posterMediaId?: string;
  caption?: string;
};
export type MediaSliderSize = 'medium' | 'large' | 'hero';

/** One run of paragraph text. Bold and italic are the only formats. */
export interface RichSpan {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

const MAX_RICH_SPANS = 200;

/** Checks rich text as data. Anything that is not a plain text run with boolean flags is refused. */
export function richSpans(input: unknown): RichSpan[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_RICH_SPANS) return null;
  const out: RichSpan[] = [];
  let total = 0;
  for (const item of input) {
    if (!item || typeof item !== 'object') return null;
    const s = item as Record<string, unknown>;
    if (typeof s.text !== 'string') return null;
    if (s.bold !== undefined && typeof s.bold !== 'boolean') return null;
    if (s.italic !== undefined && typeof s.italic !== 'boolean') return null;
    total += s.text.length;
    if (total > LIMITS.paragraph) return null;
    // Control characters are removed. Newlines are kept, and become line breaks.
    const clean = s.text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
    if (!clean) continue;
    const span: RichSpan = { text: clean };
    if (s.bold === true) span.bold = true;
    if (s.italic === true) span.italic = true;
    out.push(span);
  }
  return out.length ? out : null;
}

export type Block =
  | { type: 'heading'; level: 2 | 3; text: string }
  | { type: 'paragraph'; text: string; rich?: RichSpan[] }
  | { type: 'quote'; text: string; cite?: string }
  | { type: 'callout'; tone: 'info' | 'note'; text: string }
  | { type: 'button'; label: string; href: string }
  | { type: 'divider' }
  | { type: 'image'; mediaId: string; alt: string; caption?: string }
  | { type: 'feed'; source: FeedSource }
  | { type: 'hero'; title: string; text?: string; label?: string; href?: string }
  | { type: 'cards'; items: CardItem[] }
  | { type: 'stats'; items: StatItem[] }
  | { type: 'faq'; items: FaqItem[] }
  | { type: 'cta'; text: string; label: string; href: string }
  | { type: 'media-slider'; slides: MediaSliderSlide[]; autoplay: boolean; interval: number; dots: boolean; arrows: boolean; size: MediaSliderSize }
  | { type: 'shared'; sectionId: string };

export const BLOCK_TYPES = [
  'heading', 'paragraph', 'quote', 'callout', 'button', 'divider', 'image', 'feed',
  'hero', 'cards', 'stats', 'faq', 'cta', 'shared',
  'media-slider',
] as const;

const LIMITS = {
  heading: 200,
  paragraph: 3000,
  quote: 500,
  cite: 120,
  callout: 600,
  label: 60,
  alt: 240,
  caption: 200,
  cardTitle: 120,
  cardText: 400,
  statValue: 40,
  statLabel: 120,
  question: 250,
  answer: 1500,
  ctaText: 400,
  heroText: 600,
  cards: 6,
  stats: 6,
  faqs: 15,
  sliderSlides: 10,
} as const;

/** Media ids are random tokens from randomToken(). Anything else is refused. */
export const MEDIA_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
/** Saved section ids use the same random-token format. */
export const SECTION_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

/** A relative path (not protocol-relative) or an https URL. Blocks javascript:, data: and others. */
export function isSafeHref(href: string): boolean {
  if (href.length === 0 || href.length > 500) return false;
  if (/^\/(?!\/)[^\s\\]*$/.test(href)) return true;
  try {
    const url = new URL(href);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

type Result = { ok: true; blocks: Block[] } | { ok: false; error: string };

export interface ValidateOptions {
  /** Pages may place a saved section. Saved sections may not place other sections (no loops). */
  allowShared?: boolean;
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const t = value.trim();
  return t.length > 0 && t.length <= max ? t : null;
}

/** Optional text: empty means absent. Returns undefined when absent, null when invalid. */
function optionalText(value: unknown, max: number): string | undefined | null {
  if (value === undefined || value === null || value === '') return undefined;
  return text(value, max);
}

/** Optional link: empty means absent. Returns '' when absent, null when present but unsafe. */
function optionalHref(value: unknown): string | null {
  if (value === undefined || value === null) return '';
  const href = typeof value === 'string' ? value.trim() : '';
  if (href === '') return '';
  return isSafeHref(href) ? href : null;
}

function itemList<T>(value: unknown, max: number, parse: (o: Record<string, unknown>) => T | null): T[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > max) return null;
  const out: T[] = [];
  for (const raw of value) {
    const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
    const parsed = o ? parse(o) : null;
    if (!parsed) return null;
    out.push(parsed);
  }
  return out;
}

/** Validates a list of blocks from a request. Returns a clean copy with only the known fields. */
export function validateBlocks(input: unknown, options: ValidateOptions = {}): Result {
  const allowShared = options.allowShared ?? true;
  if (!Array.isArray(input)) return { ok: false, error: 'invalid_blocks' };
  if (input.length > MAX_BLOCKS) return { ok: false, error: 'too_many_blocks' };

  const blocks: Block[] = [];
  const err = (code: string): Result => ({ ok: false, error: code });

  for (const raw of input) {
    const b = raw as Record<string, unknown> | null;
    if (!b || typeof b !== 'object') return err('invalid_block');

    switch (b.type) {
      case 'heading': {
        const t = text(b.text, LIMITS.heading);
        if (!t || (b.level !== 2 && b.level !== 3)) return err('invalid_heading');
        blocks.push({ type: 'heading', level: b.level, text: t });
        break;
      }
      case 'paragraph': {
        if (b.rich !== undefined) {
          const rich = richSpans(b.rich);
          if (!rich) return err('invalid_paragraph');
          const joined = rich.map((s) => s.text).join('');
          if (!joined.trim() || joined.length > LIMITS.paragraph) return err('invalid_paragraph');
          blocks.push({ type: 'paragraph', text: joined, rich });
          break;
        }
        const t = text(b.text, LIMITS.paragraph);
        if (!t) return err('invalid_paragraph');
        blocks.push({ type: 'paragraph', text: t });
        break;
      }
      case 'quote': {
        const t = text(b.text, LIMITS.quote);
        if (!t) return err('invalid_quote');
        const cite = optionalText(b.cite, LIMITS.cite);
        if (cite === null) return err('invalid_quote');
        blocks.push(cite ? { type: 'quote', text: t, cite } : { type: 'quote', text: t });
        break;
      }
      case 'callout': {
        const t = text(b.text, LIMITS.callout);
        if (!t || (b.tone !== 'info' && b.tone !== 'note')) return err('invalid_callout');
        blocks.push({ type: 'callout', tone: b.tone, text: t });
        break;
      }
      case 'button': {
        const label = text(b.label, LIMITS.label);
        const href = typeof b.href === 'string' ? b.href.trim() : '';
        if (!label || !isSafeHref(href)) return err('invalid_button');
        blocks.push({ type: 'button', label, href });
        break;
      }
      case 'divider':
        blocks.push({ type: 'divider' });
        break;
      case 'image': {
        const mediaId = typeof b.mediaId === 'string' ? b.mediaId : '';
        const alt = text(b.alt, LIMITS.alt);
        const caption = optionalText(b.caption, LIMITS.caption);
        // Alt text is required: every photo must be described for screen readers.
        if (!MEDIA_ID_PATTERN.test(mediaId) || !alt || caption === null) return err('invalid_image');
        blocks.push(caption ? { type: 'image', mediaId, alt, caption } : { type: 'image', mediaId, alt });
        break;
      }
      case 'feed': {
        if (!(FEED_SOURCES as readonly string[]).includes(String(b.source))) return err('invalid_feed');
        blocks.push({ type: 'feed', source: b.source as FeedSource });
        break;
      }
      case 'hero': {
        const title = text(b.title, LIMITS.heading);
        const body = optionalText(b.text, LIMITS.heroText);
        const label = optionalText(b.label, LIMITS.label);
        const href = optionalHref(b.href);
        if (!title || body === null || label === null || href === null) return err('invalid_hero');
        // A button needs both a label and a link, or neither.
        if (Boolean(label) !== Boolean(href)) return err('invalid_hero');
        const block: Block = { type: 'hero', title };
        if (body) block.text = body;
        if (label && href) {
          block.label = label;
          block.href = href;
        }
        blocks.push(block);
        break;
      }
      case 'cards': {
        const parsed = itemList<CardItem>(b.items, LIMITS.cards, (o) => {
          const title = text(o.title, LIMITS.cardTitle);
          const body = optionalText(o.text, LIMITS.cardText);
          const href = optionalHref(o.href);
          if (!title || body === null || href === null) return null;
          const item: CardItem = { title };
          if (body) item.text = body;
          if (href) item.href = href;
          return item;
        });
        if (!parsed) return err('invalid_cards');
        blocks.push({ type: 'cards', items: parsed });
        break;
      }
      case 'stats': {
        const parsed = itemList<StatItem>(b.items, LIMITS.stats, (o) => {
          const value = text(o.value, LIMITS.statValue);
          const label = text(o.label, LIMITS.statLabel);
          return value && label ? { value, label } : null;
        });
        if (!parsed) return err('invalid_stats');
        blocks.push({ type: 'stats', items: parsed });
        break;
      }
      case 'faq': {
        const parsed = itemList<FaqItem>(b.items, LIMITS.faqs, (o) => {
          const question = text(o.question, LIMITS.question);
          const answer = text(o.answer, LIMITS.answer);
          return question && answer ? { question, answer } : null;
        });
        if (!parsed) return err('invalid_faq');
        blocks.push({ type: 'faq', items: parsed });
        break;
      }
      case 'cta': {
        const t = text(b.text, LIMITS.ctaText);
        const label = text(b.label, LIMITS.label);
        const href = typeof b.href === 'string' ? b.href.trim() : '';
        if (!t || !label || !isSafeHref(href)) return err('invalid_cta');
        blocks.push({ type: 'cta', text: t, label, href });
        break;
      }
      case 'media-slider': {
        if (!Array.isArray(b.slides) || b.slides.length < 1 || b.slides.length > LIMITS.sliderSlides) return err('invalid_media_slider');
        if (typeof b.autoplay !== 'boolean' || typeof b.dots !== 'boolean' || typeof b.arrows !== 'boolean') return err('invalid_media_slider');
        if (typeof b.interval !== 'number' || !Number.isInteger(b.interval) || b.interval < 3 || b.interval > 15) return err('invalid_media_slider');
        if (b.size !== 'medium' && b.size !== 'large' && b.size !== 'hero') return err('invalid_media_slider');
        const slides: MediaSliderSlide[] = [];
        for (const rawSlide of b.slides) {
          if (!rawSlide || typeof rawSlide !== 'object') return err('invalid_media_slider');
          const s = rawSlide as Record<string, unknown>;
          const mediaId = typeof s.mediaId === 'string' ? s.mediaId : '';
          const caption = optionalText(s.caption, LIMITS.caption);
          if (!MEDIA_ID_PATTERN.test(mediaId) || caption === null) return err('invalid_media_slider');
          if (s.type === 'image') {
            const alt = text(s.alt, LIMITS.alt);
            if (!alt) return err('invalid_media_slider');
            slides.push(caption ? { type: 'image', mediaId, alt, caption } : { type: 'image', mediaId, alt });
          } else if (s.type === 'video') {
            const posterMediaId = typeof s.posterMediaId === 'string' ? s.posterMediaId : undefined;
            if (posterMediaId !== undefined && !MEDIA_ID_PATTERN.test(posterMediaId)) return err('invalid_media_slider');
            const slide: MediaSliderSlide = { type: 'video', mediaId };
            if (posterMediaId) slide.posterMediaId = posterMediaId;
            if (caption) slide.caption = caption;
            slides.push(slide);
          } else {
            return err('invalid_media_slider');
          }
        }
        blocks.push({ type: 'media-slider', slides, autoplay: b.autoplay, interval: b.interval, dots: b.dots, arrows: b.arrows, size: b.size });
        break;
      }
      case 'shared': {
        if (!allowShared) return err('nested_section');
        const sectionId = typeof b.sectionId === 'string' ? b.sectionId : '';
        if (!SECTION_ID_PATTERN.test(sectionId)) return err('invalid_section');
        blocks.push({ type: 'shared', sectionId });
        break;
      }
      default:
        return err('unknown_block_type');
    }
  }
  return { ok: true, blocks };
}

/** Reads blocks stored as JSON. Anything that no longer validates is treated as absent. */
export function parseStoredBlocks(json: string | null | undefined, options: ValidateOptions = {}): Block[] | null {
  if (!json) return null;
  try {
    const result = validateBlocks(JSON.parse(json), options);
    return result.ok ? result.blocks : null;
  } catch {
    return null;
  }
}

/** Plain-text version of the blocks. Stored alongside them so search and older readers still see the content. */
export function blocksToText(blocks: Block[]): string {
  const parts: string[] = [];
  for (const b of blocks) {
    switch (b.type) {
      case 'heading':
      case 'paragraph':
      case 'callout':
        parts.push(b.text);
        break;
      case 'quote':
        parts.push(b.cite ? `${b.text}\n— ${b.cite}` : b.text);
        break;
      case 'button':
        parts.push(`${b.label}: ${b.href}`);
        break;
      case 'image':
        parts.push(b.caption ? `${b.alt}\n${b.caption}` : b.alt);
        break;
      case 'feed':
        // A live list has no fixed text, but a page made only of lists still needs a summary to publish.
        parts.push(FEED_LABELS[b.source]);
        break;
      case 'hero':
        parts.push([b.title, b.text].filter(Boolean).join('\n'));
        break;
      case 'cards':
        for (const item of b.items) parts.push([item.title, item.text].filter(Boolean).join('\n'));
        break;
      case 'stats':
        for (const item of b.items) parts.push(`${item.value} ${item.label}`);
        break;
      case 'faq':
        for (const item of b.items) parts.push(`${item.question}\n${item.answer}`);
        break;
      case 'cta':
        parts.push(`${b.text}\n${b.label}`);
        break;
      case 'media-slider':
        for (const slide of b.slides) {
          if (slide.type === 'image') parts.push(slide.caption ? `${slide.alt}\n${slide.caption}` : slide.alt);
          else if (slide.caption) parts.push(slide.caption);
        }
        break;
      case 'divider':
      case 'shared':
        // A shared section's text is stored with that section, so it is not repeated here.
        break;
    }
  }
  return parts.join('\n\n');
}

export function mediaSliderReferences(blocks: Block[], blockIndex: number): { mediaId: string; fieldKey: string }[] {
  const refs: { mediaId: string; fieldKey: string }[] = [];
  const block = blocks[blockIndex];
  if (!block || block.type !== 'media-slider') return refs;
  block.slides.forEach((slide, slideIndex) => {
    refs.push({ mediaId: slide.mediaId, fieldKey: `block-${blockIndex}-slide-${slideIndex}` });
    if (slide.type === 'video' && slide.posterMediaId) {
      refs.push({ mediaId: slide.posterMediaId, fieldKey: `block-${blockIndex}-slide-${slideIndex}-poster` });
    }
  });
  return refs;
}

export function mediaReferences(blocks: Block[]): { mediaId: string; fieldKey: string }[] {
  const refs: { mediaId: string; fieldKey: string }[] = [];
  blocks.forEach((block, blockIndex) => {
    if (block.type === 'image') refs.push({ mediaId: block.mediaId, fieldKey: `block-${blockIndex}` });
    if (block.type === 'media-slider') refs.push(...mediaSliderReferences(blocks, blockIndex));
  });
  return refs;
}

/** Text from an older page, shown in the studio as paragraphs so nothing is lost on first edit. */
export function legacyBlocksFromText(body: string): Block[] {
  return body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, MAX_BLOCKS)
    .map((p) => ({ type: 'paragraph' as const, text: p.slice(0, LIMITS.paragraph) }));
}

const paragraphHtml = (t: string) => `<p>${escapeHtml(t).replace(/\n/g, '<br>')}</p>`;

/** Bold and italic runs. Each run is escaped; the only tags produced are <strong> and <em>. */
const richParagraphHtml = (spans: RichSpan[]) =>
  `<p>${spans
    .map((s) => {
      let html = escapeHtml(s.text).replace(/\n/g, '<br>');
      if (s.italic) html = `<em>${html}</em>`;
      if (s.bold) html = `<strong>${html}</strong>`;
      return html;
    })
    .join('')}</p>`;

function buttonHtml(label: string, href: string, extraClass = 'button'): string {
  return isSafeHref(href) ? `<a class="${extraClass}" href="${escapeHtml(href)}">${escapeHtml(label)}</a>` : '';
}

export function mediaSliderControls(
  block: Pick<Extract<Block, { type: 'media-slider' }>, 'autoplay' | 'dots' | 'arrows'>,
  slideCount: number,
  lang = 'en',
): string {
  const hi = lang === 'hi';
  const dots = block.dots
    ? `<div class="media-slider__dots" role="group" aria-label="${hi ? 'स्लाइड चुनें' : 'Choose slide'}">${Array.from({ length: slideCount }, (_, i) =>
        `<button type="button" aria-label="${hi ? `स्लाइड ${i + 1} पर जाएँ` : `Go to slide ${i + 1}`}" aria-pressed="${i === 0 ? 'true' : 'false'}" data-slide="${i}"${i === 0 ? ' tabindex="0"' : ' tabindex="-1"'}></button>`,
      ).join('')}</div>`
    : '';
  const arrows = block.arrows
    ? `<button type="button" class="media-slider__arrow media-slider__arrow--prev" data-slider-prev aria-label="${hi ? 'पिछली स्लाइड' : 'Previous slide'}">&#8249;</button><button type="button" class="media-slider__arrow media-slider__arrow--next" data-slider-next aria-label="${hi ? 'अगली स्लाइड' : 'Next slide'}">&#8250;</button>`
    : '';
  const pause = hi ? 'स्लाइडशो रोकें' : 'Pause slideshow';
  const toggle = block.autoplay && slideCount > 1
    ? `<button type="button" class="media-slider__toggle" data-slider-toggle aria-pressed="false" aria-label="${pause}" title="${pause}">Ⅱ</button>`
    : '';
  return `${arrows}${dots}${toggle}`;
}

/** HTML for the public site. Every value is escaped, and links are checked again before output. */
export function renderBlocks(blocks: Block[], lang = 'en'): string {
  return blocks
    .map((b) => {
      switch (b.type) {
        case 'heading':
          return `<h${b.level}>${escapeHtml(b.text)}</h${b.level}>`;
        case 'paragraph':
          return b.rich ? richParagraphHtml(b.rich) : paragraphHtml(b.text);
        case 'quote':
          return `<blockquote>${paragraphHtml(b.text)}${b.cite ? `<footer>${escapeHtml(b.cite)}</footer>` : ''}</blockquote>`;
        case 'callout':
          return `<aside class="callout callout-${b.tone}" role="note">${paragraphHtml(b.text)}</aside>`;
        case 'button':
          return isSafeHref(b.href) ? `<p>${buttonHtml(b.label, b.href)}</p>` : '';
        case 'divider':
          return '<hr>';
        case 'image':
          return MEDIA_ID_PATTERN.test(b.mediaId)
            ? `<figure class="studio-image"><img src="/media/${b.mediaId}" alt="${escapeHtml(b.alt)}" loading="lazy">${
                b.caption ? `<figcaption>${escapeHtml(b.caption)}</figcaption>` : ''
              }</figure>`
            : '';
        case 'feed':
          // Feeds need the database; they are rendered by renderPageBlocks in render.ts.
          return '';
        case 'hero':
          return (
            `<section class="hero-block"><h2 class="hero-title">${escapeHtml(b.title)}</h2>` +
            `${b.text ? paragraphHtml(b.text) : ''}` +
            `${b.label && b.href ? `<p>${buttonHtml(b.label, b.href, 'button button-primary')}</p>` : ''}</section>`
          );
        case 'cards':
          return (
            `<div class="card-grid">${b.items
              .map((item) => {
                const title = item.href
                  ? `<a class="card-link" href="${escapeHtml(item.href)}">${escapeHtml(item.title)}</a>`
                  : escapeHtml(item.title);
                return `<article class="card"><h3>${title}</h3>${item.text ? paragraphHtml(item.text) : ''}</article>`;
              })
              .join('')}</div>`
          );
        case 'stats':
          return (
            `<div class="stats">${b.items
              .map(
                (item) =>
                  `<div class="stat"><span class="stat-value">${escapeHtml(item.value)}</span>` +
                  `<span class="stat-label">${escapeHtml(item.label)}</span></div>`,
              )
              .join('')}</div>`
          );
        case 'faq':
          return (
            `<div class="faq">${b.items
              .map((item) => `<details><summary>${escapeHtml(item.question)}</summary>${paragraphHtml(item.answer)}</details>`)
              .join('')}</div>`
          );
        case 'cta':
          return `<section class="cta-block">${paragraphHtml(b.text)}<p>${buttonHtml(b.label, b.href, 'button button-primary')}</p></section>`;
        case 'media-slider': {
          const label = lang === 'hi'
            ? b.slides.some((s) => s.type === 'video') ? 'मीडिया स्लाइडर' : 'चित्र स्लाइडर'
            : b.slides.some((s) => s.type === 'video') ? 'Media slider' : 'Image slider';
          const slides = b.slides.map((slide, index) => {
            if (slide.type === 'image') {
              return `<figure class="media-slider__slide${index === 0 ? ' is-active' : ''}" role="group" aria-roledescription="slide" aria-label="${lang === 'hi' ? `स्लाइड ${index + 1}, कुल ${b.slides.length}` : `${index + 1} of ${b.slides.length}`}">${`<img src="/media/${slide.mediaId}" alt="${escapeHtml(slide.alt)}" loading="${index === 0 ? 'eager' : 'lazy'}">`}${slide.caption ? `<figcaption>${escapeHtml(slide.caption)}</figcaption>` : ''}</figure>`;
            }
            return `<figure class="media-slider__slide${index === 0 ? ' is-active' : ''}" role="group" aria-roledescription="slide" aria-label="${lang === 'hi' ? `स्लाइड ${index + 1}, कुल ${b.slides.length}` : `${index + 1} of ${b.slides.length}`}"><video muted loop playsinline${slide.posterMediaId ? ` poster="/media/${slide.posterMediaId}"` : ''} preload="metadata"><source src="/media/${slide.mediaId}"></video>${slide.caption ? `<figcaption>${escapeHtml(slide.caption)}</figcaption>` : ''}</figure>`;
          }).join('');
          const controls = mediaSliderControls(b, b.slides.length, lang);
          return `<section class="media-slider media-slider--${b.size}" data-media-slider data-autoplay="${b.autoplay ? 'true' : 'false'}" data-interval="${b.interval}" tabindex="0" role="region" aria-roledescription="carousel" aria-label="${label}"><div class="media-slider__stage">${slides}</div>${controls}</section>`;
        }
        case 'shared':
          // Saved sections are loaded from the database by renderPageBlocks in render.ts.
          return '';
      }
    })
    .join('');
}
