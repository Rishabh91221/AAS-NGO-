import { escapeHtml } from '../lib/escape';
import type { Env } from '../types';
import { type Lang } from './defaults';
import { loadPublishedConfig, pick, resolveHref, type SiteConfig } from './config';

export type { Lang } from './defaults';

export function otherLangPath(lang: Lang, path: string): string {
  const target: Lang = lang === 'en' ? 'hi' : 'en';
  return `/s/${target}${path}`;
}

export interface LayoutOptions {
  env: Env;
  lang: Lang;
  title: string;
  description?: string;
  path: string; // path after /s/:lang, e.g. "/events"
  body: string;
  canonicalUrl?: string;
  extraHead?: string;
  extraScripts?: string;
  /** Used by the admin preview to render an unpublished draft. Public pages never set this. */
  site?: SiteConfig;
}

export async function layout(o: LayoutOptions): Promise<string> {
  const site = o.site ?? (await loadPublishedConfig(o.env));
  const paletteIds = Object.keys(site.themes.list);
  const defaultPalette = site.themes.active && site.themes.list[site.themes.active]
    ? site.themes.active
    : site.themes.list['aas-blueprint']
      ? 'aas-evergreen'
      : paletteIds[0] ?? '';
  const L = (b: { en: string; hi: string }) => pick(b, o.lang);
  const str = (k: keyof SiteConfig['strings']) => L(site.strings[k]);
  const home = `/s/${o.lang}`;
  const canonical = o.canonicalUrl ?? `${o.env.PUBLIC_BASE_URL.replace(/\/$/, '')}/s/${o.lang}${o.path}`;
  const name = L(site.identity.name) || o.env.ORG_NAME;
  const desc = o.description ?? '';
  const logo = site.identity.logoMediaId
    ? `<img class="logo-mark" src="/media/${escapeHtml(site.identity.logoMediaId)}" alt="" width="36" height="36">`
    : '';

  const unpublished = await unpublishedSlugs(o.env, o.lang);
  const live = (href: string) => {
    const slug = /^\/([a-z0-9-]+)$/.exec(href)?.[1];
    return !slug || !unpublished.has(slug);
  };

  const here = `/s/${o.lang}${o.path}`;
  const navHtml = site.header.nav
    .filter((i) => live(i.href))
    .map((i) => {
      const href = resolveHref(i.href, o.lang);
      const current = href === here ? ' aria-current="page"' : '';
      return `<li><a href="${escapeHtml(href)}"${current}>${escapeHtml(L(i.label))}</a></li>`;
    })
    .join('\n        ');
  const ann = site.header.announcement;
  const announce = ann.enabled
    ? `<div class="announce"><a href="${escapeHtml(resolveHref(ann.href || '/', o.lang))}">${escapeHtml(L(ann.text))}</a></div>`
    : '';
  const columns = site.footer.columns
    .map((col) => ({ ...col, links: col.links.filter((l) => live(l.href)) }))
    .filter((col) => col.links.length > 0)
    .map(
      (col) =>
        `<div><h2>${escapeHtml(L(col.heading))}</h2><ul>${col.links
          .map((l) => `<li><a href="${escapeHtml(resolveHref(l.href, o.lang))}">${escapeHtml(L(l.label))}</a></li>`)
          .join('')}</ul></div>`,
    )
    .join('\n        ');
  const bottom = site.footer.bottomLinks
    .filter((l) => live(l.href))
    .map((l) => `<a href="${escapeHtml(resolveHref(l.href, o.lang))}">${escapeHtml(L(l.label))}</a>`)
    .join(' · ');
  const socials = site.footer.socials
    .map((s) => `<a href="${escapeHtml(s.href)}" rel="noopener">${escapeHtml(s.label)}</a>`)
    .join(' · ');
  const tagline = L(site.identity.tagline);
  const registration = o.env.ORG_REG_NUMBER?.trim();
  const showRegistration = registration &&
    !['', 'REGISTRATION-NUMBER', 'TEST-REG-001'].includes(registration);
  const organisationLine = showRegistration
    ? `${name} · ${str('registration')}: ${registration}`
    : name;
  const paletteOptions = Object.entries(site.themes.list)
    .map(([id, theme]) => `
      <button type="button" class="palette-option" data-palette-choice="${escapeHtml(id)}" aria-pressed="${id === defaultPalette ? 'true' : 'false'}">
        <span class="palette-swatch" aria-hidden="true"></span>
        <span><strong>${escapeHtml(theme.name)}</strong><small>${o.lang === 'hi' ? 'रंग पैलेट' : 'Colour palette'}</small></span>
      </button>`)
    .join('');

  return `<!doctype html>
<html lang="${o.lang}" data-default-palette="${escapeHtml(defaultPalette)}" data-palette-ids="${escapeHtml(paletteIds.join(','))}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <script src="/theme-init.js"></script>
  <title>${escapeHtml(o.title)} | ${escapeHtml(name)}</title>
  ${desc ? `<meta name="description" content="${escapeHtml(desc)}">` : ''}
  <link rel="canonical" href="${escapeHtml(canonical)}">
  ${jsonLd({
    '@context': 'https://schema.org',
    '@type': 'NGO',
    name,
    url: o.env.PUBLIC_BASE_URL,
    ...(tagline ? { description: tagline } : {}),
    inLanguage: o.lang,
  })}
  <link rel="alternate" hreflang="en" href="${escapeHtml(o.env.PUBLIC_BASE_URL)}/s/en${escapeHtml(o.path)}">
  <link rel="alternate" hreflang="hi" href="${escapeHtml(o.env.PUBLIC_BASE_URL)}/s/hi${escapeHtml(o.path)}">
  <link rel="stylesheet" href="/site.css">
  <link rel="stylesheet" href="/theme.css">
  ${o.extraHead ?? ''}
</head>
<body>
  <a class="skip" href="#main">${escapeHtml(str('skip'))}</a>
  ${announce}
  <header class="site-header">
    <div class="wrap bar">
      <a class="logo" href="${home}">${logo}<span>${escapeHtml(name)}</span></a>
      <nav id="site-nav" aria-label="Main"><ul>
        ${navHtml}
        <li class="lang-item"><a class="lang" href="${otherLangPath(o.lang, o.path)}" hreflang="${o.lang === 'en' ? 'hi' : 'en'}">${o.lang === 'en' ? 'हिन्दी' : 'English'}</a></li>
      </ul></nav>
      <div class="bar-actions">
        <button type="button" class="theme-toggle" data-theme-toggle aria-label="${o.lang === 'hi' ? 'थीम बदलें' : 'Toggle dark mode'}" aria-pressed="false" title="${o.lang === 'hi' ? 'थीम बदलें' : 'Toggle dark mode'}"><svg class="i i-moon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"/></svg><svg class="i i-sun" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg><svg class="i i-system" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z"/></svg></button>
        <button type="button" class="palette-toggle" data-palette-open aria-haspopup="dialog" aria-controls="site-palette" aria-label="${o.lang === 'hi' ? 'रंग पैलेट चुनें' : 'Choose colour palette'}" title="${o.lang === 'hi' ? 'रंग पैलेट चुनें' : 'Choose colour palette'}"><span class="palette-mark" aria-hidden="true"></span></button>
        <button type="button" class="btn btn--ghost btn--sm search-toggle" data-dialog-open="site-search" aria-haspopup="dialog">${o.lang === 'hi' ? 'खोजें' : 'Search'}</button>
        <a class="btn btn-primary" href="${escapeHtml(resolveHref(site.header.donate.href, o.lang))}">${escapeHtml(L(site.header.donate.label))}</a>
        <button type="button" class="menu-toggle" aria-expanded="false" aria-controls="site-nav"
          data-open="${escapeHtml(str('menuOpen'))}" data-close="${escapeHtml(str('menuClose'))}">${escapeHtml(str('menuOpen'))}</button>
      </div>
    </div>
  </header>
  <main id="main">
    ${o.body}
  </main>
  <footer class="site-footer">
    <div class="wrap footer-grid">
      <p>${escapeHtml(organisationLine)}</p>
      ${tagline ? `<p class="muted">${escapeHtml(tagline)}</p>` : ''}
      ${columns ? `<nav class="footer-links" aria-label="${escapeHtml(str('siteLinks'))}">
        ${columns}
      </nav>` : ''}
      <p>${bottom}</p>
      ${socials ? `<p>${socials}</p>` : ''}
      <p>© ${new Date().getUTCFullYear()} ${escapeHtml(name)}. ${escapeHtml(str('rights'))}</p>
    </div>
  </footer>
  <dialog id="site-search" class="search-dialog" data-dismissable aria-labelledby="site-search-title">
    <div class="search-dialog__body">
      <div class="search-dialog__head">
        <h2 id="site-search-title">${o.lang === 'hi' ? 'साइट में खोजें' : 'Search the site'}</h2>
        <button type="button" class="btn btn--ghost btn--sm" data-dialog-close>${o.lang === 'hi' ? 'बंद करें' : 'Close'}</button>
      </div>
      <label class="field__label" for="site-search-input">${o.lang === 'hi' ? 'पृष्ठ खोजें' : 'Search pages'}</label>
      <input id="site-search-input" class="input" type="search" role="combobox" aria-expanded="true" aria-controls="site-search-results" aria-autocomplete="list" autocomplete="off">
      <p id="site-search-status" class="field__hint" role="status"></p>
      <ul id="site-search-results" class="search-results" role="listbox" aria-label="${o.lang === 'hi' ? 'परिणाम' : 'Results'}"></ul>
    </div>
  </dialog>
  <dialog id="site-palette" class="palette-dialog" data-dismissable aria-labelledby="site-palette-title">
    <div class="palette-dialog__head">
      <div>
        <h2 id="site-palette-title">${o.lang === 'hi' ? 'अपना रंग रूप चुनें' : 'Choose your colour palette'}</h2>
        <p class="muted">${o.lang === 'hi' ? 'यह चुनाव केवल इस डिवाइस पर सहेजा जाएगा।' : 'Your choice is saved on this device.'}</p>
      </div>
      <button type="button" class="btn btn--ghost btn--sm" data-dialog-close>${o.lang === 'hi' ? 'बंद करें' : 'Close'}</button>
    </div>
    <div class="palette-options" role="group" aria-label="${o.lang === 'hi' ? 'रंग पैलेट' : 'Colour palettes'}">
      ${paletteOptions}
    </div>
  </dialog>
  ${engagementMarkup(o.lang)}
  <script src="/site-menu.js" defer></script>
  <script src="/site-ui.js" defer></script>
  <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
  ${o.extraScripts ?? ''}
</body>
</html>`;
}

