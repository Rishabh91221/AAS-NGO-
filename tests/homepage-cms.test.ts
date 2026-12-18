import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { homeBody } from '../src/site/home';
import { DEFAULT_HOME_LISTS, HOME_LIST_KEYS, HOME_LIST_SPECS, SCENE_KEYS, defaultHomeLists, validateHomeLists } from '../src/site/home-lists';
import { COPY_DEFAULTS, COPY_GROUP, COPY_KEYS, copyFor, resolveCopy } from '../src/site/copy';

// Every homepage heading, label and note is editable in the wording catalogue.
describe('homepage wording is managed in the CMS', () => {
  const homeKeys = COPY_KEYS.filter((k) => k.startsWith('home'));

  it('registers the homepage phrases under Homepage groups', () => {
    expect(homeKeys.length).toBeGreaterThanOrEqual(58);
    for (const k of homeKeys) expect(COPY_GROUP[k]).toMatch(/^Homepage/);
  });

  it('renders the default wording on the page', () => {
    const html = homeBody('en', { events: [], projects: [] }, copyFor('en'), defaultHomeLists());
    expect(html).toContain(COPY_DEFAULTS.homeHeroTitle.en.replace(/'/g, '&#39;').replace(/’/g, '’'));
    expect(html).toContain(copyFor('en').homeMissionTitle);
  });

  it('shows an edited phrase instead of the default', () => {
    const copy = resolveCopy({ homeHeroTitle: { en: 'Edited headline for the page', hi: '' } }, 'en');
    const html = homeBody('en', { events: [], projects: [] }, copy, defaultHomeLists());
    expect(html).toContain('<h1>Edited headline for the page</h1>');
    expect(html).not.toContain('<h1>' + COPY_DEFAULTS.homeHeroTitle.en + '</h1>');
  });

  it('escapes HTML typed into an edited phrase', () => {
    const copy = resolveCopy({ homeHeroLead: { en: '<img src=x onerror=alert(1)>', hi: '' } }, 'en');
    const html = homeBody('en', { events: [], projects: [] }, copy, defaultHomeLists());
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
  });

  it('uses the Hindi wording on Hindi pages', () => {
    const html = homeBody('hi', { events: [], projects: [] }, copyFor('hi'), defaultHomeLists());
    expect(html).toContain(COPY_DEFAULTS.homeHeroTitle.hi);
  });
});

describe('homepage lists are managed in the CMS', () => {
  it('defines every list with a spec and default content', () => {
    expect(HOME_LIST_SPECS.map((x) => x.key).sort()).toEqual([...HOME_LIST_KEYS].sort());
    for (const k of HOME_LIST_KEYS) expect(DEFAULT_HOME_LISTS[k].length).toBeGreaterThan(0);
  });

  it('keeps the illustration keys in step with art.ts', () => {
    const art = readFileSync('src/site/art.ts', 'utf-8');
    const declared = art.match(/export type Scene = ([^;]+);/)![1]!.split('|').map((x) => x.trim().replace(/'/g, ''));
    expect([...SCENE_KEYS].sort()).toEqual(declared.sort());
  });

  it('accepts the saved defaults unchanged', () => {
    const errors: string[] = [];
    validateHomeLists(JSON.parse(JSON.stringify(DEFAULT_HOME_LISTS)), errors);
    expect(errors).toEqual([]);
  });

  it('rejects an unknown illustration, a missing English heading and too many items', () => {
    const errors: string[] = [];
    validateHomeLists({ slides: [{ art: 'script-tag', caption: { en: 'Hi', hi: '' } }] }, errors);
    expect(errors.some((e) => e.includes('allowed choices'))).toBe(true);
    const errs2: string[] = [];
    validateHomeLists({ reality: [{ title: { en: '', hi: 'x' }, body: { en: 'b', hi: '' } }] }, errs2);
    expect(errs2.some((e) => e.includes('cannot be empty'))).toBe(true);
    const errs3: string[] = [];
    validateHomeLists({ philosophy: Array.from({ length: 9 }, () => ({ title: { en: 'a', hi: '' }, body: { en: 'b', hi: '' } })) }, errs3);
    expect(errs3.some((e) => e.includes('at most 4'))).toBe(true);
  });

  it('keeps numbers inside their limits', () => {
    const errors: string[] = [];
    const out = validateHomeLists({ places: [{ name: { en: 'A', hi: '' }, note: { en: 'n', hi: '' }, x: 250, y: -4 }] }, errors);
    // Out-of-range positions are reported to the editor, so the save fails with a clear message.
    expect(errors.some((e) => e.includes('must be a number from 0 to 100'))).toBe(true);
    expect(out.places[0]).toMatchObject({ x: 100, y: 0 });
  });

  it('shows an edited card on the page and escapes typed HTML', () => {
    const lists = defaultHomeLists();
    lists.slides[0] = { art: 'map', caption: { en: '<b>Edited caption</b>', hi: '' } } as never;
    const html = homeBody('en', { events: [], projects: [] }, copyFor('en'), lists);
    expect(html).toContain('&lt;b&gt;Edited caption&lt;/b&gt;');
    expect(html).not.toContain('<b>Edited caption</b>');
  });

  it('uses the defaults when a list was never saved', () => {
    const errors: string[] = [];
    const out = validateHomeLists({}, errors);
    expect(errors).toEqual([]);
    expect(out.impact.length).toBe(DEFAULT_HOME_LISTS.impact.length);
  });
});
