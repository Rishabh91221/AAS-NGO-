// Site configuration: navigation, footer, identity, announcement, themes, page wording and pages.
// The team edits one document. It is saved as a draft, reviewed like a website page, and
// published by an administrator with a step-up code. Visitors only ever see the published copy.
//
// Safety rules, enforced here and not only in the admin screen:
//  - the document is rebuilt field by field, so unknown fields are dropped;
//  - every text value is plain text (escaped on output) with a length limit;
//  - placeholders in wording are checked against the list allowed for each phrase;
//  - links must be relative paths or https addresses (see isSafeHref);
//  - colours must be six-digit hex values; fonts are chosen from a fixed list;
//  - text colour pairs must meet WCAG AA contrast (4.5:1 for text, 3:1 for focus rings).
//
// Documents published before a field existed still load: a missing wording key or page takes its default.
import { isSafeHref } from '../studio/blocks';
import { T, FOOTER_GROUPS, type Lang } from './defaults';
import {
  COPY_DEFAULTS,
  COPY_KEYS,
  COPY_VARS,
  placeholdersIn,
  resolveCopy,
  type Bilingual,
  type Copy,
  type CopyKey,
} from './copy';
import type { Env } from '../types';

export type { Bilingual } from './copy';

export interface NavItem {
  label: Bilingual;
  href: string;
}

export interface Palette {
  bg: string;
  surface: string;
  text: string;
  muted: string;
  brand: string;
  brandInk: string;
  border: string;
  focus: string;
}

/** Font choices. Editors pick a key; the stack below is what the page uses. */
export const FONT_STACKS = {
  inter: '"Inter", "Noto Sans Devanagari", system-ui, sans-serif',
  system: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  humanist: '"Noto Sans Devanagari", "Segoe UI", system-ui, sans-serif',
  fraunces: '"Fraunces", "Noto Serif Devanagari", Georgia, serif',
  georgia: 'Georgia, "Noto Serif Devanagari", serif',
  'noto-serif': '"Noto Serif Devanagari", Georgia, serif',
  manrope: '"Manrope", "Noto Sans Devanagari", system-ui, sans-serif',
  playfair: '"Playfair Display", "Noto Serif Devanagari", Georgia, serif',
} as const;
export type FontKey = keyof typeof FONT_STACKS;

/** Google Fonts families each choice needs, including the Devanagari fallbacks in its stack. */
const FONT_FAMILIES: Record<FontKey, readonly string[]> = {
  inter: ['Inter', 'Noto Sans Devanagari'],
  system: [],
  humanist: ['Noto Sans Devanagari'],
  fraunces: ['Fraunces', 'Noto Serif Devanagari'],
  georgia: ['Noto Serif Devanagari'],
  'noto-serif': ['Noto Serif Devanagari'],
  manrope: ['Manrope', 'Noto Sans Devanagari'],
  playfair: ['Playfair Display', 'Noto Serif Devanagari'],
};

export interface Theme {
  name: string;
  light: Palette;
  dark: Palette;
  fontSans: FontKey;
  fontDisplay: FontKey;
  radius: number;
}

/** A page whose content comes from the database: a title and an optional introduction. */
export interface TextPage {
  title: Bilingual;
  intro: Bilingual;
}
/** A page with a form. When it is not open, visitors see the closed notice instead of the form. */
export interface FormPage extends TextPage {
  open: boolean;
}

export const TEXT_PAGE_KEYS = ['events', 'projects', 'impact'] as const;
export const FORM_PAGE_KEYS = ['join', 'contact', 'support'] as const;

export interface SiteConfig {
  version: 1;
  identity: { name: Bilingual; tagline: Bilingual; logoMediaId: string | null };
  header: {
    nav: NavItem[];
    donate: NavItem;
    announcement: { enabled: boolean; text: Bilingual; href: string };
  };
  footer: {
    columns: { heading: Bilingual; links: NavItem[] }[];
    bottomLinks: NavItem[];
    socials: { label: string; href: string }[];
  };
  themes: { active: string | null; list: Record<string, Theme> };
  pages: {
    events: TextPage;
    projects: TextPage;
    impact: TextPage;
    join: FormPage;
    contact: FormPage;
    support: FormPage;
  };
  /** Every phrase the site shows. See copy.ts for the keys, defaults and allowed placeholders. */
  strings: Record<CopyKey, Bilingual>;
}

