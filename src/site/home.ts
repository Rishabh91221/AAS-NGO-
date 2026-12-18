import { escapeHtml } from '../lib/escape';
import type { Lang } from './defaults';
import type { Copy } from './copy';
import type { HomeLists } from './home-lists';
import { scene, type Scene } from './art';

/*
 * Homepage, built to the AAS blueprint section order. Content (stories, activities, news,
 * locations, films, founder message, figures beyond the ones already on the site) is invented for
 * layout and must be replaced with verified AAS material before launch. Illustrations stand in for
 * photographs until consented photos are supplied.
 */

export type HomeEvent = { slug: string; title_en: string; title_hi: string | null; starts_at: number; venue: string | null }; // Unix seconds
export type HomeProject = { slug: string; title_en: string; title_hi: string | null; summary_en: string; summary_hi: string | null };

type Bi = [string, string]; // [English, Hindi]

const pickLang = (lang: Lang, [en, hi]: Bi) => escapeHtml(lang === 'hi' ? hi : en);


const t = (lang: Lang, b: Bi) => pickLang(lang, b);
const e = (s: string) => escapeHtml(s);

function fmt(unix: number, lang: Lang): string {
  try {
    return new Date(unix * 1000).toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  } catch {
    return String(unix);
  }
}

function section(id: string, kicker: string, title: string, body: string, cls = ''): string {
  return `
  <section class="hp-section wrap ${cls}" id="${id}" aria-labelledby="${id}-title">
    <header class="hp-head reveal"><p class="hp-kicker">${escapeHtml(kicker)}</p><h2 id="${id}-title">${escapeHtml(title)}</h2></header>
    ${body}
  </section>`;
}

