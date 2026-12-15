import { bumpFormMetric, bumpMetric, type FormName } from '../analytics/metrics';
// Public pages. Only published content is ever read here, and every value is escaped.
// Titles, introductions, form settings and interface wording come from the published site settings.
import { Hono, type Context } from 'hono';
import type { Env } from '../types';
import { escapeHtml, isValidLang, isValidSlug } from '../lib/escape';
import { parseStoredBlocks } from '../studio/blocks';
import { renderFeeds, renderPageBlocks } from '../studio/render';
import { copyOf, loadPublishedConfig, pick, themeCss, type SiteConfig } from './config';
import type { Copy } from './copy';
import { servePublicAttachment } from '../api/attachments';
import { clientIp, rateLimit } from '../security/ratelimit';
import { jsonLd, layout, type Lang } from './layout';
import { formsHtml } from './forms';
import { serveMedia } from '../api/media';
import { verifyTurnstile } from '../security/turnstile';
import { isValidEmail, isValidName, isValidPhone, clampText } from '../lib/validate';
import { randomToken } from '../lib/crypto';
import { logAudit } from '../audit';
import { fill } from './copy';
import { renderPublicEntry } from './entries';

type Bindings = { Bindings: Env };
export const sitePages = new Hono<Bindings>();

const pick2 = (lang: Lang, en: string | null, hi: string | null): string => (lang === 'hi' && hi ? hi : en ?? '');
const fmtDate = (unix: number, lang: Lang) =>
  new Date(unix * 1000).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });

// Plain public addresses. These run before static assets and remain stable if navigation names change.
const PUBLIC_ALIASES: Record<string, string> = {
  '/about': '/s/en/our-story',
  '/mission': '/s/en/mission',
  '/vision': '/s/en/vision',
  '/initiatives': '/s/en/projects',
  '/impact': '/s/en/impact',
  '/events': '/s/en/events',
  '/gallery': '/s/en/gallery',
  '/stories': '/s/en/stories',
  '/news': '/s/en/stories',
  '/volunteer': '/s/en/join',
  '/get-involved': '/s/en/join',
  '/support': '/s/en/support',
  '/donate': '/s/en/support',
  '/team': '/s/en/people',
  '/reports': '/s/en/transparency',
  '/contact': '/s/en/contact',
  '/privacy': '/s/en/privacy',
  '/terms': '/s/en/terms',
};
for (const [from, to] of Object.entries(PUBLIC_ALIASES)) {
  sitePages.get(from, (c) => c.redirect(to, 301));
}

const paragraphs = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');

function langOr404(lang: string): Lang | null {
  return isValidLang(lang) ? lang : null;
}

/** The published settings and interface wording for one request. */
async function siteFor(env: Env, lang: Lang): Promise<{ cfg: SiteConfig; t: Copy }> {
  const cfg = await loadPublishedConfig(env);
  return { cfg, t: copyOf(cfg, lang) };
}

// Generated from the published site configuration. It is static, cacheable CSS with no inline styles.
sitePages.get('/theme.css', async (c) => {
  const css = themeCss(await loadPublishedConfig(c.env)).replace(/^<style>|<\/style>$/g, '');
  return c.text(css, 200, {
    'Content-Type': 'text/css; charset=utf-8',
    'Cache-Control': 'public, max-age=300',
  });
});