export const LIMITS = {
  name: 120,
  tagline: 200,
  label: 60,
  text: 300,
  stringValue: 400,
  pageTitle: 120,
  pageIntro: 600,
  nav: 12,
  columns: 6,
  linksPerColumn: 10,
  bottomLinks: 6,
  socials: 8,
  themes: 11,
  radius: 28,
} as const;

// ---------------------------------------------------------------- colour maths

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** Pairs that must be readable. Text needs 4.5:1; the focus ring needs 3:1 against the background. */
export function contrastPairs(p: Palette): { name: string; a: string; b: string; min: number }[] {
  return [
    { name: 'text on background', a: p.text, b: p.bg, min: 4.5 },
    { name: 'text on surface', a: p.text, b: p.surface, min: 4.5 },
    { name: 'muted text on background', a: p.muted, b: p.bg, min: 4.5 },
    { name: 'muted text on surface', a: p.muted, b: p.surface, min: 4.5 },
    { name: 'brand link on background', a: p.brand, b: p.bg, min: 4.5 },
    { name: 'button text on brand colour', a: p.brandInk, b: p.brand, min: 4.5 },
    { name: 'focus ring on background', a: p.focus, b: p.bg, min: 3 },
  ];
}

// ---------------------------------------------------------------- defaults

const DEFAULT_PAGES: SiteConfig['pages'] = {
  events: { title: { en: 'Events', hi: 'कार्यक्रम' }, intro: { en: 'See every Sunday, camp, distribution and community event.', hi: 'हर रविवार, शिविर, वितरण और सामुदायिक कार्यक्रम देखें।' } },
  projects: { title: { en: 'Our work', hi: 'हमारा काम' }, intro: { en: 'Education, wellbeing and everyday support for children and families in Prayagraj.', hi: 'प्रयागराज के बच्चों और परिवारों के लिए शिक्षा, स्वास्थ्य और दैनिक सहायता।' } },
  impact: { title: { en: 'Impact', hi: 'प्रभाव' }, intro: { en: 'Verified progress from AAS programmes and Sunday outreach.', hi: 'AAS कार्यक्रमों और रविवार की गतिविधियों की सत्यापित प्रगति।' } },
  join: { title: { en: 'Join us or support', hi: 'हमसे जुड़ें या सहयोग दें' }, intro: { en: 'Join the next Sunday class in Prayagraj, or support books, blankets, ration and stationery.', hi: 'प्रयागराज की अगली रविवार कक्षा में जुड़ें, या किताबें, कंबल, राशन और स्टेशनरी का सहयोग दें।' }, open: true },
  contact: { title: { en: 'Contact AAS', hi: 'AAS से संपर्क करें' }, intro: { en: 'Below Naini Bridge, Prayagraj · Every Sunday, 9:00 AM · WhatsApp +91 8863683311', hi: 'नाइनी ब्रिज के नीचे, प्रयागराज · हर रविवार, सुबह 9:00 बजे · WhatsApp +91 8863683311', }, open: true },
  support: {
    title: { en: 'Support AAS', hi: 'AAS को सहयोग दें' },
    intro: {
      en: 'Your gift goes directly to our programmes. Payment happens on a secure gateway; we never see card details.',
      hi: 'आपका सहयोग सीधे कार्यक्रमों तक पहुँचता है। भुगतान सुरक्षित गेटवे पर होता है; कार्ड की जानकारी हम तक नहीं पहुँचती।',
    },
    open: true,
  },
};

