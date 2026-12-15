// Phase 3: listing and form pages, interface wording, and web fonts, all driven by the published site settings.
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestDb, testEnv } from './helpers';
import { copyFor, COPY_DEFAULTS, COPY_KEYS, COPY_VARS, fill, resolveCopy } from '../src/site/copy';
import { defaultSiteConfig, fontLinks, validateSiteConfig, type SiteConfig } from '../src/site/config';
import { STARTING_PALETTE_DARK, STARTING_PALETTE_LIGHT } from '../src/site/config';

let db: ReturnType<typeof createTestDb>;
let env: Record<string, unknown>;

beforeEach(() => {
  db = createTestDb();
  env = testEnv(db);
});

const req = (path: string, init: RequestInit = {}) => app.request(path, init, env as never);

/** Publishes a site configuration directly, as the approval step does. */
async function publish(mutate: (cfg: SiteConfig) => void) {
  const cfg = defaultSiteConfig(env as never);
  mutate(cfg);
  const result = validateSiteConfig(cfg);
  if (!result.ok) throw new Error(result.errors.join('; '));
  await db
    .prepare(`UPDATE site_config SET published_json = ?, published_at = unixepoch() WHERE id = 'site'`)
    .bind(JSON.stringify(result.config))
    .run();
}

describe('wording catalogue', () => {
  it('every phrase has English text, and its defaults validate', () => {
    for (const key of COPY_KEYS) {
      expect(COPY_DEFAULTS[key].en.length).toBeGreaterThan(0);
    }
    expect(validateSiteConfig(defaultSiteConfig(env as never)).ok).toBe(true);
  });

  it('fills only the placeholders a phrase declares', () => {
    expect(fill(COPY_DEFAULTS.periodRange.en, { from: '1 Apr', to: '31 Mar' })).toBe('1 Apr to 31 Mar');
    expect(COPY_VARS.periodRange).toEqual(['from', 'to']);
    expect(COPY_VARS.skip).toEqual([]);
  });

  it('uses Hindi when it is filled in and English otherwise', () => {
    const strings = { ...COPY_DEFAULTS, labelFullName: { en: 'Legal name', hi: '' } };
    expect(resolveCopy(strings, 'hi').labelFullName).toBe('Legal name');
    expect(resolveCopy(strings, 'hi').labelEmail).toBe(COPY_DEFAULTS.labelEmail.hi);
    expect(copyFor('en').labelEmail).toBe('Email');
  });

  it('refuses a placeholder the phrase does not allow', () => {
    const cfg = defaultSiteConfig(env as never);
    cfg.strings.periodRange = { en: '{from} to {end}', hi: '' };
    const result = validateSiteConfig(cfg);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toContain('{end}');
  });

  it('refuses empty English wording', () => {
    const cfg = defaultSiteConfig(env as never);
    cfg.strings.btnSend = { en: '  ', hi: 'भेजें' };
    expect(validateSiteConfig(cfg).ok).toBe(false);
  });
});

describe('listing pages', () => {
  it('uses the configured title, introduction and empty message', async () => {
    await publish((cfg) => {
      cfg.pages.events = { title: { en: 'Programme calendar', hi: '' }, intro: { en: 'Dates are confirmed by the office.', hi: '' } };
      cfg.strings.eventsEmpty = { en: 'Nothing is scheduled yet.', hi: '' };
    });
    const html = await (await req('/s/en/events')).text();
    expect(html).toContain('<h1>Programme calendar</h1>');
    expect(html).toContain('Dates are confirmed by the office.');
    expect(html).toContain('Nothing is scheduled yet.');
    expect(html).toContain('<title>Programme calendar |');
  });

  it('escapes configured text', async () => {
    await publish((cfg) => {
      cfg.pages.projects = { title: { en: '<img src=x onerror=alert(1)>', hi: '' }, intro: { en: '', hi: '' } };
    });
    const html = await (await req('/s/en/projects')).text();
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
  });

  it('shows approved impact figures on /impact when no CMS page is published', async () => {
    await db
      .prepare(
        `INSERT INTO impact_metrics (id, metric_key, label, unit, period_start, period_end, value_number, source_note, review_status)
         VALUES ('m1', 'children', 'Children supported', 'children', '2025-04-01', '2026-03-31', 1200, 'Attendance registers', 'approved')`,
      )
      .run();
    await db
      .prepare(
        `INSERT INTO impact_metrics (id, metric_key, label, unit, period_start, period_end, value_number, source_note, review_status)
         VALUES ('m2', 'hidden', 'Not approved figure', NULL, '2025-04-01', '2026-03-31', 9, 'Draft note', 'draft')`,
      )
      .run();
    const html = await (await req('/s/en/impact')).text();
    expect(html).toContain('Children supported');
    expect(html).toContain('Attendance registers');
    expect(html).not.toContain('Not approved figure');
  });

  it('uses the configured empty message on /impact', async () => {
    await publish((cfg) => {
      cfg.strings.impactEmpty = { en: 'Figures are being checked.', hi: '' };
    });
    expect(await (await req('/s/en/impact')).text()).toContain('Figures are being checked.');
  });
});