// Home
sitePages.get('/s/:lang', async (c) => {
  const lang = langOr404(c.req.param('lang'));
  if (!lang) return c.notFound();
  const { t } = await siteFor(c.env, lang);
  const custom = await cmsPageIfPublished(c, lang, 'home');
  if (custom) return custom;
  const db = c.env.DB;
  const now = Math.floor(Date.now() / 1000);
  const events = await db
    .prepare(`SELECT slug, title_en, title_hi, venue, starts_at FROM events WHERE status = 'published' AND starts_at >= ? ORDER BY starts_at LIMIT 3`)
    .bind(now)
    .all<{ slug: string; title_en: string; title_hi: string | null; venue: string | null; starts_at: number }>();
  const projects = await db
    .prepare(`SELECT slug, title_en, title_hi, summary_en, summary_hi FROM projects WHERE status = 'published' ORDER BY updated_at DESC LIMIT 3`)
    .all<{ slug: string; title_en: string; title_hi: string | null; summary_en: string; summary_hi: string | null }>();

  const eventCards = events.results.map((e) => `
      <article class="card">
        <p class="eyebrow">${fmtDate(e.starts_at, lang)}</p>
        <h3><a href="/s/${lang}/events#${escapeHtml(e.slug)}">${escapeHtml(pick2(lang, e.title_en, e.title_hi))}</a></h3>
        <p class="muted">${escapeHtml(e.venue ?? '')}</p>
      </article>`).join('');
  const projectCards = projects.results.map((p) => `
      <article class="card">
        <h3><a href="/s/${lang}/projects/${escapeHtml(p.slug)}">${escapeHtml(pick2(lang, p.title_en, p.title_hi))}</a></h3>
        <p class="muted">${escapeHtml(pick2(lang, p.summary_en, p.summary_hi))}</p>
      </article>`).join('');

  const homeT = (en: string, hi: string) => (lang === 'hi' ? hi : en);
  const statCards = `<dl class="home-stats">
        <div class="home-stat"><dt>${homeT('Children every Sunday', 'हर रविवार बच्चे')}</dt><dd>100+</dd></div>
        <div class="home-stat"><dt>${homeT('Sunday classes held', 'आयोजित रविवार कक्षाएँ')}</dt><dd>50+</dd></div>
        <div class="home-stat"><dt>${homeT('Active volunteers', 'सक्रिय स्वयंसेवक')}</dt><dd>15+</dd></div>
        <div class="home-stat"><dt>${homeT('Books & notebooks given', 'दिए गए पुस्तकें और कॉपी')}</dt><dd>1000+</dd></div>
      </dl>`;
  const body = `
    <section class="home-hero">
      <div class="wrap home-hero__inner">
        <p class="eyebrow">${homeT('NGO · Prayagraj · Since 2024', 'NGO · प्रयागराज · वर्ष 2024 से')}</p>
          <h1>${homeT('Be the change<br>you want to see.', 'बदलाव वही बनो<br>जो तुम देखना चाहते हो।')}</h1>
          <p class="lead">${homeT('AAS — Aspire Acquire Support is a volunteer-led NGO working with underprivileged children in Prayagraj. Every Sunday we teach, feed, check health and give hope.', 'AAS एक स्वयंसेवक-नेतृत्व वाला संगठन है जो प्रयागराज के वंचित बच्चों के साथ काम करता है। हर रविवार हम पढ़ाते हैं, खाना खिलाते हैं, स्वास्थ्य जाँच करते हैं और आशा देते हैं।')}</p>
        <div class="actions">
          <a class="btn btn-primary btn--lg" href="/s/${lang}/support">${escapeHtml(t.donate)}</a>
          <a class="btn btn--lg" href="/s/${lang}/join">${homeT('Volunteer or join', 'स्वयंसेवक बनें')}</a>
        </div>
        ${statCards}
      </div>
    </section>
    <section class="home-mission wrap">
      <p class="home-kicker">${homeT('Who we are', 'हम कौन हैं')}</p>
      <p class="home-statement">${homeT('We educate, empower and uplift — and we account for what we do. We started with a few volunteers and a blue tarp. Today more than a hundred children sit with us every Sunday to read, write, learn English, do PT, and smile. We do not just give things — we give time, love and confidence.', 'हम शिक्षा देते हैं, सशक्त बनाते हैं और उत्थान करते हैं — और अपने काम का हिसाब देते हैं। हमने कुछ स्वयंसेवकों और नीले तिरपाल से शुरुआत की। आज हर रविवार सौ से अधिक बच्चे हमारे साथ पढ़ते, लिखते, अंग्रेज़ी सीखते, PT करते और मुस्कुराते हैं। हम केवल सामान नहीं देते — अपना समय, प्यार और विश्वास देते हैं।')}</p>
    </section>
    ${projects.results.length ? `<section class="home-block wrap" aria-labelledby="home-work">
      <div class="home-block__head"><h2 id="home-work">${homeT('Our work', 'हमारा काम')}</h2><a href="/s/${lang}/projects">${homeT('All programmes', 'सभी कार्यक्रम')}</a></div>
      <div class="cards">${projectCards}</div>
    </section>` : ''}
    ${events.results.length ? `<section class="home-block wrap" aria-labelledby="home-events">
      <div class="home-block__head"><h2 id="home-events">${homeT('Upcoming events', 'आगामी कार्यक्रम')}</h2><a href="/s/${lang}/events">${homeT('All events', 'सभी कार्यक्रम')}</a></div>
      <div class="cards">${eventCards}</div>
    </section>` : ''}
    <section class="home-cta wrap" aria-labelledby="home-cta">
      <div>
        <h2 id="home-cta">${homeT('Give time or support', 'समय या सहयोग दें')}</h2>
        <p>${homeT('Give time or support. Volunteers and donors make every programme possible. Support securely via Cashfree, or contact us on WhatsApp for UPI or pickup details.', 'समय या सहयोग दें। स्वयंसेवक और दाता हर कार्यक्रम को संभव बनाते हैं। Cashfree से सुरक्षित सहयोग दें, या UPI या सामान लेने के लिए WhatsApp से संपर्क करें।')}</p>
      </div>
      <div class="actions">
        <a class="btn btn-primary" href="/s/${lang}/support">${escapeHtml(t.donate)}</a>
        <a class="btn" href="/s/${lang}/join">${homeT('Volunteer or join', 'स्वयंसेवक बनें')}</a>
      </div>
    </section>`;

  return c.html(
    await layout({ env: c.env, lang, title: lang === 'hi' ? 'मुख्य पृष्ठ' : 'Home', path: '', body, description: 'AAS programmes, events and impact.' }),
  );
});

// Events
sitePages.get('/s/:lang/events', async (c) => {
  const lang = langOr404(c.req.param('lang'));
  if (!lang) return c.notFound();
  const { cfg, t } = await siteFor(c.env, lang);
  const page = cfg.pages.events;
  const rows = await c.env.DB
    .prepare(`SELECT slug, title_en, title_hi, description_en, description_hi, venue, starts_at FROM events WHERE status = 'published' ORDER BY starts_at DESC LIMIT 200`)
    .all<{ slug: string; title_en: string; title_hi: string | null; description_en: string; description_hi: string | null; venue: string | null; starts_at: number }>();
  const items = rows.results.map((e) => {
    const when = new Date(e.starts_at * 1000);
    const day = when.toLocaleDateString('en-IN', { day: 'numeric', timeZone: 'Asia/Kolkata' });
    const month = when.toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { month: 'short', timeZone: 'Asia/Kolkata' });
    return `
      <article class="event-row" id="${escapeHtml(e.slug)}">
        <div class="event-row__date" aria-hidden="true"><span class="event-row__day">${escapeHtml(day)}</span><span class="event-row__month">${escapeHtml(month)}</span></div>
        <div class="event-row__body">
          <p class="eyebrow">${fmtDate(e.starts_at, lang)}${e.venue ? ` · ${escapeHtml(e.venue)}` : ''}</p>
          <h2>${escapeHtml(pick2(lang, e.title_en, e.title_hi))}</h2>
          <p>${escapeHtml(pick2(lang, e.description_en, e.description_hi))}</p>
        </div>
      </article>`;
  }).join('');
  const title = pick(page.title, lang);
  const base = c.env.PUBLIC_BASE_URL.replace(/\/$/, '');
  const schema = jsonLd({
    '@context': 'https://schema.org',
    '@graph': rows.results.map((e) => ({
      '@type': 'Event',
      name: pick2(lang, e.title_en, e.title_hi),
      description: pick2(lang, e.description_en, e.description_hi),
      startDate: new Date(e.starts_at * 1000).toISOString(),
      ...(e.venue ? { location: { '@type': 'Place', name: e.venue } } : {}),
      url: `${base}/s/${lang}/events#${e.slug}`,
      inLanguage: lang,
      organizer: { '@type': 'NGO', name: c.env.ORG_NAME, url: base },
    })),
  });
  return c.html(
    await layout({
      env: c.env,
      lang,
      title,
      path: '/events',
      extraHead: rows.results.length ? schema : '',
      body: `${pageHero(title)}<section class="wrap article">${paragraphs(pick(page.intro, lang))}${items || `<p class="muted">${escapeHtml(t.eventsEmpty)}</p>`}</section>`,
    }),
  );
});

