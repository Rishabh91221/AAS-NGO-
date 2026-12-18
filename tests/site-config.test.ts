import { afterEach, describe, it, expect, vi } from 'vitest';
import { layout } from '../src/site/layout';
import {
  contrastRatio,
  defaultSiteConfig,
  resolveHref,
  STARTING_PALETTE_DARK,
  STARTING_PALETTE_LIGHT,
  themeCss,
  validateSiteConfig,
  type SiteConfig,
} from '../src/site/config';

const env = { ORG_NAME: 'AAS' };

afterEach(() => {
  vi.restoreAllMocks();
});

function withTheme(extra: Partial<{ id: string; light: unknown; dark: unknown; fontSans: string; radius: unknown }> = {}) {
  const base = defaultSiteConfig(env) as unknown as Record<string, unknown>;
  return {
    ...base,
    themes: {
      active: extra.id ?? 'main',
      list: {
        [extra.id ?? 'main']: {
          name: 'Main',
          light: extra.light ?? STARTING_PALETTE_LIGHT,
          dark: extra.dark ?? STARTING_PALETTE_DARK,
          fontSans: extra.fontSans ?? 'inter',
          fontDisplay: 'fraunces',
          radius: extra.radius ?? 14,
        },
      },
    },
  };
}

describe('contrast', () => {
  it('black on white is 21:1', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1);
  });
  it('is symmetric', () => {
    expect(contrastRatio('#123b32', '#faf8f4')).toBeCloseTo(contrastRatio('#faf8f4', '#123b32'), 6);
  });
});

describe('default configuration', () => {
  it('validates and reproduces the current navigation and footer', () => {
    const result = validateSiteConfig(defaultSiteConfig(env));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // The default menu follows the refined AAS content pack.
    expect(result.config.header.nav).toHaveLength(8);
    const hrefs = result.config.header.nav.map((n) => n.href);
    expect(hrefs).toEqual(expect.arrayContaining(['/our-story', '/gallery', '/people', '/support']));
    expect(result.config.footer.columns).toHaveLength(6);
    expect(result.config.themes.active).toBe('aas-blueprint');
    expect(Object.keys(result.config.themes.list)).toEqual(['aas-blueprint', 'aas-evergreen', 'sunlit-classroom', 'quiet-teal']);
  });

  it('restores built-in themes when reading an older saved config', () => {
    const config = defaultSiteConfig(env);
    config.themes = { active: null, list: {} };
    const result = validateSiteConfig(config);
    expect(result.ok).toBe(true);
    if (result.ok) expect(Object.keys(result.config.themes.list)).toEqual(['aas-blueprint', 'aas-evergreen', 'sunlit-classroom', 'quiet-teal']);
  });
});

describe('validation: safety', () => {
  it('rejects javascript: and data: links in navigation', () => {
    const cfg = defaultSiteConfig(env) as unknown as { header: { nav: { href: string }[] } };
    const first = cfg.header.nav[0];
    if (first) first.href = 'javascript:alert(1)';
    const result = validateSiteConfig(cfg);
    expect(result.ok).toBe(false);
  });

  it('requires https for social links', () => {
    const cfg = { ...defaultSiteConfig(env), footer: { ...defaultSiteConfig(env).footer, socials: [{ label: 'X', href: 'http://x.example' }] } };
    expect(validateSiteConfig(cfg).ok).toBe(false);
  });

  it('drops unknown fields instead of storing them', () => {
    const cfg = { ...defaultSiteConfig(env), injected: '<script>alert(1)</script>' } as Record<string, unknown>;
    const result = validateSiteConfig(cfg);
    expect(result.ok).toBe(true);
    expect(result.ok).toBe(true);
    if (result.ok) expect(JSON.stringify(result.config).includes('script')).toBe(false);
  });

  it('rejects non-hex colours', () => {
    const result = validateSiteConfig(withTheme({ light: { ...STARTING_PALETTE_LIGHT, brand: 'red; } body {' } }));
    expect(result.ok).toBe(false);
  });

  it('rejects fonts outside the approved list', () => {
    const result = validateSiteConfig(withTheme({ fontSans: 'url(evil)' }));
    expect(result.ok).toBe(false);
  });

  it('rejects an active theme that does not exist', () => {
    const cfg = withTheme();
    (cfg.themes as { active: string }).active = 'missing';
    expect(validateSiteConfig(cfg).ok).toBe(false);
  });

  it('rejects theme ids with unsafe characters', () => {
    const result = validateSiteConfig(withTheme({ id: 'Bad Id!' }));
    expect(result.ok).toBe(false);
  });
});