export function defaultSiteConfig(env: Pick<Env, 'ORG_NAME'>): SiteConfig {
  const nav = (en: string, hi: string, href: string): NavItem => ({ label: { en, hi }, href });
  const n = T.en.nav;
  const h = T.hi.nav;
  return {
    version: 1,
    identity: {
      name: { en: 'AAS — Aspire Acquire Support', hi: 'AAS — आस्पायर अक्वायर सपोर्ट' },
      tagline: { en: 'Be the change you want to see.', hi: 'बदलाव वही बनो जो तुम दुनिया में देखना चाहते हो।' },
      logoMediaId: null,
    },
    header: {
      nav: [
        nav('About', 'हमारे बारे में', '/our-story'),
        nav(n.work, h.work, '/projects'),
        nav(n.events, h.events, '/events'),
        nav('Gallery', 'गैलरी', '/gallery'),
        nav('Team', 'टीम', '/people'),
        nav(n.join, h.join, '/join'),
        nav(n.support, h.support, '/support'),
        nav(n.impact, h.impact, '/impact'),
      ],
      donate: nav(T.en.donate, T.hi.donate, '/support'),
      announcement: { enabled: false, text: { en: '', hi: '' }, href: '' },
    },
    footer: {
      columns: FOOTER_GROUPS.map((g) => ({
        heading: { en: g.heading.en, hi: g.heading.hi },
        links: g.links.map(([slug, en, hi]) => nav(en, hi, `/${slug}`)),
      })),
      bottomLinks: [
        nav(T.en.footer.verify, T.hi.footer.verify, '/verify'),
        nav(n.transparency, h.transparency, '/transparency'),
        nav(n.contact, h.contact, '/contact'),
      ],
      socials: [
        { label: 'Instagram @ranashivpratapsingh', href: 'https://instagram.com/ranashivpratapsingh' },
        { label: 'Instagram @AAS_INDIA', href: 'https://instagram.com/AAS_INDIA' },
      ],
    },
    themes: { active: null, list: structuredClone(BUILT_IN_THEMES) },
    pages: structuredClone(DEFAULT_PAGES),
    strings: structuredClone(COPY_DEFAULTS),
  };
}

/** The palette a new theme starts from: the values in design/design-tokens.css. */
export const STARTING_PALETTE_LIGHT: Palette = {
  bg: '#f6f3ea', surface: '#ffffff', text: '#252d29', muted: '#4f5a54',
  brand: '#123b32', brandInk: '#ffffff', border: '#d5ddd3', focus: '#245a48',
};
export const STARTING_PALETTE_DARK: Palette = {
  bg: '#0f1613', surface: '#17211d', text: '#f6f3ea', muted: '#a9bbae',
  brand: '#8ba58c', brandInk: '#0f1613', border: '#2a3832', focus: '#a8d0b4',
};

export const BUILT_IN_THEMES: Record<string, Theme> = {
  'aas-evergreen': {
    name: 'AAS Evergreen',
    light: { ...STARTING_PALETTE_LIGHT },
    dark: { ...STARTING_PALETTE_DARK },
    fontSans: 'manrope',
    fontDisplay: 'playfair',
    radius: 14,
  },
  'sunlit-classroom': {
    name: 'Sunlit Classroom',
    light: { bg: '#faf8f5', surface: '#f2ede4', text: '#132238', muted: '#3d5a58', brand: '#8c4210', brandInk: '#ffffff', border: '#ded6c7', focus: '#245a48' },
    dark: { bg: '#171918', surface: '#242320', text: '#f7f1e8', muted: '#beb8ac', brand: '#f0b35a', brandInk: '#132238', border: '#3d3a34', focus: '#f0b35a' },
    fontSans: 'manrope',
    fontDisplay: 'fraunces',
    radius: 14,
  },
  'quiet-teal': {
    name: 'Quiet Teal',
    light: { bg: '#f8faf9', surface: '#ebf0ee', text: '#0f2f33', muted: '#3b6368', brand: '#0f5555', brandInk: '#ffffff', border: '#d2deda', focus: '#2e8b75' },
    dark: { bg: '#101918', surface: '#192523', text: '#f0f6f3', muted: '#b2c7c2', brand: '#79c9b6', brandInk: '#10211e', border: '#30423d', focus: '#79c9b6' },
    fontSans: 'inter',
    fontDisplay: 'fraunces',
    radius: 14,
  },
};

// ---------------------------------------------------------------- validation

export type ValidationResult = { ok: true; config: SiteConfig } | { ok: false; errors: string[] };