// Projects
sitePages.get('/s/:lang/projects', async (c) => {
  const lang = langOr404(c.req.param('lang'));
  if (!lang) return c.notFound();
  const { cfg, t } = await siteFor(c.env, lang);
  const page = cfg.pages.projects;
  const rows = await c.env.DB
    .prepare(`SELECT slug, title_en, title_hi, summary_en, summary_hi, location, beneficiaries FROM projects WHERE status = 'published' ORDER BY title_en`)
    .all<{ slug: string; title_en: string; title_hi: string | null; summary_en: string; summary_hi: string | null; location: string | null; beneficiaries: number }>();
  const cards = rows.results.map((p) => `
      <article class="card">
        <h3><a href="/s/${lang}/projects/${escapeHtml(p.slug)}">${escapeHtml(pick2(lang, p.title_en, p.title_hi))}</a></h3>
        <p class="muted">${escapeHtml(p.location ?? '')}</p>
        <p>${escapeHtml(pick2(lang, p.summary_en, p.summary_hi))}</p>
      </article>`).join('');
  const title = pick(page.title, lang);
  return c.html(
    await layout({
      env: c.env,
      lang,
      title,
      path: '/projects',
      body: `${pageHero(title)}<section class="wrap block">${paragraphs(pick(page.intro, lang))}${
        cards ? `<div class="cards">${cards}</div>` : `<p class="muted">${escapeHtml(t.projectsEmpty)}</p>`
      }</section>`,
    }),
  );
});

sitePages.get('/s/:lang/projects/:slug', async (c) => {
  const lang = langOr404(c.req.param('lang'));
  const slug = c.req.param('slug');
  if (!lang || !isValidSlug(slug)) return c.notFound();
  const { t } = await siteFor(c.env, lang);
  const p = await c.env.DB
    .prepare(`SELECT title_en, title_hi, summary_en, summary_hi, location, beneficiaries FROM projects WHERE slug = ? AND status = 'published'`)
    .bind(slug)
    .first<{ title_en: string; title_hi: string | null; summary_en: string; summary_hi: string | null; location: string | null; beneficiaries: number }>();
  if (!p) return c.notFound();
  const title = pick2(lang, p.title_en, p.title_hi);
  return c.html(
    await layout({
      env: c.env,
      lang,
      title,
      path: `/projects/${slug}`,
      body: `${pageHero(title, pick2(lang, p.summary_en, p.summary_hi), p.location ?? '')}<article class="wrap article">
        <p class="programme-reach"><strong>${p.beneficiaries.toLocaleString('en-IN')}</strong> ${escapeHtml(t.peopleReached)}</p>
      </article>
      <section class="wrap programme-cta" aria-labelledby="programme-cta-title">
        <div>
          <h2 id="programme-cta-title">${lang === 'hi' ? 'इस काम का समर्थन करें' : 'Help this work continue'}</h2>
          <p>${lang === 'hi' ? 'सहयोग और स्वयंसेवा से ऐसे कार्यक्रम चलते हैं।' : 'Donations and volunteer time make work like this possible.'}</p>
        </div>
        <div class="actions">
          <a class="btn btn-primary" href="/s/${lang}/support">${escapeHtml(t.donate)}</a>
          <a class="btn" href="/s/${lang}/join">${lang === 'hi' ? 'स्वयंसेवक बनें' : 'Volunteer or join'}</a>
          <a class="btn btn--ghost" href="/s/${lang}/projects">${lang === 'hi' ? 'सभी कार्यक्रम' : 'All programmes'}</a>
        </div>
      </section>`,
    }),
  );
});

// Impact: a published CMS page wins. Otherwise the page lists the approved impact figures.
sitePages.get('/s/:lang/impact', async (c) => {
  const lang = langOr404(c.req.param('lang'));
  if (!lang) return c.notFound();
  const cms = await cmsPageIfPublished(c, lang, 'impact');
  if (cms) return cms;
  const { cfg, t } = await siteFor(c.env, lang);
  const page = cfg.pages.impact;
  const figures = await renderFeeds(c.env.DB, ['impact'], t);
  const title = pick(page.title, lang);
  return c.html(
    await layout({
      env: c.env,
      lang,
      title,
      path: '/impact',
      body: `${pageHero(title)}<section class="wrap article">${paragraphs(pick(page.intro, lang))}${figures}</section>`,
    }),
  );
});

// Transparency is a CMS page.
sitePages.get('/s/:lang/transparency', async (c) => {
  const lang = langOr404(c.req.param('lang') ?? '');
  if (!lang) return c.notFound();
  const cms = await cmsContent(c, lang, 'transparency');
  const reports = await c.env.DB
    .prepare(`SELECT title, report_type, period_start, period_end, summary FROM reports WHERE review_status = 'approved' ORDER BY period_end DESC LIMIT 50`)
    .all<{ title: string; report_type: string; period_start: string; period_end: string; summary: string | null }>();
  const govern = await c.env.DB
    .prepare(`SELECT kind, title, meeting_date, body FROM governance_items WHERE review_status = 'approved' AND kind IN ('board_meeting', 'resolution', 'policy', 'annual_return') ORDER BY COALESCE(meeting_date, '') DESC, created_at DESC LIMIT 50`)
    .all<{ kind: string; title: string; meeting_date: string | null; body: string | null }>();
  const title = cms?.title ?? (lang === 'hi' ? 'पारदर्शिता' : 'Transparency');
  const body = cmsFrame(title, cms?.template ?? 'article', (cms?.content ?? '') + trustHtml(lang, reports.results, govern.results), cms?.hero);
  return c.html(await layout({ env: c.env, lang, title, path: '/transparency', body }));
});

