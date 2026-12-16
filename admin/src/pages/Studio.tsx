import { promptDialog } from '../dialogs';
import { DragEvent, ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { api, messageFor, postHtml, withStepUp } from '../api';
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { SortableBlock } from '../components/SortableBlock';
import { RichParagraph, SpanNodes, spansText, type RichSpan } from '../components/RichParagraph';
import { inspectStudioDraft } from '../studioPreflight';

type BlockType =
  | 'heading' | 'paragraph' | 'quote' | 'callout' | 'button' | 'divider' | 'image' | 'feed'
  | 'hero' | 'cards' | 'stats' | 'faq' | 'cta' | 'media-slider' | 'shared';
type FeedSource = 'impact' | 'activities' | 'reports' | 'transparency';
type Template = 'article' | 'landing' | 'narrow';

interface CardItem { title: string; text?: string; href?: string }
interface StatItem { value: string; label: string }
interface FaqItem { question: string; answer: string }
type MediaSliderSlide =
  | {
  type: 'image'; mediaId: string; alt: string; caption?: string;
} | {
  type: 'video'; mediaId: string; posterMediaId?: string; caption?: string;
}

/** Mirrors the server schema in src/studio/blocks.ts. The server checks again on save. */
interface Block {
  type: BlockType;
  rich?: RichSpan[];
  level?: 2 | 3;
  text?: string;
  cite?: string;
  tone?: 'info' | 'note';
  label?: string;
  href?: string;
  mediaId?: string;
  alt?: string;
  caption?: string;
  source?: FeedSource;
  title?: string;
  items?: unknown[];
  sectionId?: string;
  slides?: MediaSliderSlide[];
  autoplay?: boolean;
  interval?: number;
  dots?: boolean;
  arrows?: boolean;
  size?: 'medium' | 'large' | 'hero';
}

interface MediaItem { id: string; mime: string; alt_text_en: string; size_bytes?: number; consent_revoked_at?: number | null }
interface StudioPage { id: string; title: string; slug: string; lang: string; review_status: string; review_note: string | null; template: Template; blocks: Block[]; content_version: number }
interface PageSummary { id: string; slug: string; lang: string; title: string }
interface SectionSummary { id: string; name: string; lang: string; reviewStatus: string; published: boolean }
interface SectionDetail { id: string; name: string; lang: string; blocks: Block[]; reviewStatus: string; reviewNote: string | null; published: boolean; contentVersion: number }
interface CurrentUser { roles: string[] }

const FEEDS: Record<FeedSource, string> = {
  impact: 'Impact figures (approved)',
  activities: 'Activities (approved)',
  reports: 'Reports with public files',
  transparency: 'Governance records (approved, public files)',
};
const TEMPLATE_LABELS: Record<Template, string> = {
  article: 'Article (title, then content)',
  narrow: 'Narrow reading column',
  landing: 'Landing page (sections only, full width)',
};
const MAX_BLOCKS = 40;
const LABELS: Record<BlockType, string> = {
  heading: 'Heading',
  paragraph: 'Paragraph',
  quote: 'Quote',
  callout: 'Callout',
  button: 'Button',
  divider: 'Divider',
  image: 'Photo',
  feed: 'Live list',
  hero: 'Hero (large opening)',
  cards: 'Cards',
  stats: 'Statistics',
  faq: 'Questions and answers',
  cta: 'Call to action',
  'media-slider': 'Media slider',
  shared: 'Saved section',
};

/** Same rule as the server: a relative path, or https. Anything else is not offered as a link. */
function isSafeHref(href: string): boolean {
  if (/^\/(?!\/)[^\s\\]*$/.test(href)) return true;
  try {
    return new URL(href).protocol === 'https:';
  } catch {
    return false;
  }
}

function defaultBlock(type: BlockType): Block {
  switch (type) {
    case 'heading': return { type, level: 2, text: 'New heading' };
    case 'paragraph': return { type, text: 'New paragraph' };
    case 'quote': return { type, text: 'A short quotation', cite: '' };
    case 'callout': return { type, tone: 'info', text: 'Important note' };
    case 'button': return { type, label: 'Read more', href: '/support' };
    case 'divider': return { type };
    case 'image': return { type, mediaId: '', alt: '', caption: '' };
    case 'feed': return { type, source: 'impact' };
    case 'hero': return { type, title: 'Your headline', text: '', label: 'Donate', href: '/support' };
    case 'cards': return { type, items: [{ title: 'Card title', text: '', href: '' }] };
    case 'stats': return { type, items: [{ value: '0', label: 'Describe the figure' }] };
    case 'faq': return { type, items: [{ question: 'Question?', answer: 'Answer.' }] };
    case 'cta': return { type, text: 'What will you do today?', label: 'Get involved', href: '/join' };
    case 'media-slider': return { type, slides: [{ type: 'image', mediaId: '', alt: '', caption: '' }], autoplay: false, interval: 5, dots: true, arrows: true, size: 'large' };
    case 'shared': return { type, sectionId: '' };
  }
}

/**
 * Visual Website Studio. Edit a page (with its template) or a saved section (reusable blocks).
 * Saving keeps the item a draft; sending it for review uses the same approval as pages.
 */
export function Studio() {
  const [mode, setMode] = useState<'page' | 'section'>('page');
  const [pages, setPages] = useState<PageSummary[]>([]);
  const [pageId, setPageId] = useState('');
  const [page, setPage] = useState<StudioPage | null>(null);
  const [sections, setSections] = useState<SectionSummary[]>([]);
  const [sectionId, setSectionId] = useState('');
  const [section, setSection] = useState<SectionDetail | null>(null);
  const [sectionName, setSectionName] = useState('');
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [template, setTemplate] = useState<Template>('article');
  const [dirty, setDirty] = useState(false);
  const [newType, setNewType] = useState<BlockType>('paragraph');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [canApprove, setCanApprove] = useState(false);
  const dragFrom = useRef<number | null>(null);
  const [past, setPast] = useState<Block[][]>([]);
  const [future, setFuture] = useState<Block[][]>([]);
  const blocksRef = useRef(blocks);
  const templateRef = useRef(template);
  const sectionNameRef = useRef(sectionName);
  blocksRef.current = blocks;
  templateRef.current = template;
  sectionNameRef.current = sectionName;
  const [device, setDevice] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  // Live preview: the server renders the UNSAVED blocks with the real public layout.
  const [liveHtml, setLiveHtml] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState<'idle' | 'updating' | 'error'>('idle');
  const [liveError, setLiveError] = useState<string | null>(null);
  const liveSeq = useRef(0);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const loadSections = () =>
    api.get<{ sections: SectionSummary[] }>('/api/sections').then((d) => setSections(d.sections)).catch(() => setSections([]));

  useEffect(() => {
    api.get<{ pages: PageSummary[] }>('/api/cms/pages').then((d) => setPages(d.pages)).catch((err) => setError(messageFor(err)));
    api.get<{ media: MediaItem[] }>('/api/media').then((d) => setMedia(d.media)).catch(() => setMedia([]));
    api.get<{ user: CurrentUser }>('/api/auth/me').then((d) => setCanApprove(d.user.roles.includes('admin'))).catch(() => setCanApprove(false));
    loadSections();
  }, []);

  useEffect(() => {
    if (!pageId) return;
    setError(null);
    setMessage(null);
    api.get<{ page: StudioPage }>(`/api/studio/pages/${pageId}`)
      .then((d) => {
        setPage(d.page);
        resetBlocks(d.page.blocks);
        setTemplate(d.page.template ?? 'article');
        setDirty(false);
      })
      .catch((err) => setError(messageFor(err)));
  }, [pageId]);

  useEffect(() => {
    if (!sectionId) return;
    setError(null);
    setMessage(null);
    api.get<{ section: SectionDetail }>(`/api/sections/${sectionId}`)
      .then((d) => {
        setSection(d.section);
        setSectionName(d.section.name);
        resetBlocks(d.section.blocks);
        setDirty(false);
      })
      .catch((err) => setError(messageFor(err)));
  }, [sectionId]);

  const currentLang = mode === 'page' ? page?.lang : section?.lang;
  const approvedSections = sections.filter((s) => s.published && s.lang === currentLang);
  const blockTypes = (Object.keys(LABELS) as BlockType[]).filter((t) => (mode === 'section' ? t !== 'shared' : true));

  function update(next: Block[]) {
    commitBlocks(next);
    setDirty(true);
    setMessage(null);
  }

  function setField(index: number, patch: Partial<Block>) {
    update(blocks.map((b, i) => (i === index ? { ...b, ...patch } : b)));
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= blocks.length || from === to) return;
    const next = [...blocks];
    const [item] = next.splice(from, 1);
    if (!item) return;
    next.splice(to, 0, item);
    update(next);
  }

  function duplicate(index: number) {
    if (blocks.length >= MAX_BLOCKS) return;
    const original = blocks[index];
    if (!original) return;
    const copy = JSON.parse(JSON.stringify(original)) as Block;
    const next = [...blocks];
    next.splice(index + 1, 0, copy);
    update(next);
  }

  /** Drop from the sortable list. Ids are "block-<index>", so the index is read back from the id. */
  function onSortEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    move(Number(String(active.id).replace('block-', '')), Number(String(over.id).replace('block-', '')));
  }

  function onDragStart(i: number, e: DragEvent) {
    dragFrom.current = i;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(i));
  }

  function onDrop(i: number, e: DragEvent) {
    e.preventDefault();
    const from = dragFrom.current;
    dragFrom.current = null;
    setDragOver(null);
    if (from !== null) move(from, i);
  }

  /** Every change to the blocks goes through here, so it can be undone. */
  function commitBlocks(next: Block[]) {
    setPast((p) => [...p.slice(-99), blocks]);
    setFuture([]);
    setBlocks(next);
    setDirty(true);
  }

  /** Loading or switching a page starts a fresh history. */
  function resetBlocks(next: Block[]) {
    setPast([]);
    setFuture([]);
    setBlocks(next);
  }

  function undo() {
    const prev = past[past.length - 1];
    if (!prev) return;
    setPast(past.slice(0, -1));
    setFuture([blocks, ...future]);
    setBlocks(prev);
    setDirty(true);
  }

  function redo() {
    const next = future[0];
    if (!next) return;
    setFuture(future.slice(1));
    setPast([...past, blocks]);
    setBlocks(next);
    setDirty(true);
  }

  // Ctrl or Cmd with Z, Shift+Z or Y. Text fields keep their own undo.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((k === 'z' && e.shiftKey) || k === 'y') {
        e.preventDefault();
        redo();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  // Autosave, but only while the draft is unreviewed. A background save returns a page to draft,
  // so it must never run while an approver is reading the page.
  const canAutosave = mode === 'page' ? page?.review_status === 'draft' : section?.reviewStatus === 'draft';
  useEffect(() => {
    if (!dirty || busy || !canAutosave || !(pageId || sectionId)) return;
    const timer = window.setTimeout(() => {
      void save();
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [dirty, blocks, template, sectionName, busy, canAutosave]);

  async function save(): Promise<boolean> {
    const savedBlocks = blocks;
    const savedTemplate = template;
    const savedSectionName = sectionName;
    const expectedVersion = mode === 'page' ? page?.content_version : section?.contentVersion;
    if (expectedVersion === undefined) {
      setError('Could not confirm the current draft version. Reload this editor before saving.');
      return false;
    }
    setBusy(true);
    setError(null);
    try {
      let contentVersion: number;
      if (mode === 'page') {
        const saved = await api.put<{ contentVersion: number }>(`/api/studio/pages/${pageId}/blocks`, {
          blocks: savedBlocks,
          template: savedTemplate,
          expectedVersion,
        });
        contentVersion = saved.contentVersion;
        setPage((current) => current ? { ...current, content_version: contentVersion } : current);
      } else {
        const saved = await api.put<{ contentVersion: number }>(`/api/sections/${sectionId}`, {
          name: savedSectionName,
          blocks: savedBlocks,
          expectedVersion,
        });
        contentVersion = saved.contentVersion;
        setSection((current) => current ? { ...current, contentVersion } : current);
      }
      const hasNewerEdits =
        blocksRef.current !== savedBlocks ||
        templateRef.current !== savedTemplate ||
        sectionNameRef.current !== savedSectionName;
      setDirty(hasNewerEdits);
      setMessage(hasNewerEdits
        ? 'Draft saved. Newer edits are still waiting to save.'
        : `Draft saved (${savedBlocks.length} ${savedBlocks.length === 1 ? 'block' : 'blocks'}).`);
      return !hasNewerEdits;
    } catch (err) {
      setError(messageFor(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function sendForReview() {
    if (preflight.errors.length) {
      setError('Fix the accessibility and media issues below before sending this draft for review.');
      return;
    }
    if (dirty && !(await save())) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === 'page') {
        await api.post(`/api/cms/pages/${pageId}/submit`);
        const d = await api.get<{ page: StudioPage }>(`/api/studio/pages/${pageId}`);
        setPage(d.page);
      } else {
        await api.post(`/api/sections/${sectionId}/submit`);
        const d = await api.get<{ section: SectionDetail }>(`/api/sections/${sectionId}`);
        setSection(d.section);
        loadSections();
      }
      setMessage('Sent for review. An administrator who did not write it will approve it.');
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  }

  async function approveSection() {
    setBusy(true);
    setError(null);
    try {
      await withStepUp(() => api.post(`/api/sections/${sectionId}/approve`));
      const d = await api.get<{ section: SectionDetail }>(`/api/sections/${sectionId}`);
      setSection(d.section);
      loadSections();
      setMessage('Approved. Pages that use this section now show this version.');
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  }

  async function createSection() {
    const name = await promptDialog('Name for the saved section (for example "Donate call to action")');
    if (!name || !name.trim()) return;
    const lang = await promptDialog('Language: type en or hi', 'en');
    if (lang !== 'en' && lang !== 'hi') {
      setError('Language must be en or hi.');
      return;
    }
    setBusy(true);
    try {
      const d = await api.post<{ id: string }>('/api/sections', { name: name.trim(), lang, blocks: [{ type: 'paragraph', text: 'New section' }] });
      await loadSections();
      setMode('section');
      setSectionId(d.id);
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  }

  const selectedPage = useMemo(() => pages.find((p) => p.id === pageId), [pages, pageId]);

  useEffect(() => {
    const isPage = mode === 'page';
    if (isPage && !page) return;
    if (!isPage && !section) return;
    const controller = new AbortController();
    const seq = ++liveSeq.current;
    setLiveStatus('updating');
    const timer = window.setTimeout(async () => {
      try {
        const html = await postHtml('/api/studio/render', {
          blocks,
          template: isPage ? template : 'landing',
          lang: isPage ? page?.lang : section?.lang,
          title: isPage ? page?.title : sectionName || section?.name,
          slug: isPage ? page?.slug : 'section-preview',
          pageId: isPage ? page?.id : undefined,
        }, controller.signal);
        if (seq !== liveSeq.current) return;
        // Scripts cannot run in the sandboxed preview, so they are removed rather than left to log errors.
        setLiveHtml(html.replace(/<script\b[\s\S]*?<\/script>/gi, ''));
        setLiveError(null);
        setLiveStatus('idle');
      } catch (err) {
        if (controller.signal.aborted || seq !== liveSeq.current) return;
        setLiveError(messageFor(err));
        setLiveStatus('error');
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
    // Re-render on every edit to the unsaved blocks, the template, or the page/section identity.
  }, [mode, page, section, blocks, template, sectionName]);
  const reviewStatus = mode === 'page' ? page?.review_status : section?.reviewStatus;
  const reviewNote = mode === 'page' ? page?.review_note : section?.reviewNote;
  const preflight = useMemo(() => inspectStudioDraft(blocks, media), [blocks, media]);
  const hasItem = mode === 'page' ? Boolean(page) : Boolean(section);
  const statusText = reviewStatus === 'in_review' || reviewStatus === 'submitted'
    ? 'waiting for review'
    : reviewStatus === 'scheduled'
      ? 'scheduled'
      : reviewStatus === 'approved'
        ? 'approved'
        : 'draft';

  return (
    <section>
      <h2>Website studio</h2>
      <p className="muted">
        Build a page from blocks, or edit a saved section that many pages can share. Drag a block by its handle, or use the arrows.
      </p>

      <div className="row">
        <label>
          What to edit
          <select aria-label="What to edit" value={mode} onChange={(e) => { setMode(e.target.value as 'page' | 'section'); resetBlocks([]); setDirty(false); setMessage(null); }}>
            <option value="page">A page</option>
            <option value="section">A saved section</option>
          </select>
        </label>
        {mode === 'page' && (
          <label>
            Page
            <select aria-label="Page" value={pageId} onChange={(e) => setPageId(e.target.value)}>
              <option value="">Choose a page</option>
              {pages.map((p) => <option key={p.id} value={p.id}>{p.title} ({p.lang}, /{p.slug})</option>)}
            </select>
          </label>
        )}
        {mode === 'section' && (
          <>
            <label>
              Saved section
              <select value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
                <option value="">Choose a section</option>
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.lang}{s.published ? '' : ', not yet approved'})</option>
                ))}
              </select>
            </label>
            <button type="button" className="ghost" onClick={createSection} disabled={busy}>New saved section</button>
          </>
        )}
      </div>

      {error && <p role="alert" className="error">{error}</p>}
      {message && <p role="status" className="muted">{message}</p>}

      {hasItem && (
        <>
          <p className="muted">
            Status: {statusText}
            {reviewNote ? ` · Returned with note: ${reviewNote}` : ''}
            {dirty ? ' · Unsaved changes' : ''}
          </p>
          <details className="studio-help">
            <summary>Keyboard shortcuts and review checks</summary>
            <ul>
              <li>Undo: Ctrl/Cmd + Z</li>
              <li>Redo: Ctrl/Cmd + Shift + Z, or Ctrl + Y</li>
              <li>Reorder a block: focus its drag handle, press Space, use the arrow keys, then Space again.</li>
            </ul>
            <p>Before review, check that images have descriptive alt text, media is consented, and large files are optimized.</p>
          </details>
          {(preflight.errors.length > 0 || preflight.warnings.length > 0) && (
            <div className="studio-preflight" aria-label="Review checks">
              {preflight.errors.length > 0 && (
                <div role="alert">
                  <strong>Needs attention before review</strong>
                  <ul>{preflight.errors.map((item) => <li key={item}>{item}</li>)}</ul>
                </div>
              )}
              {preflight.warnings.length > 0 && (
                <div role="status">
                  <strong>Suggestions</strong>
                  <ul>{preflight.warnings.map((item) => <li key={item}>{item}</li>)}</ul>
                </div>
              )}
            </div>
          )}

          {mode === 'page' && (
            <label>
              Layout (template)
              <select value={template} onChange={(e) => { setTemplate(e.target.value as Template); setDirty(true); setMessage(null); }}>
                {(Object.keys(TEMPLATE_LABELS) as Template[]).map((t) => <option key={t} value={t}>{TEMPLATE_LABELS[t]}</option>)}
              </select>
            </label>
          )}
          {mode === 'section' && (
            <label>
              Name
              <input value={sectionName} maxLength={120} onChange={(e) => { setSectionName(e.target.value); setDirty(true); }} />
            </label>
          )}

          {blocks.length > 0 && (
            <nav className="studio-layers" aria-label="Layers: jump to a block">
              <ol>
                {blocks.map((b, i) => {
                  const text = (b as unknown as { text?: unknown }).text;
                  const hint = typeof text === 'string' && text.trim() ? `: ${text.trim().slice(0, 32)}` : '';
                  return (
                    <li key={i}>
                      <button
                        type="button"
                        className="ghost small"
                        onClick={() => {
                          const target = document.getElementById(`block-${i}`);
                          target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
                          target?.querySelector<HTMLElement>('button, input, textarea, select')?.focus();
                        }}
                      >
                        {i + 1}. {String(b.type).replace(/-/g, ' ')}{hint}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </nav>
          )}
          <div className="studio-grid">
            <div className="studio-blocks" aria-label="Blocks">
              {blocks.length === 0 && <p className="muted">No blocks yet. Add one below.</p>}
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onSortEnd}>
              <SortableContext items={blocks.map((_, i) => `block-${i}`)} strategy={verticalListSortingStrategy}>
              {blocks.map((b, i) => (
                <SortableBlock key={i} id={`block-${i}`} className={`block${dragOver === i ? ' block-drop' : ''}`}>
                {(handle) => (
                <>
                  <div className="block-head">
                    <span
                      className="drag-handle"
                      {...handle.attributes}
                      {...handle.listeners}
                      aria-label={`Reorder ${LABELS[b.type]} block ${i + 1}: press space, then the arrow keys`}
                      title="Drag to reorder"
                    >
                      ⠿
                    </span>
                    <strong>{LABELS[b.type]}</strong>
                    <span className="block-tools">
                      <button type="button" className="ghost small" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label="Move up">↑</button>
                      <button type="button" className="ghost small" onClick={() => move(i, i + 1)} disabled={i === blocks.length - 1} aria-label="Move down">↓</button>
                      <button type="button" className="ghost small" onClick={() => duplicate(i)} disabled={blocks.length >= MAX_BLOCKS} aria-label="Duplicate block">Duplicate</button>
                      <button type="button" className="ghost small" onClick={() => update(blocks.filter((_, j) => j !== i))} aria-label="Remove block">Remove</button>
                    </span>
                  </div>
                  <BlockFields block={b} media={media} sections={approvedSections} onChange={(patch) => setField(i, patch)} />
                </>
                )}
                </SortableBlock>
              ))}
              </SortableContext>
              </DndContext>

              <div className="block-add">
                <label>
                  Add a block
                  <select value={newType} onChange={(e) => setNewType(e.target.value as BlockType)}>
                    {blockTypes.map((t) => <option key={t} value={t}>{LABELS[t]}</option>)}
                  </select>
                </label>
                <button type="button" className="ghost" disabled={blocks.length >= MAX_BLOCKS} onClick={() => update([...blocks, defaultBlock(newType)])}>
                  Add block
                </button>
                {blocks.length >= MAX_BLOCKS && <p className="muted">A page can have up to {MAX_BLOCKS} blocks.</p>}
              </div>

              <div className="studio-actions">
                <button type="button" onClick={save} disabled={busy || !dirty}>Save draft</button>
                <button type="button" onClick={sendForReview} disabled={busy || reviewStatus !== 'draft' || preflight.errors.length > 0}>Send for review</button>
                {mode === 'section' && canApprove && section?.reviewStatus === 'submitted' && (
                  <button type="button" onClick={approveSection} disabled={busy}>Approve and publish</button>
                )}
              </div>
            </div>

            <aside className={`studio-preview studio-preview--${device}`} aria-label="Preview">
              <div className="studio-toolbar" role="toolbar" aria-label="Edit history and preview size">
                <button type="button" className="ghost small" onClick={undo} disabled={past.length === 0} aria-label="Undo">Undo</button>
                <button type="button" className="ghost small" onClick={redo} disabled={future.length === 0} aria-label="Redo">Redo</button>
                <span className="muted" role="status">
                  {dirty ? (canAutosave ? 'Unsaved, saving automatically' : 'Unsaved changes') : 'All changes saved'}
                </span>
                <span className="device-switch" role="group" aria-label="Preview size">
                  {(['desktop', 'tablet', 'mobile'] as const).map((d) => (
                    <button key={d} type="button" className="ghost small" aria-pressed={device === d} onClick={() => setDevice(d)}>
                      {d === 'desktop' ? 'Desktop' : d === 'tablet' ? 'Tablet' : 'Mobile'}
                    </button>
                  ))}
                </span>
              </div>
              <p className="muted" role="status">
                Live preview{mode === 'page' && selectedPage ? `: /${selectedPage.slug}` : ''} ·{' '}
                {liveStatus === 'updating' ? 'updating…' : liveStatus === 'error' ? `could not update: ${liveError}` : 'up to date'}
              </p>
              <div className="live-frame-wrap">
                {liveHtml === null ? (
                  <p className="muted">Preparing the preview…</p>
                ) : (
                  <iframe
                    title="Live preview of the public page"
                    // Same origin so the public stylesheet loads; no allow-scripts, so no script runs in the preview.
                    sandbox="allow-same-origin"
                    srcDoc={liveHtml}
                    className="live-frame"
                    style={{ width: device === 'desktop' ? '100%' : device === 'tablet' ? '768px' : '390px' }}
                  />
                )}
              </div>
            </aside>
          </div>
        </>
      )}
    </section>
  );
}

function BlockFields({ block, media, sections, onChange }: { block: Block; media: MediaItem[]; sections: SectionSummary[]; onChange: (patch: Partial<Block>) => void }) {
  switch (block.type) {
    case 'media-slider': {
      const slides = block.slides ?? [];
      const images = media.filter((m) => m.mime.startsWith('image/'));
      const videos = media.filter((m) => m.mime.startsWith('video/'));
      const setSlides = (next: MediaSliderSlide[]) => onChange({ slides: next });
      return (
        <div className="grid">
          <div className="row">
            <label className="check"><input type="checkbox" checked={block.autoplay ?? false} onChange={(e) => onChange({ autoplay: e.target.checked })} /> Autoplay</label>
            <label className="check"><input type="checkbox" checked={block.dots ?? true} onChange={(e) => onChange({ dots: e.target.checked })} /> Show dots</label>
            <label className="check"><input type="checkbox" checked={block.arrows ?? true} onChange={(e) => onChange({ arrows: e.target.checked })} /> Show arrows</label>
          </div>
          <label>Image interval (seconds)
            <input type="number" min={3} max={15} value={block.interval ?? 5} onChange={(e) => onChange({ interval: Math.max(3, Math.min(15, Number(e.target.value) || 3)) })} />
          </label>
          <label>Size
            <select value={block.size ?? 'large'} onChange={(e) => onChange({ size: e.target.value as 'medium' | 'large' | 'hero' })}>
              <option value="medium">Medium</option>
              <option value="large">Large</option>
              <option value="hero">Hero</option>
            </select>
          </label>
          <div className="item-list">
            {slides.map((slide, i) => (
              <fieldset className="item" key={i}>
                <legend>Slide {i + 1} ({slide.type})</legend>
                <label>Slide type
                  <select value={slide.type} onChange={(e) => {
                    const type = e.target.value as 'image' | 'video';
                    const next = [...slides];
                    next[i] = type === 'image'
                      ? { type: 'image', mediaId: '', alt: '', caption: slide.caption }
                      : { type: 'video', mediaId: '', caption: slide.caption };
                    setSlides(next);
                  }}>
                    <option value="image">Image</option>
                    <option value="video">Video</option>
                  </select>
                </label>
                {slide.type === 'image' ? (
                  <>
                    <label>Image from the library
                      <select value={slide.mediaId} onChange={(e) => {
                        const m = images.find((x) => x.id === e.target.value);
                        const next = [...slides];
                        next[i] = { ...slide, mediaId: e.target.value, alt: slide.alt || m?.alt_text_en || '' };
                        setSlides(next);
                      }}>
                        <option value="">Choose an image</option>
                        {images.map((m) => <option key={m.id} value={m.id}>{m.alt_text_en || m.id}</option>)}
                      </select>
                    </label>
                    {!slide.mediaId && <p className="error" role="alert">Choose an image for this slide.</p>}
                    <label>Alt text (required)<input maxLength={240} value={slide.alt} onChange={(e) => { const next = [...slides]; next[i] = { ...slide, alt: e.target.value }; setSlides(next); }} /></label>
                    {!slide.alt.trim() && <p className="error" role="alert">Alt text is required for every image.</p>}
                  </>
                ) : (
                  <>
                    <label>Video from the library
                      <select value={slide.mediaId} onChange={(e) => { const next = [...slides]; next[i] = { ...slide, mediaId: e.target.value }; setSlides(next); }}>
                        <option value="">Choose a video</option>
                        {videos.map((m) => <option key={m.id} value={m.id}>{m.alt_text_en || m.id}</option>)}
                      </select>
                    </label>
                    {!slide.mediaId && <p className="error" role="alert">Choose a video for this slide.</p>}
                    <label>Poster image (optional)
                      <select value={slide.posterMediaId ?? ''} onChange={(e) => { const next = [...slides]; next[i] = { ...slide, posterMediaId: e.target.value || undefined }; setSlides(next); }}>
                        <option value="">No poster</option>
                        {images.map((m) => <option key={m.id} value={m.id}>{m.alt_text_en || m.id}</option>)}
                      </select>
                    </label>
                  </>
                )}
                <label>Caption (optional)<input maxLength={200} value={slide.caption ?? ''} onChange={(e) => { const next = [...slides]; next[i] = { ...slide, caption: e.target.value } as MediaSliderSlide; setSlides(next); }} /></label>
                {(slide.caption?.length ?? 0) > 200 && <p className="error" role="alert">Keep the caption under 200 characters.</p>}
                <div className="row-actions">
                  <button type="button" className="ghost small" disabled={i === 0} onClick={() => { const next = [...slides]; const item = next.splice(i, 1)[0]; if (item) { next.splice(i - 1, 0, item); setSlides(next); } }}>Move up</button>
                  <button type="button" className="ghost small" disabled={i === slides.length - 1} onClick={() => { const next = [...slides]; const item = next.splice(i, 1)[0]; if (item) { next.splice(i + 1, 0, item); setSlides(next); } }}>Move down</button>
                  <button type="button" className="ghost small" disabled={slides.length <= 1} onClick={() => setSlides(slides.filter((_, j) => j !== i))}>Remove slide</button>
                </div>
              </fieldset>
            ))}
            {slides.length < 10 && <button type="button" className="ghost" onClick={() => setSlides([...slides, { type: 'image', mediaId: '', alt: '', caption: '' }])}>Add slide</button>}
            {slides.length >= 10 && <p className="muted">A slider can contain up to 10 slides.</p>}
          </div>
        </div>
      );
    }
    case 'image': {
      const chosen = media.find((m) => m.id === block.mediaId);
      return (
        <div className="grid">
          <label>
            Photo from the library
            <select
              value={block.mediaId ?? ''}
              onChange={(e) => {
                const m = media.find((x) => x.id === e.target.value);
                onChange({ mediaId: e.target.value, alt: block.alt || m?.alt_text_en || '' });
              }}
            >
              <option value="">Choose a photo</option>
              {media.map((m) => <option key={m.id} value={m.id}>{m.alt_text_en || m.id}</option>)}
            </select>
          </label>
          {!chosen && media.length === 0 && <p className="muted">No photos yet. Upload one in Photos first (only photos with consent can be used).</p>}
          <label>Description for screen readers (required)<input maxLength={240} value={block.alt ?? ''} onChange={(e) => onChange({ alt: e.target.value })} /></label>
          <label>Caption (optional)<input maxLength={200} value={block.caption ?? ''} onChange={(e) => onChange({ caption: e.target.value })} /></label>
        </div>
      );
    }
    case 'feed':
      return (
        <div className="grid">
          <label>What to show
            <select value={block.source ?? 'impact'} onChange={(e) => onChange({ source: e.target.value as FeedSource })}>
              {(Object.keys(FEEDS) as FeedSource[]).map((k) => <option key={k} value={k}>{FEEDS[k]}</option>)}
            </select>
          </label>
          <p className="muted">This list fills in automatically from approved records, so unapproved items never appear.</p>
        </div>
      );
    case 'heading':
      return (
        <div className="grid">
          <label>Text<input value={block.text ?? ''} maxLength={200} onChange={(e) => onChange({ text: e.target.value })} /></label>
          <label>Level
            <select value={block.level ?? 2} onChange={(e) => onChange({ level: Number(e.target.value) as 2 | 3 })}>
              <option value={2}>Section</option>
              <option value={3}>Sub-section</option>
            </select>
          </label>
        </div>
      );
    case 'paragraph':
      return (
        <div className="field">
          <span className="field__label">Text (select words to make them bold or italic)</span>
          <RichParagraph
            spans={block.rich ?? [{ text: block.text ?? '' }]}
            onChange={(rich) => onChange({ rich, text: spansText(rich) })}
          />
        </div>
      );
    case 'quote':
      return (
        <div className="grid">
          <label>Quotation<textarea rows={2} maxLength={500} value={block.text ?? ''} onChange={(e) => onChange({ text: e.target.value })} /></label>
          <label>Attribution (optional)<input maxLength={120} value={block.cite ?? ''} onChange={(e) => onChange({ cite: e.target.value })} /></label>
        </div>
      );
    case 'callout':
      return (
        <div className="grid">
          <label>Text<textarea rows={2} maxLength={600} value={block.text ?? ''} onChange={(e) => onChange({ text: e.target.value })} /></label>
          <label>Tone
            <select value={block.tone ?? 'info'} onChange={(e) => onChange({ tone: e.target.value as 'info' | 'note' })}>
              <option value="info">Information</option>
              <option value="note">Note</option>
            </select>
          </label>
        </div>
      );
    case 'button':
      return <LinkFields label={block.label ?? ''} href={block.href ?? ''} onChange={onChange} labelMax={60} />;
    case 'divider':
      return <p className="muted">A horizontal line.</p>;
    case 'hero':
      return (
        <div className="grid">
          <label>Headline<input maxLength={200} value={block.title ?? ''} onChange={(e) => onChange({ title: e.target.value })} /></label>
          <label>Supporting text (optional)<textarea rows={2} maxLength={600} value={block.text ?? ''} onChange={(e) => onChange({ text: e.target.value })} /></label>
          <p className="muted">Optional button: fill in both the label and the link, or leave both empty.</p>
          <LinkFields label={block.label ?? ''} href={block.href ?? ''} onChange={onChange} labelMax={60} allowEmpty />
        </div>
      );
    case 'cards':
      return (
        <ItemList
          items={(block.items ?? []) as CardItem[]}
          max={6}
          addLabel="Add card"
          empty={{ title: 'Card title', text: '', href: '' }}
          onChange={(items) => onChange({ items })}
          render={(item, set) => (
            <>
              <label>Title<input maxLength={120} value={item.title} onChange={(e) => set({ title: e.target.value })} /></label>
              <label>Text (optional)<textarea rows={2} maxLength={400} value={item.text ?? ''} onChange={(e) => set({ text: e.target.value })} /></label>
              <label>Link (optional)<input value={item.href ?? ''} onChange={(e) => set({ href: e.target.value })} aria-invalid={Boolean(item.href) && !isSafeHref(item.href ?? '')} /></label>
            </>
          )}
        />
      );
    case 'stats':
      return (
        <ItemList
          items={(block.items ?? []) as StatItem[]}
          max={6}
          addLabel="Add figure"
          empty={{ value: '0', label: 'Describe the figure' }}
          onChange={(items) => onChange({ items })}
          render={(item, set) => (
            <>
              <label>Figure<input maxLength={40} value={item.value} onChange={(e) => set({ value: e.target.value })} /></label>
              <label>What it counts<input maxLength={120} value={item.label} onChange={(e) => set({ label: e.target.value })} /></label>
            </>
          )}
        />
      );
    case 'faq':
      return (
        <ItemList
          items={(block.items ?? []) as FaqItem[]}
          max={15}
          addLabel="Add question"
          empty={{ question: 'Question?', answer: 'Answer.' }}
          onChange={(items) => onChange({ items })}
          render={(item, set) => (
            <>
              <label>Question<input maxLength={250} value={item.question} onChange={(e) => set({ question: e.target.value })} /></label>
              <label>Answer<textarea rows={3} maxLength={1500} value={item.answer} onChange={(e) => set({ answer: e.target.value })} /></label>
            </>
          )}
        />
      );
    case 'cta':
      return (
        <div className="grid">
          <label>Text<textarea rows={2} maxLength={400} value={block.text ?? ''} onChange={(e) => onChange({ text: e.target.value })} /></label>
          <LinkFields label={block.label ?? ''} href={block.href ?? ''} onChange={onChange} labelMax={60} />
        </div>
      );
    case 'shared':
      return (
        <div className="grid">
          <label>Section
            <select value={block.sectionId ?? ''} onChange={(e) => onChange({ sectionId: e.target.value })}>
              <option value="">Choose an approved section</option>
              {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          {sections.length === 0 && <p className="muted">No approved sections in this page's language yet. Create one under Saved section, then approve it.</p>}
          <p className="muted">Changing the section updates every page that uses it, once the new version is approved.</p>
        </div>
      );
  }
}

function LinkFields({ label, href, onChange, labelMax, allowEmpty = false }: { label: string; href: string; onChange: (patch: Partial<Block>) => void; labelMax: number; allowEmpty?: boolean }) {
  const invalid = href !== '' && !isSafeHref(href);
  return (
    <div className="grid">
      <label>Button label<input maxLength={labelMax} value={label} onChange={(e) => onChange({ label: e.target.value })} /></label>
      <label>
        Link (a page on this site starting with /, or an https address)
        <input value={href} onChange={(e) => onChange({ href: e.target.value })} aria-invalid={invalid} />
      </label>
      {invalid && <p className="error">Use a link starting with / or https://</p>}
      {allowEmpty && label === '' && href === '' && <p className="muted">No button will be shown.</p>}
    </div>
  );
}

function ItemList<T extends object>({
  items,
  max,
  addLabel,
  empty,
  onChange,
  render,
}: {
  items: T[];
  max: number;
  addLabel: string;
  empty: T;
  onChange: (items: T[]) => void;
  render: (item: T, set: (patch: Partial<T>) => void) => ReactNode;
}) {
  return (
    <div className="item-list">
      {items.map((item, i) => (
        <fieldset key={i} className="item">
          <legend>Item {i + 1}</legend>
          {render(item, (patch) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x))))}
          <button type="button" className="ghost small" disabled={items.length <= 1} onClick={() => onChange(items.filter((_, j) => j !== i))}>Remove item</button>
        </fieldset>
      ))}
      {items.length < max && <button type="button" className="ghost" onClick={() => onChange([...items, { ...empty }])}>{addLabel}</button>}
    </div>
  );
}

/** Preview with the same structure as the public page. React escapes all text. */