describe('validation: accessibility', () => {
  it('accepts the starting palettes', () => {
    expect(validateSiteConfig(withTheme()).ok).toBe(true);
  });

  it('rejects text that is too faint on the background', () => {
    const faint = { ...STARTING_PALETTE_LIGHT, text: '#dddddd' };
    const result = validateSiteConfig(withTheme({ light: faint }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toContain('text on background');
  });

  it('rejects light-on-light button text', () => {
    const result = validateSiteConfig(withTheme({ light: { ...STARTING_PALETTE_LIGHT, brand: '#2d7a64', brandInk: '#8fb8ab' } }));
    expect(result.ok).toBe(false);
  });

  it('checks the dark palette as well', () => {
    const result = validateSiteConfig(withTheme({ dark: { ...STARTING_PALETTE_DARK, text: '#222222' } }));
    expect(result.ok).toBe(false);
  });
});

describe('validation: limits and required fields', () => {
  it('needs an English name', () => {
    const cfg = { ...defaultSiteConfig(env), identity: { ...defaultSiteConfig(env).identity, name: { en: '', hi: '' } } };
    expect(validateSiteConfig(cfg).ok).toBe(false);
  });

  it('caps navigation length', () => {
    const base = defaultSiteConfig(env);
    const nav = Array.from({ length: 13 }, (_, i) => ({ label: { en: `Item ${i}`, hi: '' }, href: '/x' }));
    expect(validateSiteConfig({ ...base, header: { ...base.header, nav } }).ok).toBe(false);
  });

  it('needs announcement text when the announcement is on', () => {
    const base = defaultSiteConfig(env);
    const cfg = { ...base, header: { ...base.header, announcement: { enabled: true, text: { en: '', hi: '' }, href: '' } } };
    expect(validateSiteConfig(cfg).ok).toBe(false);
  });

  it('keeps the corner radius within bounds', () => {
    expect(validateSiteConfig(withTheme({ radius: 99 })).ok).toBe(false);
  });

  it('accepts a Hindi label and falls back to English when Hindi is blank', () => {
    const base = defaultSiteConfig(env);
    const cfg = { ...base, header: { ...base.header, nav: [{ label: { en: 'Events', hi: '' }, href: '/events' }] } };
    const result = validateSiteConfig(cfg);
    expect(result.ok).toBe(true);
  });
});

describe('links', () => {
  it('prefixes site pages with the language', () => {
    expect(resolveHref('/events', 'en')).toBe('/s/en/events');
    expect(resolveHref('/events', 'hi')).toBe('/s/hi/events');
  });
  it('maps the root path to the language home', () => {
    expect(resolveHref('/', 'hi')).toBe('/s/hi');
  });
  it('leaves site-wide paths and external https links alone', () => {
    expect(resolveHref('/verify', 'en')).toBe('/verify');
    expect(resolveHref('/media/abc12345', 'en')).toBe('/media/abc12345');
    expect(resolveHref('https://example.org', 'en')).toBe('https://example.org');
  });
});

describe('theme CSS', () => {
  it('emits all visitor-selectable themes even when no theme is active', () => {
    const css = themeCss(defaultSiteConfig(env) as SiteConfig);
    expect(css).toContain(':root[data-palette="aas-evergreen"]');
    expect(css).toContain(':root[data-palette="sunlit-classroom"]');
    expect(css).toContain(':root[data-palette="quiet-teal"]');
  });

  it('uses the editor-approved values when a built-in theme is edited', () => {
    const cfg = defaultSiteConfig(env);
    cfg.themes.list['sunlit-classroom']!.light.brand = '#7a360d';
    const result = validateSiteConfig(cfg);
    expect(result.ok).toBe(true);
    if (result.ok) expect(themeCss(result.config)).toContain('--color-brand:#7a360d');
  });

  it('writes validated colours, approved fonts and the radius', () => {
    const result = validateSiteConfig(withTheme({ radius: 20 }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const css = themeCss(result.config);
    expect(css).toContain('--color-brand:#123b32');
    expect(css).toContain('--radius:20px');
    expect(css).toContain('--radius-sm:14px');
    expect(css).toContain('prefers-color-scheme: dark');
    expect(css).toContain('"Inter"');
  });
});

describe('public layout reads the published configuration', () => {
  const published = (cfg: unknown) =>
    ({
      DB: {
        prepare: () => ({
          first: async () => ({ published_json: JSON.stringify(cfg) }),
        }),
      },
      ORG_NAME: 'AAS',
      ORG_REG_NUMBER: 'X-1',
      PUBLIC_BASE_URL: 'https://x.org',
    }) as never;

  it('alerts and falls back to default navigation when published settings fail validation', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const html = await layout({ env: published({}), lang: 'en', title: 'Home', path: '/', body: '' });
    expect(html).toContain('href="/s/en/events"');
    expect(error).toHaveBeenCalledWith(
      '[AAS] Published site settings failed validation: Default settings are being served.',
    );
  });

  it('renders the published menu, announcement and escaped text', async () => {
    const base = defaultSiteConfig(env);
    const cfg = {
      ...base,
      header: {
        ...base.header,
        nav: [{ label: { en: 'Grants <b>', hi: '' }, href: '/grants' }],
        announcement: { enabled: true, text: { en: 'Winter drive open', hi: '' }, href: '/support' },
      },
    };
    const html = await layout({ env: published(cfg), lang: 'en', title: 'Home', path: '/', body: '' });
    expect(html).toContain('href="/s/en/grants"');
    expect(html).toContain('Grants &lt;b&gt;');
    expect(html).toContain('class="announce"');
    expect(html).toContain('Winter drive open');
  });

  it('applies the active theme through validated values only', async () => {
    const cfg = withTheme({ id: 'winter' }) as unknown as SiteConfig;
    const html = await layout({ env: published(cfg), lang: 'hi', title: 'मुख्य', path: '/', body: '' });
    expect(html).toContain('href="/theme.css"');
    expect(themeCss(cfg)).toContain('--color-brand:#123b32');
    expect(html).toContain('<html lang="hi"');
  });

  it('provides three accessible palette choices beside the light/dark toggle', async () => {
    const html = await layout({ env: published(defaultSiteConfig(env)), lang: 'en', title: 'Home', path: '/', body: '' });
    expect(html).toMatch(/data-theme-toggle[\s\S]{0,900}data-palette-open/);
    expect(html.match(/data-palette-choice="/g)).toHaveLength(4);
    expect(html).toContain('data-palette-choice="aas-evergreen"');
    expect(html).toContain('data-palette-choice="sunlit-classroom"');
    expect(html).toContain('data-palette-choice="quiet-teal"');
    expect(html).toContain('aria-labelledby="site-palette-title"');
  });

  it('also exposes editor-created themes in the visitor palette chooser', async () => {
    const config = defaultSiteConfig(env);
    config.themes.list['community-sage'] = { ...config.themes.list['quiet-teal']!, name: 'Community Sage' };
    const html = await layout({ env: published(config), lang: 'en', title: 'Home', path: '/', body: '' });
    expect(html).toContain('data-palette-choice="community-sage"');
    expect(html).toContain('<strong>Community Sage</strong>');
    expect(html).toContain('data-palette-ids="aas-blueprint,aas-evergreen,sunlit-classroom,quiet-teal,community-sage"');
  });

});