// Stories: published only. Bodies are escaped paragraph by paragraph.
function storyParagraphs(text: string): string {
  return text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${escapeHtml(p)}</p>`).join('');
}

sitePages.get('/s/:lang/stories', async (c) => {
  const lang = langOr404(c.req.param('lang') ?? '');
  if (!lang) return c.notFound();
  const rows = await c.env.DB
    .prepare(`SELECT slug, title_en, title_hi, summary_en, summary_hi, updated_at AS published_at FROM stories WHERE review_status = 'approved' ORDER BY updated_at DESC LIMIT 100`)
    .all<{ slug: string; title_en: string; title_hi: string | null; summary_en: string; summary_hi: string | null; published_at: number }>();
  const cards = rows.results.map((s) => `
      <article class="card card--interactive">
        <p class="eyebrow">${fmtDate(s.published_at, lang)}</p>
        <h3><a href="/s/${lang}/stories/${escapeHtml(s.slug)}">${escapeHtml(pick2(lang, s.title_en, s.title_hi))}</a></h3>
        <p class="muted">${escapeHtml(pick2(lang, s.summary_en, s.summary_hi))}</p>
      </article>`).join('');
  const title = lang === 'hi' ? 'कहानियाँ' : 'Stories';
  const lead = lang === 'hi' ? 'हमारे कार्यक्रमों और उनसे जुड़े लोगों की कहानियाँ।' : 'Stories from our programmes and the people in them.';
  const list = cards
    ? `<div class="cards">${cards}</div>`
    : `<p class="muted">${lang === 'hi' ? 'अभी कोई कहानी प्रकाशित नहीं है।' : 'No stories have been published yet.'}</p>`;
  return c.html(await layout({ env: c.env, lang, title, path: '/stories', body: `${pageHero(title, lead)}<section class="wrap block">${list}</section>` }));
});

sitePages.get('/s/:lang/stories/:slug', async (c) => {
  const lang = langOr404(c.req.param('lang') ?? '');
  const slug = c.req.param('slug');
  if (!lang || !isValidSlug(slug)) return c.notFound();
  const s = await c.env.DB
    .prepare(`SELECT s.title_en, s.title_hi, s.summary_en, s.summary_hi, s.body_en, s.body_hi,
                     s.hero_media_id AS hero_id, m.alt_text_en AS hero_en, m.alt_text_hi AS hero_hi, s.updated_at
                FROM stories s LEFT JOIN media m ON m.id = s.hero_media_id
               WHERE s.slug = ? AND s.review_status = 'approved'`)
    .bind(slug)
    .first<{ title_en: string; title_hi: string | null; summary_en: string; summary_hi: string | null; body_en: string; body_hi: string | null; hero_id: string | null; hero_en: string | null; hero_hi: string | null; updated_at: number }>();
  if (!s) return c.notFound();
  const title = pick2(lang, s.title_en, s.title_hi);
  const image = s.hero_id ? { id: s.hero_id, alt: pick2(lang, s.hero_en ?? '', s.hero_hi) } : undefined;
  const base = c.env.PUBLIC_BASE_URL.replace(/\/$/, '');
  const modified = new Date(s.updated_at * 1000).toISOString();
  const article = jsonLd({
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: title,
    description: pick2(lang, s.summary_en, s.summary_hi),
    inLanguage: lang,
    dateModified: modified,
    datePublished: modified,
    mainEntityOfPage: `${base}/s/${lang}/stories/${slug}`,
    ...(s.hero_id ? { image: `${base}/media/${s.hero_id}` } : {}),
    author: { '@type': 'NGO', name: c.env.ORG_NAME },
    publisher: { '@type': 'NGO', name: c.env.ORG_NAME, url: base },
  });
  return c.html(await layout({
    env: c.env, lang, title, path: `/stories/${slug}`, extraHead: article,
    body: `${pageHero(title, pick2(lang, s.summary_en, s.summary_hi), '', image)}<article class="wrap article">${storyParagraphs(pick2(lang, s.body_en, s.body_hi))}</article>`,
  }));
});

// People: only profiles with recorded consent (enforced by the table). Volunteers are never listed here.
sitePages.get('/s/:lang/entries/:typeKey/:slug', async (c) => {
  const lang = langOr404(c.req.param('lang') ?? '');
  const typeKey = c.req.param('typeKey') ?? '';
  const slug = c.req.param('slug') ?? '';
  if (!lang || !/^[a-z0-9_-]{1,64}$/.test(typeKey) || !isValidSlug(slug)) return c.notFound();
  const html = await renderPublicEntry(c.env, lang, typeKey, slug);
  if (!html) return c.notFound();
  return c.html(html);
});

sitePages.get('/s/:lang/people', async (c) => {
  const lang = langOr404(c.req.param('lang') ?? '');
  if (!lang) return c.notFound();
  const rows = await c.env.DB
    .prepare(`SELECT p.id, p.name_en, p.name_hi, p.role_en, p.role_hi, p.bio_en, p.bio_hi,
                     p.photo_media_id AS photo_id, m.alt_text_en AS photo_en, m.alt_text_hi AS photo_hi
                FROM public_profiles p LEFT JOIN media m ON m.id = p.photo_media_id
               WHERE p.review_status = 'approved' ORDER BY p.sort_order, p.name_en LIMIT 200`)
    .all<{ id: string; name_en: string; name_hi: string | null; role_en: string; role_hi: string | null; bio_en: string | null; bio_hi: string | null; photo_id: string | null; photo_en: string | null; photo_hi: string | null }>();
  const cards = rows.results.map((p) => {
    const name = pick2(lang, p.name_en, p.name_hi);
    const photo = p.photo_id
      ? `<img src="/media/${escapeHtml(p.photo_id)}" alt="${escapeHtml(pick2(lang, p.photo_en ?? '', p.photo_hi))}" loading="lazy" decoding="async">`
      : `<div class="profile__initials" aria-hidden="true">${escapeHtml(name.charAt(0).toUpperCase())}</div>`;
    const bio = pick2(lang, p.bio_en ?? '', p.bio_hi);
    return `<article class="profile">${photo}<div><h3>${escapeHtml(name)}</h3><p class="eyebrow">${escapeHtml(pick2(lang, p.role_en, p.role_hi))}</p>${bio ? `<p>${escapeHtml(bio)}</p>` : ''}</div></article>`;
  }).join('');
  const title = lang === 'hi' ? 'लोग' : 'People';
  const lead = lang === 'hi' ? 'AAS का नेतृत्व और सहयोग करने वाले लोग, उनकी सहमति से।' : 'The people who lead and support AAS, shown with their consent.';
  const list = cards
    ? `<div class="profile-grid">${cards}</div>`
    : `<p class="muted">${lang === 'hi' ? 'अभी कोई प्रोफ़ाइल प्रकाशित नहीं है।' : 'No profiles have been published yet.'}</p>`;
  return c.html(await layout({ env: c.env, lang, title, path: '/people', body: `${pageHero(title, lead)}<section class="wrap block">${list}</section>` }));
});

// Gallery: only media with recorded consent is listed. Alt text is required on every image.
sitePages.get('/s/:lang/gallery', async (c) => {
  const lang = langOr404(c.req.param('lang') ?? '');
  if (!lang) return c.notFound();
  const cms = await cmsContent(c, lang, 'gallery');
  const rows = await c.env.DB
    .prepare(`SELECT id, alt_text_en, alt_text_hi FROM media WHERE consent_recorded = 1 AND consent_revoked_at IS NULL ORDER BY created_at DESC LIMIT 120`)
    .all<{ id: string; alt_text_en: string; alt_text_hi: string | null }>();
  const items = rows.results.map((m) => {
    const alt = escapeHtml(pick2(lang, m.alt_text_en, m.alt_text_hi));
    const id = escapeHtml(m.id);
    return `<a class="gallery-item" href="/media/${id}" data-lightbox data-alt="${alt}" data-caption="${alt}"><img src="/media/${id}" alt="${alt}" loading="lazy" decoding="async"></a>`;
  }).join('');
  const title = lang === 'hi' ? 'गैलरी' : 'Gallery';
  const lead = lang === 'hi'
    ? 'हमारे कार्यक्रमों की वे तस्वीरें जो सहमति से साझा की गई हैं।'
    : 'Photographs from our programmes, shared with consent.';
  const grid = items
    ? `<div class="gallery-grid" data-lightbox-group>${items}</div>`
    : `<p class="muted gallery-empty">${lang === 'hi' ? 'अभी कोई तस्वीर नहीं है।' : 'No photographs have been published yet.'}</p>`;
  const body = `${pageHero(title, lead)}<section class="wrap article">${cms?.content ?? ''}${grid}</section>`;
  return c.html(await layout({ env: c.env, lang, title, path: '/gallery', body }));
});

// Forms (join, contact, support)
sitePages.get('/s/:lang/join', async (c) => formPage(c, 'join'));
sitePages.get('/s/:lang/contact', async (c) => formPage(c, 'contact'));
sitePages.get('/s/:lang/support', async (c) => formPage(c, 'support'));

async function formPage(c: Context<Bindings>, form: 'join' | 'contact' | 'support'): Promise<Response> {
  const lang = langOr404(c.req.param('lang') ?? '');
  if (!lang) return c.notFound();
  const { cfg, t } = await siteFor(c.env, lang);
  const page = cfg.pages[form];
  const status = c.req.query('ok') ? 'ok' : c.req.query('error') ?? null;
  return c.html(
    await layout({
      env: c.env,
      lang,
      title: pick(page.title, lang),
      path: `/${form}`,
      body: formsHtml(form, { lang, siteKey: c.env.TURNSTILE_SITE_KEY, status, t, page }),
      extraScripts: form === 'support' ? '<script src="https://checkout.razorpay.com/v1/checkout.js"></script><script src="https://sdk.cashfree.com/js/v3/cashfree.js"></script><script src="/site-donate.js" defer></script>' : '',
    }),
  );
}

/**
 * A published CMS page, rendered with its template. Returns null when no such page is published,
 * so the caller can fall back (the homepage uses this first, then its built-in version).
 */
/** Shared page header: one visual pattern for every public page. */
function pageHero(title: string, lead = '', eyebrow = '', image?: { id: string; alt: string }): string {
  const photo = image
    ? `<img class="page-hero__image" src="/media/${escapeHtml(image.id)}" alt="${escapeHtml(image.alt)}" loading="eager" decoding="async" sizes="(max-width: 768px) 100vw, 1200px">`
    : '';
  return `<header class="page-hero${image ? ' page-hero--image' : ''}">${photo}<div class="wrap page-hero__inner">${eyebrow ? `<p class="eyebrow">${escapeHtml(eyebrow)}</p>` : ''}<h1>${escapeHtml(title)}</h1>${lead ? `<p class="lead">${escapeHtml(lead)}</p>` : ''}</div></header>`;
}

async function cmsContent(c: Context<Bindings>, lang: Lang, slug: string): Promise<{ title: string; template: string; content: string; hero?: { id: string; alt: string }; seoTitle: string | null; seoDescription: string | null; seoImageId: string | null } | null> {
  const page = await c.env.DB
    .prepare(
      `SELECT p.published_title AS title, p.published_body AS body, p.published_blocks AS blocks,
              COALESCE(p.published_template, 'article') AS template,
              p.published_hero_media_id AS hero_id, m.alt_text_en AS hero_en, m.alt_text_hi AS hero_hi,
              p.published_seo_title AS seo_title, p.published_seo_description AS seo_description, p.published_seo_image_media_id AS seo_image_id
         FROM pages p LEFT JOIN media m ON m.id = p.published_hero_media_id
        WHERE p.slug = ? AND p.lang = ? AND p.published_at IS NOT NULL AND p.archived_at IS NULL`,
    )
    .bind(slug, lang)
    .first<{ title: string; body: string; blocks: string | null; template: string; hero_id: string | null; hero_en: string | null; hero_hi: string | null; seo_title: string | null; seo_description: string | null; seo_image_id: string | null }>();
  if (!page) return null;
  const { t } = await siteFor(c.env, lang);
  // Pages built in the studio render their blocks; older pages render their text as paragraphs.
  const blocks = parseStoredBlocks(page.blocks);
  const content = blocks
    ? await renderPageBlocks(c.env.DB, blocks, t, lang)
    : paragraphs(page.body);
  const hero = page.hero_id ? { id: page.hero_id, alt: pick2(lang, page.hero_en ?? '', page.hero_hi) } : undefined;
  return { title: page.title, template: page.template, content, hero, seoTitle: page.seo_title, seoDescription: page.seo_description, seoImageId: page.seo_image_id };
}

/** Share tags for a page: the title, description and image used when someone shares the link. */
function seoHead(env: Env, title: string, description: string | null, imageId: string | null): string {
  const tags = [`<meta property="og:title" content="${escapeHtml(title)}">`];
  if (description) tags.push(`<meta property="og:description" content="${escapeHtml(description)}">`);
  if (imageId) tags.push(`<meta property="og:image" content="${escapeHtml(env.PUBLIC_BASE_URL)}/media/${escapeHtml(imageId)}">`);
  return tags.join('');
}

/** Templates set the frame only. Landing pages have no visible title; their sections carry the content. */
export function cmsFrame(title: string, template: string, content: string, hero?: { id: string; alt: string }): string {
  const safe = escapeHtml(title);
  if (template === 'landing') return `<div class="landing"><h1 class="sr-only">${safe}</h1>${content}</div>`;
  return `${pageHero(title, '', '', hero)}<article class="wrap article article--editorial${template === 'narrow' ? ' narrow' : ''}">${content}</article>`;
}

async function cmsPageIfPublished(c: Context<Bindings>, lang: Lang, slug: string): Promise<Response | null> {
  const cms = await cmsContent(c, lang, slug);
  if (!cms) return null;
  const path = slug === 'home' ? '' : `/${slug}`;
  return c.html(
    await layout({
      env: c.env,
      lang,
      title: cms.seoTitle || cms.title,
      path,
      description: cms.seoDescription ?? '',
      extraHead: seoHead(c.env, cms.seoTitle || cms.title, cms.seoDescription, cms.seoImageId),
      body: cmsFrame(cms.title, cms.template, cms.content, cms.hero),
    }),
  );
}

const REPORT_LABEL: Record<string, { en: string; hi: string }> = {
  annual: { en: 'Annual report', hi: 'वार्षिक रिपोर्ट' },
  quarterly: { en: 'Quarterly report', hi: 'त्रैमासिक रिपोर्ट' },
  donor: { en: 'Donor report', hi: 'दाता रिपोर्ट' },
  statutory: { en: 'Statutory filing', hi: 'वैधानिक दस्तावेज़' },
  other: { en: 'Report', hi: 'रिपोर्ट' },
};
const FALLBACK_REPORT_LABEL = { en: 'Report', hi: 'रिपोर्ट' };
const FALLBACK_GOVERNANCE_LABEL = { en: 'Policy', hi: 'नीति' };
const GOVERNANCE_LABEL: Record<string, { en: string; hi: string }> = {
  board_meeting: { en: 'Board meeting', hi: 'बोर्ड बैठक' },
  resolution: { en: 'Resolution', hi: 'संकल्प' },
  policy: { en: 'Policy', hi: 'नीति' },
  annual_return: { en: 'Annual return', hi: 'वार्षिक विवरण' },
};

/** Approved reports and governance records. Conflict declarations are personal and never listed publicly. */
function trustHtml(
  lang: Lang,
  reports: { title: string; report_type: string; period_start: string; period_end: string; summary: string | null }[],
  govern: { kind: string; title: string; meeting_date: string | null; body: string | null }[],
): string {
  const none = (en: string, hi: string) => `<p class="muted">${lang === 'hi' ? hi : en}</p>`;
  const reportItems = reports.map((r) => {
    const label = REPORT_LABEL[r.report_type] ?? FALLBACK_REPORT_LABEL;
    return `<li><span class="badge badge--brand">${escapeHtml(lang === 'hi' ? label.hi : label.en)}</span>
        <h3>${escapeHtml(r.title)}</h3>
        <p class="doc-meta">${escapeHtml(r.period_start)} – ${escapeHtml(r.period_end)}</p>
        ${r.summary ? `<p>${escapeHtml(r.summary)}</p>` : ''}</li>`;
  }).join('');
  const govItems = govern.map((g) => {
    const label = GOVERNANCE_LABEL[g.kind] ?? FALLBACK_GOVERNANCE_LABEL;
    return `<li><span class="badge badge--neutral">${escapeHtml(lang === 'hi' ? label.hi : label.en)}</span>
        <h3>${escapeHtml(g.title)}</h3>
        ${g.meeting_date ? `<p class="doc-meta">${escapeHtml(g.meeting_date)}</p>` : ''}
        ${g.body ? `<p>${escapeHtml(g.body)}</p>` : ''}</li>`;
  }).join('');
  return `
    <section class="trust-group" aria-labelledby="trust-reports">
      <h2 id="trust-reports">${lang === 'hi' ? 'रिपोर्ट' : 'Reports'}</h2>
      ${reports.length ? `<ul class="doc-list">${reportItems}</ul>` : none('No approved reports are published yet.', 'अभी कोई स्वीकृत रिपोर्ट प्रकाशित नहीं है।')}
    </section>
    <section class="trust-group" aria-labelledby="trust-governance">
      <h2 id="trust-governance">${lang === 'hi' ? 'शासन और नीतियाँ' : 'Governance and policies'}</h2>
      ${govern.length ? `<ul class="doc-list">${govItems}</ul>` : none('No approved governance records are published yet.', 'अभी कोई स्वीकृत शासन अभिलेख प्रकाशित नहीं है।')}
    </section>`;
}

async function cmsPage(c: Context<Bindings>, slug: string): Promise<Response> {
  const lang = langOr404(c.req.param('lang') ?? '');
  if (!lang) return c.notFound();
  return (await cmsPageIfPublished(c, lang, slug)) ?? c.notFound();
}

// Public files: approved owners only, always served as downloads.
sitePages.get('/files/:id', (c) => servePublicAttachment(c.env, c.req.param('id')));

// Unsubscribe from campaign email. The page language follows the language of the template that was sent.
// A visitor confirms with a button, so link scanners cannot unsubscribe anyone by opening the link.
async function unsubscribeLang(db: D1Database, token: string): Promise<{ email: string; lang: Lang } | null> {
  const row = await db
    .prepare(
      `SELECT r.email, t.lang FROM campaign_recipients r
         JOIN campaigns c ON c.id = r.campaign_id JOIN email_templates t ON t.id = c.template_id
        WHERE r.unsubscribe_token = ? LIMIT 1`,
    )
    .bind(token)
    .first<{ email: string; lang: string }>();
  return row ? { email: row.email, lang: row.lang === 'hi' ? 'hi' : 'en' } : null;
}

sitePages.get('/unsubscribe/:token', async (c) => {
  const found = await unsubscribeLang(c.env.DB, c.req.param('token'));
  if (!found) return c.notFound();
  const { t } = await siteFor(c.env, found.lang);
  const token = escapeHtml(c.req.param('token'));
  return c.html(
    await layout({
      env: c.env,
      lang: found.lang,
      title: t.unsubTitle,
      path: '/unsubscribe',
      body: `<article class="wrap article"><h1>${escapeHtml(t.unsubTitle)}</h1><p>${escapeHtml(fill(t.unsubAsk, { org: c.env.ORG_NAME }))}</p>
<form method="post" action="/unsubscribe/${token}"><button type="submit">${escapeHtml(t.unsubButton)}</button></form></article>`,
    }),
  );
});

sitePages.post('/unsubscribe/:token', async (c) => {
  const found = await unsubscribeLang(c.env.DB, c.req.param('token'));
  if (!found) return c.notFound();
  await c.env.DB.batch([
    c.env.DB.prepare(`INSERT OR IGNORE INTO email_suppressions (email, reason) VALUES (?, 'unsubscribed')`).bind(found.email),
    c.env.DB.prepare(`UPDATE campaign_recipients SET status = 'suppressed', reason = 'unsubscribed' WHERE email = ? AND status = 'pending'`).bind(found.email),
  ]);
  const { t } = await siteFor(c.env, found.lang);
  return c.html(
    await layout({
      env: c.env,
      lang: found.lang,
      title: t.unsubDoneTitle,
      path: '/unsubscribe',
      body: `<article class="wrap article"><h1>${escapeHtml(t.unsubDoneTitle)}</h1><p>${escapeHtml(fill(t.unsubDone, { org: c.env.ORG_NAME }))}</p></article>`,
    }),
  );
});

// Generic CMS page: /s/:lang/:slug (registered after the specific routes above).
sitePages.get('/s/:lang/:slug', async (c) => {
  const lang = langOr404(c.req.param('lang'));
  const slug = c.req.param('slug');
  if (!lang || !isValidSlug(slug)) return c.notFound();
  c.header('Cache-Control', 'public, max-age=60'); // a publish is visible within a minute; no purge needed
  return cmsPage(c, slug);
});

// Form submissions (form-encoded, with the Turnstile widget token).
sitePages.post('/s/forms/:form', async (c) => {
  const form = c.req.param('form');
  if (!['membership', 'volunteer', 'contact'].includes(form)) return c.notFound();
  const env = c.env;
  const data = await c.req.parseBody();
  const lang = data.lang === 'hi' ? 'hi' : 'en';
  // Membership and volunteer forms share the join page; contact has its own.
  const page = form === 'contact' ? 'contact' : 'join';
  const back = `/s/${lang}/${page}`;
  // Counts only: a refused submission is counted as rejected, with no details kept.
  const refuse = async (reason: string) => {
    await bumpFormMetric(env.DB, form as FormName, 'rejected');
    return c.redirect(`${back}?error=${reason}`, 303);
  };
  const ip = clientIp(c.req.raw);
  const limit = await rateLimit(env.KV, `form-${form}`, ip, 8, 10 * 60);
  if (!limit.allowed) return c.redirect(`${back}?error=rate_limited`, 303);

  const { cfg } = await siteFor(env, lang);
  if (!cfg.pages[page].open) return c.redirect(`${back}?error=form_closed`, 303);

  const turnstile = await verifyTurnstile(env, typeof data['cf-turnstile-response'] === 'string' ? data['cf-turnstile-response'] : null, ip);
  if (!turnstile.ok) return refuse('verification_failed');

  const name = clampText(str(data.name), 120);
  const email = str(data.email).trim().toLowerCase();
  const phone = clampText(str(data.phone), 20);
  if (!isValidName(name)) return refuse('invalid_name');
  if (!isValidEmail(email)) return refuse('invalid_email');
  if (!isValidPhone(phone)) return refuse('invalid_phone');
  const id = randomToken(12);

  const statements = [];
  let notificationType = '';
  if (form === 'membership') {
    const type = str(data.membership_type);
    if (!['individual', 'family', 'student', 'corporate'].includes(type)) return refuse('invalid_type');
    const consent = data.consent_listing === 'yes' ? 1 : 0;
    statements.push(env.DB.prepare('INSERT INTO members (id, name, email, phone, membership_type, consent_public_listing) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, name, email, phone || null, type, consent));
    notificationType = 'member.applied';
  } else if (form === 'volunteer') {
    statements.push(env.DB.prepare('INSERT INTO volunteers (id, name, email, phone, skills, availability) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, name, email, phone || null, clampText(str(data.skills), 500), clampText(str(data.availability), 200)));
    notificationType = 'volunteer.applied';
  } else {
    const message = clampText(str(data.message), 3000);
    if (message.length < 5) return refuse('message_required');
    statements.push(env.DB.prepare('INSERT INTO contact_messages (id, name, email, message) VALUES (?, ?, ?, ?)')
      .bind(id, name, email, message));
    notificationType = 'contact.received';
  }
  if (env.OPS_NOTIFICATION_EMAIL) {
    statements.push(env.DB.prepare('INSERT INTO event_outbox(id, event_type, payload) VALUES (?, ?, ?)')
      .bind(randomToken(12), notificationType, JSON.stringify({ eventType: notificationType, recordId: id })));
  }
  await env.DB.batch(statements);
  await bumpFormMetric(env.DB, form as FormName, 'submitted');
  if (form === 'membership') await bumpMetric(env.DB, 'membership.applied');
  if (form === 'contact') await bumpMetric(env.DB, 'contact.received');
  await logAudit(env.DB, { actorId: null, action: `public.${form}`, entity: form, entityId: id });
  return c.redirect(`${back}?ok=1`, 303);
});

// Verification of issued documents: public, rate limited, shows no more than needed.
sitePages.get('/verify/:code', async (c) => {
  const ip = clientIp(c.req.raw);
  const limit = await rateLimit(c.env.KV, 'verify', ip, 60, 10 * 60);
  if (!limit.allowed) return c.text('Too many requests', 429);

  const code = c.req.param('code');
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(code)) return c.notFound();
  const doc = await c.env.DB
    .prepare('SELECT type, number, subject_name, status, issued_at, revoked_at FROM documents WHERE verification_code = ?')
    .bind(code)
    .first<{ type: string; number: string; subject_name: string; status: string; issued_at: number; revoked_at: number | null }>();

  const body = doc
    ? `<section class="wrap article">
        <h1>${doc.status === 'valid' ? 'Verified' : 'Revoked'}</h1>
        <dl class="details">
          <dt>Document number</dt><dd>${escapeHtml(doc.number)}</dd>
          <dt>Type</dt><dd>${escapeHtml(doc.type.replace(/_/g, ' '))}</dd>
          <dt>Issued to</dt><dd>${escapeHtml(maskName(doc.subject_name))}</dd>
          <dt>Issued on</dt><dd>${fmtDate(doc.issued_at, 'en')}</dd>
          <dt>Status</dt><dd>${doc.status === 'valid' ? 'Valid' : `Revoked${doc.revoked_at ? ` on ${fmtDate(doc.revoked_at, 'en')}` : ''}`}</dd>
        </dl>
      </section>`
    : `<section class="wrap article"><h1>Not found</h1><p>No document matches this code. Check the code printed on the document, or contact the office.</p></section>`;

  return c.html(await layout({ env: c.env, lang: 'en', title: 'Verify a document', path: '/verify', body }));
});

// Media: public delivery, only for photos with recorded consent.
sitePages.get('/media/:id', (c) => serveMedia(c.env, c.req.param('id')));
sitePages.get('/media/:id/:variant', (c) => serveMedia(c.env, c.req.param('id'), c.req.param('variant')));

// SEO
sitePages.get('/robots.txt', (c) =>
  c.text(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /verify/\nSitemap: ${c.env.PUBLIC_BASE_URL}/sitemap.xml\n`),
);