const HEX = /^#[0-9a-fA-F]{6}$/;
const THEME_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const PALETTE_KEYS: (keyof Palette)[] = ['bg', 'surface', 'text', 'muted', 'brand', 'brandInk', 'border', 'focus'];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export function validateSiteConfig(input: unknown): ValidationResult {
  const errors: string[] = [];
  if (!isObj(input)) return { ok: false, errors: ['The site settings are missing or malformed.'] };

  const text = (v: unknown, field: string, max: number, required = true): string => {
    const s = typeof v === 'string' ? v.trim() : '';
    if (s.length > max) errors.push(`${field} is longer than ${max} characters.`);
    if (required && !s) errors.push(`${field} cannot be empty.`);
    return s.slice(0, max);
  };
  const bilingual = (v: unknown, field: string, max: number, requiredEn = true): Bilingual => {
    const o = isObj(v) ? v : {};
    return { en: text(o.en, `${field} (English)`, max, requiredEn), hi: text(o.hi, `${field} (Hindi)`, max, false) };
  };
  const link = (v: unknown, field: string, requireHttps = false): string => {
    const s = typeof v === 'string' ? v.trim() : '';
    if (!s) return '';
    if (requireHttps ? !s.startsWith('https://') || !isSafeHref(s) : !isSafeHref(s)) {
      errors.push(`${field} must be a path on this site, or an https:// address.`);
    }
    return s;
  };
  const navItem = (v: unknown, field: string): NavItem => {
    const o = isObj(v) ? v : {};
    return { label: bilingual(o.label, `${field} label`, LIMITS.label), href: link(o.href, `${field} link`) || '/' };
  };
  const list = <T>(v: unknown, field: string, max: number, fn: (x: unknown, i: number) => T): T[] => {
    if (!Array.isArray(v)) {
      errors.push(`${field} must be a list.`);
      return [];
    }
    if (v.length > max) errors.push(`${field} can hold at most ${max} items.`);
    return v.slice(0, max).map((x, i) => fn(x, i));
  };

  // Identity
  const identity = isObj(input.identity) ? input.identity : {};
  const name = bilingual(identity.name, 'Organisation name', LIMITS.name);
  const tagline = bilingual(identity.tagline, 'Tagline', LIMITS.tagline, false);
  const logo = identity.logoMediaId;
  const logoMediaId = typeof logo === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(logo) ? logo : null;
  if (logo && !logoMediaId) errors.push('The logo must be chosen from the Photos library.');

  // Header
  const header = isObj(input.header) ? input.header : {};
  const ann = isObj(header.announcement) ? header.announcement : {};
  const announcement = {
    enabled: ann.enabled === true,
    text: bilingual(ann.text, 'Announcement', LIMITS.text, false),
    href: link(ann.href, 'Announcement link'),
  };
  if (announcement.enabled && !announcement.text.en) errors.push('The announcement needs English text when it is switched on.');

  // Footer
  const footer = isObj(input.footer) ? input.footer : {};
  const columns = list(footer.columns, 'Footer columns', LIMITS.columns, (c, i) => {
    const o = isObj(c) ? c : {};
    return {
      heading: bilingual(o.heading, `Footer column ${i + 1} heading`, LIMITS.label),
      links: list(o.links, `Footer column ${i + 1} links`, LIMITS.linksPerColumn, (x) => navItem(x, 'Footer link')),
    };
  });
  const socials = list(footer.socials, 'Social links', LIMITS.socials, (s) => {
    const o = isObj(s) ? s : {};
    return { label: text(o.label, 'Social link name', 40), href: link(o.href, 'Social link', true) };
  }).filter((s) => s.href);

  // Themes
  const themesIn = isObj(input.themes) ? input.themes : {};
  const themeList: Record<string, Theme> = {};
  const rawList = { ...BUILT_IN_THEMES, ...(isObj(themesIn.list) ? themesIn.list : {}) };
  const themeIds = Object.keys(rawList);
  if (themeIds.length > LIMITS.themes) errors.push(`At most ${LIMITS.themes} themes can be saved.`);
  for (const id of themeIds.slice(0, LIMITS.themes)) {
    if (!THEME_ID.test(id)) {
      errors.push(`Theme id "${id}" may use only lowercase letters, numbers and hyphens.`);
      continue;
    }
    const t = isObj(rawList[id]) ? (rawList[id] as Obj) : {};
    const name = text(t.name, `Theme "${id}" name`, 60);
    const palettes = (mode: 'light' | 'dark'): Palette => {
      const p = isObj(t[mode]) ? (t[mode] as Obj) : {};
      const out = {} as Palette;
      for (const k of PALETTE_KEYS) {
        const val = typeof p[k] === 'string' ? (p[k] as string).trim() : '';
        if (!HEX.test(val)) errors.push(`Theme "${name || id}" ${mode} colour "${k}" must be a six-digit hex value such as #0f5c4a.`);
        out[k] = HEX.test(val) ? val : '#000000';
      }
      for (const pair of contrastPairs(out)) {
        const ratio = contrastRatio(pair.a, pair.b);
        if (ratio < pair.min) {
          errors.push(`Theme "${name || id}" ${mode} mode: ${pair.name} is ${ratio.toFixed(2)}:1, needs ${pair.min}:1.`);
        }
      }
      return out;
    };
    const fontSans = t.fontSans as FontKey;
    const fontDisplay = t.fontDisplay as FontKey;
    if (!(fontSans in FONT_STACKS) || !(fontDisplay in FONT_STACKS)) errors.push(`Theme "${name || id}" uses a font that is not on the approved list.`);
    const radius = typeof t.radius === 'number' ? Math.round(t.radius) : NaN;
    if (!Number.isFinite(radius) || radius < 0 || radius > LIMITS.radius) errors.push(`Theme "${name || id}" corner radius must be between 0 and ${LIMITS.radius}.`);
    themeList[id] = {
      name,
      light: palettes('light'),
      dark: palettes('dark'),
      fontSans: (fontSans in FONT_STACKS ? fontSans : 'inter') as FontKey,
      fontDisplay: (fontDisplay in FONT_STACKS ? fontDisplay : 'fraunces') as FontKey,
      radius: Number.isFinite(radius) ? Math.min(LIMITS.radius, Math.max(0, radius)) : 14,
    };
  }
  const active = typeof themesIn.active === 'string' && themesIn.active ? themesIn.active : null;
  if (active && !themeList[active]) errors.push('The active theme does not exist in the saved themes.');

  // Pages: titles and introductions for the listing and form pages
  const pagesIn = isObj(input.pages) ? input.pages : {};
  const pages = {} as Record<string, TextPage | FormPage>;
  for (const key of TEXT_PAGE_KEYS) {
    if (!isObj(pagesIn[key])) {
      // Published before this page was editable: use the default.
      pages[key] = structuredClone(DEFAULT_PAGES[key]);
      continue;
    }
    const p = pagesIn[key] as Obj;
    pages[key] = {
      title: bilingual(p.title, `Page "${key}" title`, LIMITS.pageTitle, true),
      intro: bilingual(p.intro, `Page "${key}" introduction`, LIMITS.pageIntro, false),
    };
  }
  for (const key of FORM_PAGE_KEYS) {
    if (!isObj(pagesIn[key])) {
      pages[key] = structuredClone(DEFAULT_PAGES[key]);
      continue;
    }
    const p = pagesIn[key] as Obj;
    pages[key] = {
      title: bilingual(p.title, `Page "${key}" title`, LIMITS.pageTitle, true),
      intro: bilingual(p.intro, `Page "${key}" introduction`, LIMITS.pageIntro, false),
      open: p.open !== false,
    };
  }

  // Wording: every phrase, with the placeholders it allows
  const stringsIn = isObj(input.strings) ? input.strings : {};
  const strings = {} as Record<CopyKey, Bilingual>;
  for (const key of COPY_KEYS) {
    if (!(key in stringsIn)) {
      // Published before this phrase was editable: use the default.
      strings[key] = { ...COPY_DEFAULTS[key] };
      continue;
    }
    const b = bilingual(stringsIn[key], `Text "${key}"`, LIMITS.stringValue, true);
    for (const lang of ['en', 'hi'] as const) {
      for (const ph of placeholdersIn(b[lang])) {
        if (!COPY_VARS[key].includes(ph)) {
          errors.push(`Text "${key}" (${lang === 'en' ? 'English' : 'Hindi'}) may not use {${ph}}. Allowed: ${COPY_VARS[key].map((v) => `{${v}}`).join(', ') || 'none'}.`);
        }
      }
    }
    strings[key] = b;
  }

  // Header nav and donate button
  const navList = list(header.nav, 'Navigation', LIMITS.nav, (x) => navItem(x, 'Navigation'));
  const donateIn = isObj(header.donate) ? header.donate : {};
  const donate = navItem(donateIn, 'Donate button');

  const bottom = list(footer.bottomLinks, 'Footer bottom links', LIMITS.bottomLinks, (x) => navItem(x, 'Footer bottom link'));

  if (errors.length) return { ok: false, errors: [...new Set(errors)] };

  return {
    ok: true,
    config: {
      version: 1,
      identity: {
        name,
        tagline,
        logoMediaId,
      },
      header: { nav: navList, donate, announcement },
      footer: { columns, bottomLinks: bottom, socials },
      themes: { active, list: themeList },
      pages: pages as unknown as SiteConfig['pages'],
      strings,
    },
  };
}

