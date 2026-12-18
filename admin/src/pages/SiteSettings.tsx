import { promptDialog } from '../dialogs';
import { useEffect, useState } from 'react';
import { api, ApiError, messageFor, withStepUp } from '../api';
import { HomeSections, type HomeListSpec, type HomeLists } from './HomeSections';

// Mirrors the server model in src/site/config.ts. The server validates every save again.
type Bi = { en: string; hi: string };
type NavItem = { label: Bi; href: string };
type Palette = { bg: string; surface: string; text: string; muted: string; brand: string; brandInk: string; border: string; focus: string };
type Theme = { name: string; light: Palette; dark: Palette; fontSans: string; fontDisplay: string; radius: number };
interface TextPage { title: Bi; intro: Bi }
type TextKey = 'events' | 'projects' | 'impact';
type FormKey = 'join' | 'contact' | 'support';
interface FormPage extends TextPage { open: boolean }
interface WordingEntry { key: string; group: string; vars: string[]; defaultEn: string }
export interface SiteConfig {
  version: 1;
  identity: { name: Bi; tagline: Bi; logoMediaId: string | null };
  header: { nav: NavItem[]; donate: NavItem; announcement: { enabled: boolean; text: Bi; href: string } };
  footer: { columns: { heading: Bi; links: NavItem[] }[]; bottomLinks: NavItem[]; socials: { label: string; href: string }[] };
  themes: { active: string | null; list: Record<string, Theme> };
  pages: { events: TextPage; projects: TextPage; impact: TextPage; join: FormPage; contact: FormPage; support: FormPage };
  strings: Record<string, Bi>;
  home: HomeLists;
}
interface SiteState {
  draft: SiteConfig;
  draftValid: boolean;
  published: SiteConfig | null;
  publishedAt: number | null;
  reviewStatus: 'draft' | 'submitted' | 'approved';
  reviewNote: string | null;
  canApprove: boolean;
  wording: WordingEntry[];
  homeSpecs: HomeListSpec[];
}
interface MediaRow { id: string; alt_text_en: string }

const LIMITS = { nav: 12, columns: 6, linksPerColumn: 10, bottomLinks: 6, socials: 8, themes: 11, radius: 28 };
const BUILT_IN_THEME_IDS = new Set(['aas-evergreen', 'sunlit-classroom', 'quiet-teal']);
const FONTS: [string, string][] = [
  ['inter', 'Inter (modern sans)'],
  ['manrope', 'Manrope (brand sans)'],
  ['system', 'System default'],
  ['humanist', 'Humanist (Devanagari friendly)'],
  ['fraunces', 'Fraunces (editorial serif)'],
  ['playfair', 'Playfair Display (editorial serif)'],
  ['georgia', 'Georgia (serif)'],
  ['noto-serif', 'Noto Serif (Devanagari serif)'],
];
const COLOURS: [keyof Palette, string][] = [
  ['bg', 'Page background'],
  ['surface', 'Cards and panels'],
  ['text', 'Text'],
  ['muted', 'Secondary text'],
  ['brand', 'Brand colour (buttons, links)'],
  ['brandInk', 'Text on brand colour'],
  ['border', 'Borders'],
  ['focus', 'Focus ring'],
];
const START_LIGHT: Palette = { bg: '#faf8f4', surface: '#ffffff', text: '#1b1f1d', muted: '#55605a', brand: '#0f5c4a', brandInk: '#ffffff', border: '#e3e0d8', focus: '#1a6fd6' };
const START_DARK: Palette = { bg: '#0e1412', surface: '#161e1b', text: '#eef2ef', muted: '#a5b1aa', brand: '#5fd3b4', brandInk: '#0e1412', border: '#26322d', focus: '#7db8ff' };