export function homeBody(lang: Lang, data: { events: HomeEvent[]; projects: HomeProject[] }, c: Copy, lists: HomeLists): string {
  const L = (en: string, hi: string) => escapeHtml(lang === 'hi' ? hi : en);

  // The saved homepage lists, in the shapes the layout below uses.
  const bl = (v: unknown) => v as { en: string; hi: string };
  const copy = {
    slides: lists.slides.map((x) => [bl(x.caption).en, bl(x.caption).hi, String(x.art)] as [string, string, string]),
    reality: lists.reality.map((x) => [bl(x.title).en, bl(x.title).hi, bl(x.body).en, bl(x.body).hi] as [string, string, string, string]),
    phil: lists.philosophy.map((x) => [bl(x.title).en, bl(x.title).hi, bl(x.body).en, bl(x.body).hi] as [string, string, string, string]),
    impact: lists.impact.map((x) => [Number(x.value), String(x.suffix), bl(x.label).en, bl(x.label).hi, bl(x.detail).en, bl(x.detail).hi] as [number, string, string, string, string, string]),
    activities: lists.activities.map((x) => [String(x.category), [bl(x.title).en, bl(x.title).hi], [bl(x.body).en, bl(x.body).hi]] as [string, [string, string], [string, string]]),
    stories: lists.stories.map((x) => [bl(x.title).en, bl(x.title).hi, bl(x.body).en, bl(x.body).hi, bl(x.outcome).en, bl(x.outcome).hi] as [string, string, string, string, string, string]),
    films: lists.films.map((x) => [bl(x.title).en, bl(x.title).hi, String(x.duration)] as [string, string, string]),
    places: lists.places.map((x) => [bl(x.name).en, bl(x.name).hi, bl(x.note).en, bl(x.note).hi, Number(x.x), Number(x.y)] as [string, string, string, string, number, number]),
    gallery: lists.gallery.map((x) => [String(x.image) as Scene, String(x.category), bl(x.caption).en, bl(x.caption).hi] as [Scene, string, string, string]),
    volSkills: lists.volSkills.map((x) => [bl(x.label).en, bl(x.label).hi] as [string, string]),
    volSteps: lists.volSteps.map((x) => [bl(x.label).en, bl(x.label).hi] as [string, string]),
    trans: lists.transparency.map((x) => [bl(x.title).en, bl(x.title).hi, bl(x.body).en, bl(x.body).hi] as [string, string, string, string]),
    news: lists.news.map((x) => [bl(x.tag).en, bl(x.tag).hi, bl(x.title).en, bl(x.title).hi, bl(x.body).en, bl(x.body).hi] as [string, string, string, string, string, string]),
  };
  const filterDefs: [string, string][] = [['all', c.homeFilterAll], ['education', c.homeFilterEducation], ['health', c.homeFilterHealth], ['community', c.homeFilterCommunity]];
  const gallFilterDefs: [string, string][] = [['all', c.homeGallFilterAll], ['classes', c.homeGallFilterClasses], ['community', c.homeGallFilterCommunity]];
  const next = data.events.find((ev) => ev.starts_at * 1000 > Date.now());
  const up = next ? String(next.starts_at * 1000) : '';
  const upTitle = next ? (lang === 'hi' ? next.title_hi ?? next.title_en : next.title_en) : L('Next Sunday session', 'अगला रविवार सत्र');

  const slides = copy.slides.map(([en, hi, art], i) => `
      <div class="hp-slide${i === 0 ? ' is-active' : ''}" data-slide aria-hidden="${i === 0 ? 'false' : 'true'}">
        <div class="hp-slide__art">${scene(art as Parameters<typeof scene>[0])}</div>
        <p class="hp-slide__caption">${t(lang, [en, hi])}</p>
      </div>`).join('');
  const dots = copy.slides.map((_, i) => `<button type="button" class="hp-dot${i === 0 ? ' is-active' : ''}" data-slide-dot="${i}" aria-label="${L('Slide', 'स्लाइड')} ${i + 1}"></button>`).join('');

  const hero = `
  <section class="hp-hero" aria-label="${L('Introduction', 'परिचय')}" data-slider>
    <div class="hp-hero__slides">${slides}</div>
    <div class="hp-hero__veil" aria-hidden="true"></div>
    <div class="wrap hp-hero__inner">
      <p class="hp-kicker hp-kicker--light">${e(c.homeHeroKicker)}</p>
      <h1>${e(c.homeHeroTitle)}</h1>
      <p class="hp-hero__lead">${e(c.homeHeroLead)}</p>
      <div class="hp-actions">
        <a class="btn btn-primary btn--lg" href="/s/${lang}/support">${e(c.homeSupport)}</a>
        <a class="btn btn--lg btn--on-dark" href="/s/${lang}/join">${e(c.homeVolunteer)}</a>
      </div>
      <div class="hp-dots" role="group" aria-label="${L('Choose slide', 'स्लाइड चुनें')}">${dots}</div>
    </div>
  </section>`;

  const mission = `
  <section class="hp-mission wrap" aria-labelledby="hp-mission-title">
    <div class="hp-mission__art reveal">${scene('classroom', L('A tarp classroom on a Sunday', 'रविवार को तिरपाल की कक्षा'))}</div>
    <div class="hp-mission__text reveal">
      <p class="hp-kicker">${e(c.homeMissionKicker)}</p>
      <h2 id="hp-mission-title">${e(c.homeMissionTitle)}</h2>
      <p>${e(c.homeMissionBody)}</p>
    </div>
  </section>`;

  const reality = `
  <section class="hp-reality" aria-labelledby="hp-reality-title">
    <div class="wrap">
      <header class="hp-head hp-head--light reveal"><p class="hp-kicker hp-kicker--light">${e(c.homeRealityKicker)}</p><h2 id="hp-reality-title">${e(c.homeRealityTitle)}</h2></header>
      <ol class="hp-reality__list">
        ${copy.reality.map(([h, hi, b, bi], i) => `<li class="hp-reality__item reveal"><span class="hp-reality__num">0${i + 1}</span><h3>${t(lang, [h, hi])}</h3><p>${t(lang, [b, bi])}</p></li>`).join('')}
      </ol>
      <p class="hp-note reveal">${e(c.homeRealityNote)}</p>
    </div>
  </section>`;

  const phil = section('philosophy', c.homePhilKicker, c.homePhilTitle, `
    <div class="hp-phil">
      ${copy.phil.map(([h, hi, b, bi], i) => `
      <details class="hp-phil__card hp-phil__card--${i} reveal">
        <summary><span class="hp-phil__word">${t(lang, [h, hi])}</span><span class="hp-phil__more" aria-hidden="true">+</span></summary>
        <p>${t(lang, [b, bi])}</p>
      </details>`).join('')}
    </div>`);

  const impact = section('impact', c.homeImpactKicker, c.homeImpactTitle, `
    <dl class="hp-impact">
      ${copy.impact.map(([n, suf, l, li, d, di]) => `
      <div class="hp-impact__item reveal">
        <dt>${t(lang, [l, li])}</dt>
        <dd class="hp-impact__num"><span data-count-to="${n}" data-suffix="${escapeHtml(suf)}">${n}${escapeHtml(suf)}</span></dd>
        <dd class="hp-impact__desc">${t(lang, [d, di])}</dd>
      </div>`).join('')}
    </dl>
    <p class="hp-note reveal">${e(c.homeImpactNote)}</p>`);

  const filters = filterDefs.map(([id, label], i) => `<button type="button" class="chip${i === 0 ? ' is-active' : ''}" data-activity-filter="${id}" aria-pressed="${i === 0 ? 'true' : 'false'}">${e(label)}</button>`).join('');
  const activityCards = copy.activities.map(([cat, [h, hi], [b, bi]]) => `
      <li class="hp-act reveal" data-category="${cat}">
        <span class="hp-act__tag">${t(lang, [cat === 'education' ? 'Education' : cat === 'health' ? 'Health' : 'Community', cat === 'education' ? 'शिक्षा' : cat === 'health' ? 'स्वास्थ्य' : 'समुदाय'])}</span>
        <h3>${t(lang, [h, hi])}</h3>
        <p>${t(lang, [b, bi])}</p>
      </li>`).join('');
  const projects = data.projects.length
    ? `<div class="hp-programmes"><h3>${e(c.homeProgrammes)}</h3><ul class="hp-programme-list">${data.projects.map((p) => `<li><a href="/s/${lang}/projects/${escapeHtml(p.slug)}">${escapeHtml(lang === 'hi' ? p.title_hi ?? p.title_en : p.title_en)}</a><span class="muted">${escapeHtml(lang === 'hi' ? p.summary_hi ?? p.summary_en : p.summary_en)}</span></li>`).join('')}</ul></div>`
    : '';
  const activities = section('activities', c.homeActKicker, c.homeActTitle, `
    <div class="hp-act-layout">
      <article class="hp-latest reveal">
        <p class="hp-kicker hp-kicker--light">${e(c.homeActLatest)}</p>
        <div class="hp-latest__art">${scene('tree')}</div>
        <p>${e(c.homeActLatestBody)}</p>
      </article>
      <div>
        <div class="chips" role="group" aria-label="${L('Filter activities', 'गतिविधियाँ छानें')}">${filters}</div>
        <ul class="hp-act-list" data-activity-list>${activityCards}</ul>
      </div>
    </div>
    ${projects}`);

  const stories = section('stories', c.homeStoriesKicker, c.homeStoriesTitle, `
    <div class="hp-stories">
      ${copy.stories.map(([h, hi, b, bi, o, oi], i) => `
      <article class="hp-story reveal">
        <div class="hp-story__art">${scene('portrait', L('Illustration, not a photograph', 'चित्र, फ़ोटो नहीं'))}</div>
        <h3>${t(lang, [h, hi])}</h3>
        <p>${t(lang, [b, bi])}</p>
        <p class="hp-story__outcome">${t(lang, [o, oi])}</p>
      </article>`).join('')}
    </div>
    <p class="hp-note reveal">${e(c.homeStoriesNote)}</p>`);

  const docs = section('documentary', c.homeDocKicker, c.homeDocTitle, `
    <div class="hp-films">
      ${copy.films.map(([h, hi, dur]) => `
      <article class="hp-film reveal">
        <div class="hp-film__frame">${scene('bridge')}<button type="button" class="hp-play" data-play aria-label="${e(c.homePlayLabel)}: ${t(lang, [h, hi])}"><span aria-hidden="true">▶</span></button></div>
        <h3>${t(lang, [h, hi])}</h3>
        <p class="muted">${escapeHtml(dur)}</p>
      </article>`).join('')}
    </div>`);

  const geo = section('geography', c.homeGeoKicker, c.homeGeoTitle, `
    <div class="hp-geo">
      <div class="hp-map reveal" role="group" aria-label="${L('Map of our locations', 'हमारे स्थानों का नक्शा')}">
        ${scene('map')}
        ${copy.places.map(([en, hi, ne, nhi, x, y], i) => `<button type="button" class="hp-pin${i === 0 ? ' is-active' : ''}" data-x="${Number(x)}" data-y="${Number(y)}" data-pin="${i}" aria-pressed="${i === 0 ? 'true' : 'false'}" aria-label="${t(lang, [en, hi])}"></button>`).join('')}
      </div>
      <div class="hp-geo__info reveal" aria-live="polite">
        ${copy.places.map(([en, hi, ne, nhi], i) => `<div class="hp-geo__card${i === 0 ? ' is-active' : ''}" data-place="${i}" ${i === 0 ? '' : 'hidden'}><h3>${t(lang, [en, hi])}</h3><p>${t(lang, [ne, nhi])}</p></div>`).join('')}
        <p class="hp-note">${e(c.homeGeoNote)}</p>
      </div>
    </div>`);

  const founder = section('founder', c.homeFounderKicker, c.homeFounderName, `
    <div class="hp-founder">
      <div class="hp-founder__art reveal">${scene('portrait', L('Founder portrait placeholder', 'संस्थापक का चित्र'))}</div>
      <div class="reveal">
        <p class="hp-founder__role">${e(c.homeFounderRole)}</p>
        <blockquote class="hp-quote">${e(c.homeFounderQuote)}</blockquote>
      </div>
    </div>`);

  const upcoming = section('upcoming', c.homeUpKicker, c.homeUpTitle, `
    <div class="hp-upcoming reveal">
      <div class="hp-count" data-countdown ${up ? `data-starts="${escapeHtml(up)}"` : ''}>
        <p class="hp-count__label">${e(c.homeUpLabel)}</p>
        <p class="hp-count__time" aria-live="off"><span data-cd="d">–</span><small>${L('days', 'दिन')}</small> <span data-cd="h">–</span><small>${L('hrs', 'घंटे')}</small> <span data-cd="m">–</span><small>${L('min', 'मिनट')}</small></p>
      </div>
      <div class="hp-upcoming__info">
        <h3>${escapeHtml(upTitle)}</h3>
        <p class="muted">${next ? escapeHtml(fmt(next.starts_at, lang)) + (next.venue ? ' · ' + escapeHtml(next.venue) : '') : L('Sundays, morning session. Times confirmed by the team.', 'रविवार सुबह का सत्र। समय टीम द्वारा पुष्ट होगा।')}</p>
        <a class="btn" href="/s/${lang}/events">${e(c.homeSeeAll)}</a>
      </div>
    </div>`);

  const gall = section('gallery', c.homeGallKicker, c.homeGallTitle, `
    <div class="chips reveal" role="group" aria-label="${L('Filter photos', 'तस्वीरें छानें')}">${gallFilterDefs.map(([id, label], i) => `<button type="button" class="chip${i === 0 ? ' is-active' : ''}" data-gallery-filter="${id}" aria-pressed="${i === 0 ? 'true' : 'false'}">${e(label)}</button>`).join('')}</div>
    <div class="hp-masonry" data-gallery>
      ${copy.gallery.map(([art, cat, en, hi], i) => `
      <button type="button" class="hp-tile reveal" data-gallery-item data-category="${cat}" data-index="${i}" data-caption="${escapeHtml(lang === 'hi' ? hi : en)}" aria-label="${t(lang, [en, hi])}">
        ${scene(art, '')}
        <span class="hp-tile__cap">${t(lang, [en, hi])}</span>
      </button>`).join('')}
    </div>
    <p class="hp-note reveal">${e(c.homeGallNote)}</p>
    <dialog class="hp-lightbox" data-lightbox aria-label="${L('Photo viewer', 'तस्वीर दर्शक')}">
      <div class="hp-lightbox__stage" data-lightbox-stage></div>
      <p class="hp-lightbox__cap" data-lightbox-cap></p>
      <div class="hp-lightbox__bar">
        <button type="button" class="btn" data-lightbox-prev>${L('Previous', 'पिछला')}</button>
        <button type="button" class="btn" data-lightbox-next>${L('Next', 'अगला')}</button>
        <button type="button" class="btn btn-primary" data-lightbox-close>${L('Close', 'बंद करें')}</button>
      </div>
    </dialog>`);

  const volunteer = `
  <section class="hp-volunteer" aria-labelledby="hp-vol-title">
    <div class="wrap hp-volunteer__inner">
      <div class="reveal">
        <p class="hp-kicker">${e(c.homeVolKicker)}</p>
        <h2 id="hp-vol-title">${e(c.homeVolTitle)}</h2>
        <p>${e(c.homeVolBody)}</p>
        <ul class="hp-skills">${copy.volSkills.map(([en, hi]) => `<li>${t(lang, [en, hi])}</li>`).join('')}</ul>
      </div>
      <ol class="hp-steps reveal">${copy.volSteps.map(([en, hi]) => `<li>${t(lang, [en, hi])}</li>`).join('')}</ol>
      <div class="reveal"><a class="btn btn-primary btn--lg" href="/s/${lang}/join">${e(c.homeVolCta)}</a></div>
    </div>
  </section>`;

  const trans = section('transparency', c.homeTransKicker, c.homeTransTitle, `
    <div class="hp-trans">
      ${copy.trans.map(([h, hi, b, bi]) => `<article class="hp-trans__card reveal"><h3>${t(lang, [h, hi])}</h3><p>${t(lang, [b, bi])}</p></article>`).join('')}
    </div>
    <p class="reveal"><a class="btn" href="/s/${lang}/transparency">${L('Open transparency page', 'पारदर्शिता पृष्ठ खोलें')}</a></p>`);

  const news = section('news', c.homeNewsKicker, c.homeNewsTitle, `
    <div class="hp-news">
      ${copy.news.map(([c, ci, h, hi, b, bi]) => `<article class="hp-news__card reveal"><span class="hp-act__tag">${t(lang, [c, ci])}</span><h3>${t(lang, [h, hi])}</h3><p>${t(lang, [b, bi])}</p></article>`).join('')}
    </div>`);

  const newsletter = section('newsletter', c.homeNlKicker, c.homeNlTitle, `
    <form class="hp-newsletter reveal" data-newsletter>
      <p>${e(c.homeNlBody)}</p>
      <label class="hp-field"><span>${L('Email', 'ईमेल')}</span><input type="email" name="email" autocomplete="email" required></label>
      <label class="hp-consent"><input type="checkbox" name="consent" required> <span>${e(c.homeNlConsent)}</span></label>
      <button type="submit" class="btn btn-primary" disabled>${e(c.homeNlSubmit)}</button>
      <p class="hp-note" data-newsletter-msg>${e(c.homeNlNote)}</p>
    </form>`);

  const finalCta = `
  <section class="hp-final" aria-labelledby="hp-final-title">
    <div class="wrap hp-final__inner reveal">
      <h2 id="hp-final-title">${e(c.homeFinalTitle)}</h2>
      <p>${e(c.homeFinalBody)}</p>
      <div class="hp-actions">
        <a class="btn btn-primary btn--lg" href="/s/${lang}/support">${e(c.homeSupport)}</a>
        <a class="btn btn--lg btn--on-dark" href="/s/${lang}/join">${e(c.homeVolunteer)}</a>
      </div>
    </div>
  </section>`;

  return [hero, mission, reality, phil, impact, activities, stories, docs, geo, founder, upcoming, gall, volunteer, trans, news, newsletter, finalCta].join('\n');
}