// ---------------------------------------------------------------- rendering helpers

/** Picks the text for a language, falling back to English when Hindi is blank. */
export function pick(b: Bilingual, lang: Lang): string {
  return lang === 'hi' && b.hi ? b.hi : b.en;
}

/** The interface wording for a language, from the published configuration. */
export function copyOf(config: SiteConfig, lang: Lang): Copy {
  return resolveCopy(config.strings, lang);
}

/**
 * Turns a stored link into a URL for a language. "/events" becomes "/s/en/events".
 * Paths that already name the site, the verification page, media or files are used as they are.
 */
export function resolveHref(href: string, lang: Lang): string {
  if (/^\/(s\/|verify|media\/|files\/|sitemap\.xml|robots\.txt)/.test(href)) return href;
  if (href === '/') return `/s/${lang}`;
  if (href.startsWith('/')) return `/s/${lang}${href}`;
  return href;
}

const FONT_KEYS = Object.keys(FONT_STACKS) as FontKey[];
export const APPROVED_FONTS = FONT_KEYS;

function activeTheme(config: SiteConfig): Theme | undefined {
  const id = config.themes.active;
  return id ? config.themes.list[id] : undefined;
}

/** CSS for the visitor's selected theme. Only validated values and fixed font stacks are written. */
export function themeCss(config: SiteConfig): string {
  const vars = (p: Palette) =>
    `--color-bg:${p.bg};--color-surface:${p.surface};--color-text:${p.text};--color-muted:${p.muted};` +
    `--color-brand:${p.brand};--color-brand-ink:${p.brandInk};--color-border:${p.border};--color-focus:${p.focus};`;
  const shape = (th: Theme) =>
    `--font-sans:${FONT_STACKS[th.fontSans]};--font-display:${FONT_STACKS[th.fontDisplay]};` +
    `--radius:${th.radius}px;--radius-sm:${Math.max(2, th.radius - 6)}px;`;
  const active = activeTheme(config);
  const activeStyles = active ? `:root{${shape(active)}${vars(active.light)}}` : '';
  const paletteStyles = Object.entries(config.themes.list).map(([id, th]) =>
    `:root[data-palette="${id}"]:not([data-theme="dark"]){${shape(th)}${vars(th.light)}}` +
    `@media (prefers-color-scheme: dark){:root[data-palette="${id}"]:not([data-theme="light"]){${vars(th.dark)}}}` +
    `:root[data-palette="${id}"][data-theme="dark"]{${vars(th.dark)}}` +
    `#site-palette [data-palette-choice="${id}"] .palette-swatch{background:linear-gradient(135deg,${th.light.brand} 0 50%,${th.light.bg} 50%)}`
  ).join('');
  return activeStyles || paletteStyles ? `<style>${activeStyles}${paletteStyles}</style>` : '';
}