const PAIRS: { name: string; a: keyof Palette; b: keyof Palette; min: number }[] = [
  { name: 'Text on page background', a: 'text', b: 'bg', min: 4.5 },
  { name: 'Text on cards', a: 'text', b: 'surface', min: 4.5 },
  { name: 'Secondary text on page background', a: 'muted', b: 'bg', min: 4.5 },
  { name: 'Secondary text on cards', a: 'muted', b: 'surface', min: 4.5 },
  { name: 'Brand links on page background', a: 'brand', b: 'bg', min: 4.5 },
  { name: 'Text on brand colour (buttons)', a: 'brandInk', b: 'brand', min: 4.5 },
  { name: 'Focus ring on page background', a: 'focus', b: 'bg', min: 3 },
];

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
}
function ratio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
const HEX = /^#[0-9a-fA-F]{6}$/;
const newId = (name: string) => `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'theme'}-${Date.now().toString(36).slice(-4)}`;
const blank = (): Bi => ({ en: '', hi: '' });
const blankLink = (): NavItem => ({ label: blank(), href: '/' });

export function SiteSettings() {
  const [state, setState] = useState<SiteState | null>(null);
  const [draft, setDraft] = useState<SiteConfig | null>(null);
  const [media, setMedia] = useState<MediaRow[]>([]);
  const [tab, setTab] = useState<'identity' | 'home' | 'header' | 'footer' | 'themes' | 'pages' | 'text'>('identity');
  const [themeId, setThemeId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function load() {
    const s = await api.get<SiteState>('/api/site');
    setState(s);
    setDraft(s.draft);
    if (!themeId) setThemeId(s.draft.themes.active ?? Object.keys(s.draft.themes.list)[0] ?? null);
    try {
      setMedia((await api.get<{ media: MediaRow[] }>('/api/media')).media);
    } catch {
      setMedia([]);
    }
  }

  // ALL hooks must run before any conditional return.
  useEffect(() => {
    load().catch(() => setMsg('Could not load site settings.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dirty = !!state && !!draft && JSON.stringify(state.draft) !== JSON.stringify(draft);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  if (!state || !draft) return <p className="muted">{msg || 'Loading site settings…'}</p>;

  const set = (fn: (d: SiteConfig) => SiteConfig) => setDraft((d) => (d ? fn(structuredClone(d)) : d));

  async function run(label: string, action: () => Promise<unknown>) {
    setBusy(true);
    setMsg('');
    setErrors([]);
    try {
      await action();
      setMsg(label);
      await load();
    } catch (err) {
      if (err instanceof ApiError && Array.isArray((err.details as { errors?: unknown })?.errors)) {
        setErrors((err.details as { errors: string[] }).errors);
        setMsg('Some settings need attention before they can be saved.');
      } else {
        setMsg(messageFor(err));
      }
    } finally {
      setBusy(false);
    }
  }

  const save = () => run('Draft saved. The live site has not changed.', () => api.put('/api/site/draft', draft));
  const submit = () => run('Sent for review.', () => api.post('/api/site/submit'));
  const approve = () => run('Published. The live site now shows these settings.', () => withStepUp(() => api.post('/api/site/approve')));
  async function sendBack() {
    const note = await promptDialog('What should the editor change?');
    if (!note || !note.trim()) return;
    await run('Sent back to the editor.', () => api.post('/api/site/return', { note }));
  }

  const statusText =
    state.reviewStatus === 'submitted'
      ? 'Waiting for approval. An administrator who did not submit it must approve it.'
      : state.reviewStatus === 'approved'
        ? 'Approved. Publish to make it live.'
        : state.reviewNote
          ? `Sent back: ${state.reviewNote}`
          : 'Draft. Edits here do not change the live site.';

  return (
    <section className="site-settings">
      <h2>Site settings</h2>
      <p className="muted">
        Navigation, footer, identity, announcement, themes and interface text. Editors save and submit changes; an administrator approves them with a step-up code.
      </p>

      <div className="card" role="status" aria-live="polite">
        <p><strong>{statusText}</strong></p>
        {state.publishedAt && <p className="muted">Live version published {new Date(state.publishedAt * 1000).toLocaleString('en-IN')}.</p>}
        <div className="actions">
          <button type="button" onClick={() => window.open('/api/site/preview?lang=en', '_blank', 'noopener')}>Preview English</button>
          <button type="button" onClick={() => window.open('/api/site/preview?lang=hi', '_blank', 'noopener')}>Preview Hindi</button>
          <button type="button" disabled={busy || !dirty} onClick={save}>Save draft</button>
          <button type="button" disabled={busy || dirty || state.reviewStatus !== 'draft'} onClick={submit}>Send for review</button>
          {state.canApprove && state.reviewStatus === 'submitted' && (
            <>
              <button type="button" disabled={busy} onClick={approve}>Approve and publish</button>
              <button type="button" disabled={busy} onClick={sendBack}>Send back</button>
            </>
          )}
          {dirty && <button type="button" className="ghost" onClick={() => setDraft(state.draft)}>Discard changes</button>}
        </div>
        {dirty && <p className="muted">You have unsaved changes. Save the draft before sending it for review.</p>}
        {msg && <p role="alert">{msg}</p>}
        {errors.length > 0 && (
          <ul className="error-list">
            {errors.map((e) => <li key={e}>{e}</li>)}
          </ul>
        )}
      </div>

      <nav className="tabs" aria-label="Site settings sections">
        {(['identity', 'home', 'header', 'footer', 'themes', 'pages', 'text'] as const).map((t) => (
          <button key={t} type="button" aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}>
            {({ identity: 'Identity', home: 'Home sections', header: 'Header and announcement', footer: 'Footer', themes: 'Themes and colours', pages: 'Listing and form pages', text: 'Wording' } as const)[t]}
          </button>
        ))}
      </nav>

      {tab === 'identity' && (
        <div className="card">
          <BiField label="Organisation name" value={draft.identity.name} onChange={(v) => set((d) => ({ ...d, identity: { ...d.identity, name: v } }))} />
          <BiField label="Tagline (optional)" value={draft.identity.tagline} onChange={(v) => set((d) => ({ ...d, identity: { ...d.identity, tagline: v } }))} />
          <label>
            Logo (from Photos, optional)
            <select
              value={draft.identity.logoMediaId ?? ''}
              onChange={(e) => set((d) => ({ ...d, identity: { ...d.identity, logoMediaId: e.target.value || null } }))}
            >
              <option value="">No logo (show the name)</option>
              {media.map((m) => <option key={m.id} value={m.id}>{m.alt_text_en || m.id}</option>)}
            </select>
          </label>
          <p className="muted">The registration number is set by the technical team and is shown in the footer automatically.</p>
        </div>
      )}

      {tab === 'home' && (
        <HomeSections specs={state.homeSpecs} lists={draft.home} onChange={(home) => set((d) => ({ ...d, home }))} />
      )}
      {tab === 'header' && (
        <>
          <div className="card">
            <h3>Menu</h3>
            <ListEditor
              items={draft.header.nav}
              max={LIMITS.nav}
              onChange={(items) => set((d) => ({ ...d, header: { ...d.header, nav: items } }))}
            />
          </div>
          <div className="card">
            <h3>Donate button</h3>
            <BiField label="Button text" value={draft.header.donate.label} onChange={(v) => set((d) => ({ ...d, header: { ...d.header, donate: { ...d.header.donate, label: v } } }))} />
            <label>Link <input value={draft.header.donate.href} onChange={(e) => set((d) => ({ ...d, header: { ...d.header, donate: { ...d.header.donate, href: e.target.value } } }))} /></label>
          </div>
          <div className="card">
            <h3>Announcement bar</h3>
            <label className="check">
              <input type="checkbox" checked={draft.header.announcement.enabled} onChange={(e) => set((d) => ({ ...d, header: { ...d.header, announcement: { ...d.header.announcement, enabled: e.target.checked } } }))} />
              Show the announcement bar at the top of every page
            </label>
            <BiField label="Announcement text" value={draft.header.announcement.text} onChange={(v) => set((d) => ({ ...d, header: { ...d.header, announcement: { ...d.header.announcement, text: v } } }))} />
            <label>Link (optional) <input value={draft.header.announcement.href} onChange={(e) => set((d) => ({ ...d, header: { ...d.header, announcement: { ...d.header.announcement, href: e.target.value } } }))} /></label>
          </div>
        </>
      )}

      {tab === 'footer' && (
        <>
          {draft.footer.columns.map((col, ci) => (
            <div className="card" key={ci}>
              <div className="actions">
                <h3>Column {ci + 1}</h3>
                <button type="button" className="ghost" onClick={() => set((d) => ({ ...d, footer: { ...d.footer, columns: d.footer.columns.filter((_, i) => i !== ci) } }))}>Remove column</button>
              </div>
              <BiField label="Heading" value={col.heading} onChange={(v) => set((d) => ({ ...d, footer: { ...d.footer, columns: d.footer.columns.map((c, i) => (i === ci ? { ...c, heading: v } : c)) } }))} />
              <ListEditor
                items={col.links}
                max={LIMITS.linksPerColumn}
                onChange={(links) => set((d) => ({ ...d, footer: { ...d.footer, columns: d.footer.columns.map((c, i) => (i === ci ? { ...c, links } : c)) } }))}
              />
            </div>
          ))}
          {draft.footer.columns.length < LIMITS.columns && (
            <button type="button" onClick={() => set((d) => ({ ...d, footer: { ...d.footer, columns: [...d.footer.columns, { heading: blank(), links: [] }] } }))}>Add footer column</button>
          )}
          <div className="card">
            <h3>Bottom line links</h3>
            <ListEditor items={draft.footer.bottomLinks} max={LIMITS.bottomLinks} onChange={(items) => set((d) => ({ ...d, footer: { ...d.footer, bottomLinks: items } }))} />
          </div>
          <div className="card">
            <h3>Social links (https only)</h3>
            {draft.footer.socials.map((s, i) => (
              <div className="row" key={i}>
                <input aria-label="Name" value={s.label} onChange={(e) => set((d) => ({ ...d, footer: { ...d.footer, socials: d.footer.socials.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) } }))} />
                <input aria-label="Address" value={s.href} onChange={(e) => set((d) => ({ ...d, footer: { ...d.footer, socials: d.footer.socials.map((x, j) => (j === i ? { ...x, href: e.target.value } : x)) } }))} />
                <button type="button" className="ghost" onClick={() => set((d) => ({ ...d, footer: { ...d.footer, socials: d.footer.socials.filter((_, j) => j !== i) } }))}>Remove</button>
              </div>
            ))}
            {draft.footer.socials.length < LIMITS.socials && (
              <button type="button" onClick={() => set((d) => ({ ...d, footer: { ...d.footer, socials: [...d.footer.socials, { label: '', href: 'https://' }] } }))}>Add social link</button>
            )}
          </div>
        </>
      )}

      {tab === 'themes' && (
        <ThemeEditor
          draft={draft}
          themeId={themeId}
          setThemeId={setThemeId}
          onChange={(fn) => set(fn)}
        />
      )}

      {tab === 'pages' && (
        <>
          <p className="muted">Titles and introductions for the pages that list events, projects and impact, and for the forms. A form that is switched off shows a closed notice instead.</p>
          {PAGE_LISTINGS.map(([key, name]) => (
            <div className="card" key={key}>
              <h3>{name}</h3>
              <BiField label="Page title" value={draft.pages[key].title} onChange={(v) => set((d) => ({ ...d, pages: { ...d.pages, [key]: { ...d.pages[key], title: v } } }))} />
              <BiField label="Introduction (optional)" value={draft.pages[key].intro} onChange={(v) => set((d) => ({ ...d, pages: { ...d.pages, [key]: { ...d.pages[key], intro: v } } }))} />
            </div>
          ))}
          {PAGE_FORMS.map(([key, name]) => (
            <div className="card" key={key}>
              <h3>{name}</h3>
              <label className="check">
                <input type="checkbox" checked={draft.pages[key].open} onChange={(e) => set((d) => ({ ...d, pages: { ...d.pages, [key]: { ...d.pages[key], open: e.target.checked } } }))} />
                Accepting submissions
              </label>
              <BiField label="Page title" value={draft.pages[key].title} onChange={(v) => set((d) => ({ ...d, pages: { ...d.pages, [key]: { ...d.pages[key], title: v } } }))} />
              <BiField label="Introduction (optional)" value={draft.pages[key].intro} onChange={(v) => set((d) => ({ ...d, pages: { ...d.pages, [key]: { ...d.pages[key], intro: v } } }))} />
            </div>
          ))}
        </>
      )}

      {tab === 'text' && (
        <div className="card">
          <p className="muted">
            Every phrase the site shows: empty messages, table headings, form labels and buttons, form messages, donation wording and emails. Hindi is optional and falls back to English.
            Each field is labelled with the default English wording.
          </p>
          {wordingGroups(state.wording).map(([group, entries]) => (
            <details key={group} className="wording-group">
              <summary><strong>{group}</strong> <span className="muted">({entries.length})</span></summary>
              {entries.map((w) => (
                <BiField
                  key={w.key}
                  label={w.defaultEn}
                  hint={w.vars.length ? `You may use: ${w.vars.map((v) => `{${v}}`).join(', ')}` : undefined}
                  value={draft.strings[w.key] ?? { en: '', hi: '' }}
                  onChange={(v) => set((d) => ({ ...d, strings: { ...d.strings, [w.key]: v } }))}
                />
              ))}
            </details>
          ))}
        </div>
      )}
    </section>
  );
}

function BiField({ label, value, onChange, hint }: { label: string; value: Bi; onChange: (v: Bi) => void; hint?: string }) {
  return (
    <fieldset className="bi">
      <legend>{label}</legend>
      {hint && <p className="muted small">{hint}</p>}
      <label>English <input value={value.en} onChange={(e) => onChange({ ...value, en: e.target.value })} /></label>
      <label>Hindi <input value={value.hi} onChange={(e) => onChange({ ...value, hi: e.target.value })} /></label>
    </fieldset>
  );
}

const PAGE_LISTINGS: [TextKey, string][] = [
  ['events', 'Events'],
  ['projects', 'Our work (projects)'],
  ['impact', 'Impact'],
];
const PAGE_FORMS: [FormKey, string][] = [
  ['join', 'Join: membership and volunteering'],
  ['contact', 'Contact'],
  ['support', 'Support (donations)'],
];

function wordingGroups(entries: WordingEntry[]): [string, WordingEntry[]][] {
  const groups = new Map<string, WordingEntry[]>();
  for (const e of entries) groups.set(e.group, [...(groups.get(e.group) ?? []), e]);
  return [...groups.entries()];
}

function ListEditor({ items, max, onChange }: { items: NavItem[]; max: number; onChange: (items: NavItem[]) => void }) {
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j]!, next[i]!];
    onChange(next);
  };
  return (
    <div className="list-editor">
      {items.map((item, i) => (
        <div className="row" key={i}>
          <input aria-label="English label" value={item.label.en} onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, label: { ...x.label, en: e.target.value } } : x)))} />
          <input aria-label="Hindi label" value={item.label.hi} onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, label: { ...x.label, hi: e.target.value } } : x)))} />
          <input aria-label="Link" value={item.href} onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, href: e.target.value } : x)))} />
          <button type="button" className="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
          <button type="button" className="ghost" aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)}>↓</button>
          <button type="button" className="ghost" onClick={() => onChange(items.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      {items.length < max && <button type="button" onClick={() => onChange([...items, blankLink()])}>Add link</button>}
      <p className="muted">Links: a path such as /events for a page on this site, /verify for the verification page, or an https:// address.</p>
    </div>
  );
}