describe('form pages', () => {
  it('uses the configured title, introduction and field labels', async () => {
    await publish((cfg) => {
      cfg.pages.contact = { title: { en: 'Write to the office', hi: '' }, intro: { en: 'We reply within two working days.', hi: '' }, open: true };
      cfg.strings.labelYourName = { en: 'Your full name as on Aadhaar', hi: '' };
      cfg.strings.btnSend = { en: 'Submit message', hi: '' };
    });
    const html = await (await req('/s/en/contact')).text();
    expect(html).toContain('<h1>Write to the office</h1>');
    expect(html).toContain('We reply within two working days.');
    expect(html).toContain('Your full name as on Aadhaar');
    expect(html).toContain('Submit message');
    expect(html).toContain('action="/s/forms/contact"');
  });

  it('shows the closed notice instead of a closed form, and refuses submissions to it', async () => {
    await publish((cfg) => {
      cfg.pages.join = { ...cfg.pages.join, open: false };
    });
    const html = await (await req('/s/en/join')).text();
    expect(html).toContain(copyFor('en').formClosed);
    expect(html).not.toContain('action="/s/forms/membership"');
    expect(html).not.toContain('action="/s/forms/volunteer"');

    const post = await req('/s/forms/membership', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'lang=en&name=Asha+Devi&email=asha%40example.org&membership_type=individual',
      redirect: 'manual',
    });
    expect(post.status).toBe(303);
    expect(post.headers.get('Location')).toBe('/s/en/join?error=form_closed');
    const count = await db.prepare('SELECT COUNT(*) AS n FROM members').first<{ n: number }>();
    expect(count?.n).toBe(0);
  });

  it('accepts a submission on an open form and records it', async () => {
    const post = await req('/s/forms/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'lang=en&name=Asha+Devi&email=asha%40example.org&message=Please+call+me+back',
      redirect: 'manual',
    });
    expect(post.headers.get('Location')).toBe('/s/en/contact?ok=1');
    const row = await db.prepare('SELECT COUNT(*) AS n FROM contact_messages').first<{ n: number }>();
    expect(row?.n).toBe(1);
  });

  it('shows the form notice in the visitor language', async () => {
    const html = await (await req('/s/hi/contact?error=invalid_email')).text();
    expect(html).toContain(COPY_DEFAULTS.msgInvalidEmail.hi);
  });

  it('keeps the donation form and its script on the support page', async () => {
    const html = await (await req('/s/en/support')).text();
    expect(html).toContain('id="donate-form"');
    expect(html).toContain('/site-donate.js');
    expect(html).toContain(COPY_DEFAULTS.btnDonate.en);
  });

  it('passes the donation messages to the script from the wording, not from the script', async () => {
    await publish((cfg) => {
      cfg.strings.donateThanksPending = { en: 'Receipt follows shortly.', hi: '' };
    });
    const html = await (await req('/s/en/support')).text();
    expect(html).toContain('data-msg-thanks-pending="Receipt follows shortly."');
    expect(html).toContain(`data-msg-fail="${COPY_DEFAULTS.donateFailed.en}"`);
  });
});