sitePages.get('/sitemap.xml', async (c) => {
  const base = c.env.PUBLIC_BASE_URL.replace(/\/$/, '');
  const statics = ['', '/events', '/projects', '/join', '/contact', '/support', '/impact', '/transparency', '/stories', '/people', '/gallery'];
  const projects = await c.env.DB.prepare(`SELECT slug FROM projects WHERE status = 'published'`).all<{ slug: string }>();
  const stories = await c.env.DB.prepare(`SELECT slug FROM stories WHERE review_status = 'approved'`).all<{ slug: string }>();
  const pages = await c.env.DB.prepare(`SELECT DISTINCT slug, lang FROM pages WHERE published_at IS NOT NULL AND archived_at IS NULL`).all<{ slug: string; lang: Lang }>();
  const urls: string[] = [];
  for (const lang of ['en', 'hi'] as const) {
    for (const s of statics) urls.push(`${base}/s/${lang}${s}`);
    for (const p of projects.results) urls.push(`${base}/s/${lang}/projects/${p.slug}`);
    for (const story of stories.results) urls.push(`${base}/s/${lang}/stories/${story.slug}`);
  }
  for (const p of pages.results) urls.push(`${base}/s/${p.lang}/${p.slug}`);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${escapeHtml(u)}</loc></url>`)
    .join('\n')}\n</urlset>\n`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
});

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

/** Shows the first letter of each name part, e.g. "R*** K***". Enough to recognise, not to reuse. */
export function maskName(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => `${part.charAt(0)}${'*'.repeat(Math.max(2, part.length - 1))}`)
    .join(' ');
}