async function unpublishedSlugs(env: Env, lang: Lang): Promise<Set<string>> {
  try {
    const rs = await env.DB.prepare('SELECT slug, published_at FROM pages WHERE lang = ? AND archived_at IS NULL')
      .bind(lang)
      .all<{ slug: string; published_at: number | null }>();
    return new Set((rs.results ?? []).filter((r) => r.published_at == null).map((r) => r.slug));
  } catch {
    return new Set();
  }
}

export function jsonLd(data: Record<string, unknown>): string {
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

/** Rotating message strip and a timed pop-up. Copy comes from the content already in the site. */
export function engagementMarkup(lang: Lang): string {
  const hi = lang === 'hi';
  const messages = hi
    ? [
        'हर रविवार, स्वयंसेवक नाइनी ब्रिज के नीचे बच्चों को पढ़ना, लिखना और सपने देखना सिखाते हैं।',
        'आज हर रविवार सौ से अधिक बच्चे हमारे साथ पढ़ते, लिखते, अंग्रेज़ी सीखते और मुस्कुराते हैं।',
        'हमने कुछ स्वयंसेवकों और नीले तिरपाल से शुरुआत की। आपका सहयोग कक्षाएँ चलाए रखता है।',
        'शिक्षित करें · सशक्त बनाएँ · उत्थान करें',
        'समय या सहयोग दें। रविवार में स्वयंसेवा करें या Cashfree से सुरक्षित सहयोग दें।',
      ]
    : [
        'Every Sunday, volunteers teach children below Naini Bridge to read, write and dream.',
        'Today more than 100 children sit with us every Sunday to read, write, learn English and smile.',
        'We started with a few volunteers and a blue tarp. Your support keeps the classes going.',
        'Educate. Empower. Uplift.',
        'Give time or support: volunteer for a Sunday, or give securely through Cashfree.',
      ];
  const close = hi ? 'बंद करें' : 'Close';
  const popupTitle = hi ? 'हम सिर्फ सामान नहीं देते — हम समय, प्यार और विश्वास देते हैं।' : 'We don’t just give things — we give time, love and confidence.';
  const popupBody = hi ? 'इस रविवार हमारे साथ जुड़ें।' : 'Be part of it this Sunday.';
  const volunteer = hi ? 'स्वयंसेवक बनें' : 'Volunteer or join';
  const support = hi ? 'AAS को सहयोग दें' : 'Support AAS';
  return `<aside class="engage-strip" data-engage-strip hidden data-messages="${escapeHtml(JSON.stringify(messages))}" aria-label="${hi ? 'AAS के संदेश' : 'Messages from AAS'}">
    <p class="engage-strip__text" data-engage-text></p>
    <button type="button" class="engage-strip__close" data-engage-strip-close aria-label="${escapeHtml(close)}">×</button>
  </aside>
  <aside class="engage-popup" data-engage-popup hidden role="complementary" aria-labelledby="engage-popup-title">
    <button type="button" class="engage-popup__close" data-engage-popup-close aria-label="${escapeHtml(close)}">×</button>
    <h2 id="engage-popup-title">${escapeHtml(popupTitle)}</h2>
    <p>${escapeHtml(popupBody)}</p>
    <div class="engage-popup__actions">
      <a class="btn btn-primary" href="/s/${lang}/support">${escapeHtml(support)}</a>
      <a class="btn" href="/s/${lang}/join">${escapeHtml(volunteer)}</a>
    </div>
  </aside>`;
}