describe('older published configurations', () => {
  it('still loads and fills the new fields with defaults', async () => {
    const legacy = {
      version: 1,
      identity: { name: { en: 'Old name', hi: '' }, tagline: { en: '', hi: '' }, logoMediaId: null },
      header: {
        nav: [{ label: { en: 'Events', hi: '' }, href: '/events' }],
        donate: { label: { en: 'Give', hi: '' }, href: '/support' },
        announcement: { enabled: false, text: { en: '', hi: '' }, href: '' },
      },
      footer: { columns: [], bottomLinks: [], socials: [] },
      themes: { active: null, list: {} },
      strings: {
        skip: { en: 'Skip', hi: '' },
        rights: { en: 'Rights', hi: '' },
        registration: { en: 'Reg', hi: '' },
        siteLinks: { en: 'Links', hi: '' },
        donate: { en: 'Give', hi: '' },
      },
    };
    await db
      .prepare(`UPDATE site_config SET published_json = ?, published_at = unixepoch() WHERE id = 'site'`)
      .bind(JSON.stringify(legacy))
      .run();
    const html = await (await req('/s/en/events')).text();
    expect(html).toContain('Old name');
    expect(html).toContain('<h1>Events</h1>');
    expect(validateSiteConfig(legacy).ok).toBe(true);
  });
});

describe('web fonts', () => {
  it('loads the Google Fonts used by selectable themes, with Devanagari fallbacks', () => {
    const cfg = defaultSiteConfig(env as never);
    cfg.themes = {
      active: 'main',
      list: {
        main: { name: 'Main', light: STARTING_PALETTE_LIGHT, dark: STARTING_PALETTE_DARK, fontSans: 'inter', fontDisplay: 'fraunces', radius: 14 },
      },
    };
    const links = fontLinks(cfg);
    expect(links).toContain('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&amp;family=Noto+Sans+Devanagari');
    expect(links).toContain('family=Fraunces:wght@400;600;700');
    expect(links).toContain('family=Noto+Serif+Devanagari');
    expect(links).toContain('display=swap');
  });

  it('loads fonts for the selectable built-in themes before visitors choose one', () => {
    const links = fontLinks(defaultSiteConfig(env as never));
    expect(links).toContain('family=Manrope:wght@400;600;700');
    expect(links).toContain('family=Playfair+Display:wght@400;600;700');
    expect(links).toContain('family=Inter:wght@400;600;700');
  });

  it('a system-only theme needs no font request', () => {
    const cfg = defaultSiteConfig(env as never);
    cfg.themes = {
      active: 'plain',
      list: { plain: { name: 'Plain', light: STARTING_PALETTE_LIGHT, dark: STARTING_PALETTE_DARK, fontSans: 'system', fontDisplay: 'system', radius: 4 } },
    };
    expect(fontLinks(cfg)).toBe('');
  });

  it('public pages include fonts for every selectable theme', async () => {
    await publish((cfg) => {
      cfg.themes = {
        active: 'main',
        list: { main: { name: 'Main', light: STARTING_PALETTE_LIGHT, dark: STARTING_PALETTE_DARK, fontSans: 'humanist', fontDisplay: 'noto-serif', radius: 10 } },
      };
    });
    const html = await (await req('/s/hi/events')).text();
    expect(html).toContain('family=Noto+Sans+Devanagari:wght@400;600;700');
    expect(html).toContain('fonts.gstatic.com');
  });
});

describe('campaign footer wording', () => {
  it('uses the editable footer phrase, with the unsubscribe link', () => {
    const cfg = defaultSiteConfig(env as never);
    cfg.strings.campaignFooter = { en: 'Unsubscribe here: {url}', hi: '' };
    expect(validateSiteConfig(cfg).ok).toBe(true);
    expect(fill(resolveCopy(cfg.strings, 'en').campaignFooter, { url: 'https://aas.example.org/unsubscribe/x' })).toBe(
      'Unsubscribe here: https://aas.example.org/unsubscribe/x',
    );
  });
});