function ThemeEditor({
  draft,
  themeId,
  setThemeId,
  onChange,
}: {
  draft: SiteConfig;
  themeId: string | null;
  setThemeId: (id: string | null) => void;
  onChange: (fn: (d: SiteConfig) => SiteConfig) => void;
}) {
  const ids = Object.keys(draft.themes.list);
  const current = themeId && draft.themes.list[themeId] ? draft.themes.list[themeId] : null;

  const update = (patch: (t: Theme) => Theme) => {
    if (!themeId) return;
    onChange((d) => ({ ...d, themes: { ...d.themes, list: { ...d.themes.list, [themeId]: patch(d.themes.list[themeId]!) } } }));
  };

  async function addTheme() {
    if (ids.length >= LIMITS.themes) return;
    const name = await promptDialog('Name for the new theme (for example "Winter appeal")');
    if (!name || !name.trim()) return;
    const id = newId(name);
    onChange((d) => ({
      ...d,
      themes: {
        ...d.themes,
        list: { ...d.themes.list, [id]: { name: name.trim(), light: { ...START_LIGHT }, dark: { ...START_DARK }, fontSans: 'inter', fontDisplay: 'fraunces', radius: 14 } },
      },
    }));
    setThemeId(id);
  }

  return (
    <div className="card">
      <div className="actions">
        <label>
          Default palette for visitors
          <select value={draft.themes.active ?? ''} onChange={(e) => onChange((d) => ({ ...d, themes: { ...d.themes, active: e.target.value || null } }))}>
            <option value="">AAS Evergreen (default)</option>
            {ids.map((id) => <option key={id} value={id}>{draft.themes.list[id]!.name}</option>)}
          </select>
        </label>
        {ids.length < LIMITS.themes && <button type="button" onClick={addTheme}>New theme</button>}
      </div>
      <p className="muted">The three built-in palettes are always available to visitors and can be edited here. You can add up to eight custom themes.</p>
      {ids.length > 0 && (
        <label>
          Edit theme
          <select value={themeId ?? ''} onChange={(e) => setThemeId(e.target.value || null)}>
            {ids.map((id) => <option key={id} value={id}>{draft.themes.list[id]!.name}</option>)}
          </select>
        </label>
      )}
      {!current && <p className="muted">Create a theme to change colours, fonts and corner shape. Without an active theme the default design is shown.</p>}

      {current && themeId && (
        <>
          <label>Theme name <input value={current.name} onChange={(e) => update((t) => ({ ...t, name: e.target.value }))} /></label>
          <div className="row">
            <label>Body font
              <select value={current.fontSans} onChange={(e) => update((t) => ({ ...t, fontSans: e.target.value }))}>
                {FONTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <label>Heading font
              <select value={current.fontDisplay} onChange={(e) => update((t) => ({ ...t, fontDisplay: e.target.value }))}>
                {FONTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <label>Corner radius (px)
              <input type="number" min={0} max={LIMITS.radius} value={current.radius} onChange={(e) => update((t) => ({ ...t, radius: Number(e.target.value) }))} />
            </label>
          </div>
          <PaletteEditor title="Light mode" palette={current.light} onChange={(p) => update((t) => ({ ...t, light: p }))} />
          <PaletteEditor title="Dark mode" palette={current.dark} onChange={(p) => update((t) => ({ ...t, dark: p }))} />
          {!BUILT_IN_THEME_IDS.has(themeId) && <div className="actions">
            <button type="button" className="ghost" onClick={() => {
              onChange((d) => {
                const list = { ...d.themes.list };
                delete list[themeId];
                return { ...d, themes: { active: d.themes.active === themeId ? null : d.themes.active, list } };
              });
              setThemeId(null);
            }}>Delete this theme</button>
          </div>}
          <p className="muted">Each pair of colours is checked against accessibility contrast. The server refuses to save a theme that fails.</p>
        </>
      )}
    </div>
  );
}

function PaletteEditor({ title, palette, onChange }: { title: string; palette: Palette; onChange: (p: Palette) => void }) {
  return (
    <fieldset className="palette">
      <legend>{title}</legend>
      {COLOURS.map(([key, label]) => (
        <div className="row" key={key}>
          <label>{label}</label>
          <input type="color" aria-label={`${title}: ${label}`} value={HEX.test(palette[key]) ? palette[key] : '#000000'} onChange={(e) => onChange({ ...palette, [key]: e.target.value })} />
          <input aria-label={`${title}: ${label} hex`} value={palette[key]} onChange={(e) => onChange({ ...palette, [key]: e.target.value })} />
        </div>
      ))}
      <ul className="contrast" aria-label="Contrast checks">
        {PAIRS.map((p) => {
          const a = palette[p.a];
          const b = palette[p.b];
          if (!HEX.test(a) || !HEX.test(b)) return <li key={p.name}>{p.name}: enter six-digit colours</li>;
          const r = ratio(a, b);
          return (
            <li key={p.name} className={r >= p.min ? 'pass' : 'fail'}>
              {p.name}: {r.toFixed(2)}:1 {r >= p.min ? 'passes' : `needs ${p.min}:1`}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