/**
 * Google Fonts stylesheet for the selectable themes, Devanagari fallbacks included.
 * The family names come from a fixed table, so nothing from the stored document reaches the URL.
 */
export function fontLinks(config: SiteConfig): string {
  const families = [...new Set(Object.values(config.themes.list).flatMap((th) => [...FONT_FAMILIES[th.fontSans], ...FONT_FAMILIES[th.fontDisplay]]))];
  if (families.length === 0) return '';
  // Written as HTML: the separators are &amp; inside the attribute.
  const query = families.map((f) => `family=${f.replace(/ /g, '+')}:wght@400;600;700`).join('&amp;');
  return (
    '<link rel="preconnect" href="https://fonts.googleapis.com">' +
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
    `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${query}&amp;display=swap">`
  );
}

// ---------------------------------------------------------------- loading

/** The published configuration, or the defaults if nothing has been published yet. */
export async function loadPublishedConfig(env: Pick<Env, 'DB' | 'ORG_NAME'>): Promise<SiteConfig> {
  const fallback = defaultSiteConfig(env);
  try {
    const row = await env.DB
      .prepare(`SELECT published_json FROM site_config WHERE id = 'site'`)
      .first<{ published_json: string | null }>();
    if (!row?.published_json) return fallback;
    const result = validateSiteConfig(JSON.parse(row.published_json));
    if (result.ok) return result.config;
    // Visitors get the defaults so the site stays up, but the owner's settings are not lost silently.
    console.error('Published site settings failed validation; serving defaults', result.errors);
    return fallback;
  } catch (err) {
    console.error('Published site settings could not be read; serving defaults', err);
    return fallback;
  }
}

/** The interface wording for a language, from the published configuration. */
export async function loadCopy(env: Pick<Env, 'DB' | 'ORG_NAME'>, lang: Lang): Promise<Copy> {
  return copyOf(await loadPublishedConfig(env), lang);
}
