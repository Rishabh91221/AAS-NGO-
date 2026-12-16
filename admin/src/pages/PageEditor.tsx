import { confirmDialog } from '../dialogs';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { api, messageFor } from '../api';
import { translationStatus } from '../translation';

interface PageOption {
  id: string;
  slug: string;
  lang: string;
  title: string;
}

interface MediaOption {
  id: string;
  label: string;
}

interface PageDetail {
  id: string;
  slug: string;
  lang: string;
  title: string;
  draft_body: string;
  draft_blocks: string | null;
  seo_title: string | null;
  seo_description: string | null;
  seo_image_media_id: string | null;
  review_status: string;
  content_version: number;
  published_at?: number | null;
  archived_at?: number | null;
}

interface Revision {
  id: string;
  title: string;
  created_at: number;
  created_by: string | null;
}

interface RevisionPreview {
  id: string;
  title: string;
  body: string;
  draft_blocks: string | null;
  template: string | null;
  created_at: number;
}

const SEO_TITLE_MAX = 70;
const SEO_DESCRIPTION_MAX = 160;
const when = (ts: number) => new Date(ts * 1000).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const otherLang = (lang: string) => (lang === 'en' ? 'hi' : 'en');
const LANG_NAME: Record<string, string> = { en: 'English', hi: 'Hindi' };

/**
 * Edits a page's text and search details, shows its earlier versions, previews the draft, and
 * manages the other-language version. Text saved here replaces the page's Studio blocks.
 */
/**
 * Edits the other-language version of the same page on the same screen. It saves to its own row,
 * so each language keeps its own review status, history and publish state.
 */
function CounterpartPane({ pageId, lang }: { pageId: string; lang: string }) {
  type PaneValues = { title: string; body: string; seoTitle: string; seoDescription: string };
  const pane = useForm<PaneValues>({ defaultValues: { title: '', body: '', seoTitle: '', seoDescription: '' } });
  const { register, handleSubmit, reset, formState: { isSubmitting } } = pane;
  const [detail, setDetail] = useState<PageDetail | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setDetail(null);
    setError(null);
    api
      .get<{ page: PageDetail }>(`/api/cms/pages/${pageId}`)
      .then((d) => {
        if (!active) return;
        setDetail(d.page);
        reset({
          title: d.page.title,
          body: d.page.draft_body,
          seoTitle: d.page.seo_title ?? '',
          seoDescription: d.page.seo_description ?? '',
        });
      })
      .catch((e) => active && setError(messageFor(e)));
    return () => {
      active = false;
    };
  }, [pageId, reset]);

  const save = handleSubmit(async (values) => {
    if (!detail) return;
    if (detail.draft_blocks && !await confirmDialog(`The ${LANG_NAME[lang]} version was built in the Studio. Saving text here replaces its blocks. Continue?`)) return;
    setMessage(null);
    setError(null);
    try {
      await api.put(`/api/cms/pages/${detail.id}`, {
        title: values.title,
        body: values.body,
        seoTitle: values.seoTitle,
        seoDescription: values.seoDescription,
        seoImageMediaId: detail.seo_image_media_id || null,
      });
      setMessage(`${LANG_NAME[lang]} draft saved. Send it for review when it is ready.`);
    } catch (err) {
      setError(messageFor(err));
    }
  });

  if (error && !detail) return <p role="alert" className="error">{error}</p>;
  if (!detail) return <p className="muted" role="status">Loading the {LANG_NAME[lang]} version…</p>;

  return (
    <form onSubmit={save} className="form" noValidate aria-label={`${LANG_NAME[lang]} version`}>
      <h3>{LANG_NAME[lang]} version, edited here</h3>
      <label>
        Title ({LANG_NAME[lang]})
        <input {...register('title', { required: 'Enter a title.', maxLength: { value: 200, message: 'Keep the title under 200 characters.' } })} />
      </label>
      <label>
        Text ({LANG_NAME[lang]})
        <textarea rows={8} {...register('body')} />
      </label>
      <label>
        Search title ({LANG_NAME[lang]})
        <input {...register('seoTitle')} maxLength={SEO_TITLE_MAX + 20} />
      </label>
      <label>
        Search description ({LANG_NAME[lang]})
        <textarea rows={3} {...register('seoDescription')} maxLength={SEO_DESCRIPTION_MAX + 40} />
      </label>
      <div className="row">
        <button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : `Save ${LANG_NAME[lang]} draft`}</button>
      </div>
      {message && <p role="status" className="muted">{message}</p>}
      {error && <p role="alert" className="error">{error}</p>}
    </form>
  );
}

export function PageEditor({ pages }: { pages: PageOption[] }) {
  const [pageId, setPageId] = useState('');
  const [detail, setDetail] = useState<PageDetail | null>(null);
  type EditorValues = { title: string; body: string; seoTitle: string; seoDescription: string; seoImageMediaId: string };
  const editor = useForm<EditorValues>({ defaultValues: { title: '', body: '', seoTitle: '', seoDescription: '', seoImageMediaId: '' } });
  const { register, handleSubmit, reset, watch, formState: { isSubmitting: savingPage } } = editor;
  const seoTitleLength = (watch('seoTitle') ?? '').length;
  const seoDescriptionLength = (watch('seoDescription') ?? '').length;
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [revisionPreview, setRevisionPreview] = useState<RevisionPreview | null>(null);
  const [media, setMedia] = useState<MediaOption[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .get<{ media: MediaOption[] }>('/api/editorial/media')
      .then((d) => setMedia(d.media))
      .catch((e) => setError(messageFor(e)));
  }, []);

  async function load(id: string) {
    setPageId(id);
    setMessage(null);
    setError(null);
    setDetail(null);
    setRevisions([]);
    setRevisionPreview(null);
    if (!id) return;
    try {
      const [p, r] = await Promise.all([
        api.get<{ page: PageDetail }>(`/api/cms/pages/${id}`),
        api.get<{ revisions: Revision[] }>(`/api/cms/pages/${id}/revisions`),
      ]);
      setDetail(p.page);
      setRevisions(r.revisions);
      reset({
        title: p.page.title,
        body: p.page.draft_body,
        seoTitle: p.page.seo_title ?? '',
        seoDescription: p.page.seo_description ?? '',
        seoImageMediaId: p.page.seo_image_media_id ?? '',
      });
    } catch (e) {
      setError(messageFor(e));
    }
  }

  async function run(action: () => Promise<unknown>, done: string) {
    if (!detail) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await action();
      await load(detail.id);
      setMessage(done);
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  }

  const save = handleSubmit(async (values) => {
    if (!detail) return;
    if (detail.draft_blocks && !await confirmDialog('This page was built in the Studio. Saving text here replaces its blocks. Continue?')) return;
    void run(
      () =>
        api.put(`/api/cms/pages/${detail.id}`, {
          title: values.title,
          body: values.body,
          seoTitle: values.seoTitle,
          seoDescription: values.seoDescription,
          seoImageMediaId: values.seoImageMediaId || null,
          expectedVersion: detail.content_version,
        }),
      'Draft saved. Send it for review when it is ready.',
    );
  });

  async function restore(rev: Revision) {
    if (!detail) return;
    if (!await confirmDialog(`Restore "${rev.title}" as the draft? The current draft is kept in the history.`)) return;
    void run(
      () => api.post(`/api/cms/pages/${detail.id}/restore/${rev.id}`, { expectedVersion: detail.content_version }),
      'Restored to the draft.',
    );
  }

  async function compareRevision(rev: Revision) {
    if (!detail) return;
    setError(null);
    try {
      const result = await api.get<{ revision: RevisionPreview }>(`/api/cms/pages/${detail.id}/revisions/${rev.id}`);
      setRevisionPreview(result.revision);
    } catch (err) {
      setError(messageFor(err));
    }
  }

  function createCounterpart() {
    if (!detail) return;
    const lang = otherLang(detail.lang);
    void run(
      () => api.post('/api/cms/pages', { slug: detail.slug, lang, title: detail.title, body: detail.draft_body }),
      `${LANG_NAME[lang]} version created. It starts as a copy of this text, so translate it before sending it for review.`,
    );
  }

  function preview() {
    if (!detail) return;
    window.open(`/api/cms/pages/${detail.id}/preview`, '_blank', 'noopener');
  }

  const counterpart = detail ? pages.find((p) => p.slug === detail.slug && p.lang !== detail.lang) : undefined;
  const [counterpartDetail, setCounterpartDetail] = useState<PageDetail | null>(null);
  const counterpartId = counterpart?.id;
  useEffect(() => {
    if (!counterpartId) {
      setCounterpartDetail(null);
      return;
    }
    let active = true;
    api
      .get<{ page: PageDetail }>(`/api/cms/pages/${counterpartId}`)
      .then((d) => { if (active) setCounterpartDetail(d.page); })
      .catch(() => { if (active) setCounterpartDetail(null); });
    return () => { active = false; };
  }, [counterpartId]);
  // Shown only once the linked version has loaded, so a slow request never reads as "missing".
  const linkedLoaded = !counterpartId || counterpartDetail?.id === counterpartId;
  const translationNote = detail && linkedLoaded
    ? translationStatus(detail, counterpartDetail?.id === counterpartId ? counterpartDetail : null)
    : null;

  // The other-language pane sits beside the main editor on wide screens and stacks on narrow ones.
  const counterpartPaneNode = counterpart ? (
    <section className="card form bilingual-pane" aria-label={`${LANG_NAME[counterpart.lang]} version`}>
      <CounterpartPane pageId={counterpart.id} lang={counterpart.lang} />
    </section>
  ) : null;

  return (
    <div className={counterpart ? 'bilingual-grid' : undefined}>
    <section className="card form" aria-labelledby="page-editor-heading">
      <h2 id="page-editor-heading">Edit a page</h2>
      <p className="muted">Choose a page to edit its text, search details and history. Text saved here replaces the page's Studio blocks.</p>
      <label>
        Page
        <select value={pageId} onChange={(e) => void load(e.target.value)}>
          <option value="">Choose a page</option>
          {pages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title} ({LANG_NAME[p.lang] ?? p.lang})
            </option>
          ))}
        </select>
      </label>

      {detail && (
        <>
          <p className="muted" role="status">
            Status: {detail.review_status === 'in_review' ? 'waiting for review' : detail.review_status}.
          </p>

          <form onSubmit={save} className="form" noValidate>
            <label>
              Title
              <input {...register('title', { required: 'Enter a title.', maxLength: { value: 200, message: 'Keep the title under 200 characters.' } })} />
            </label>
            <label>
              Text (a blank line starts a new paragraph)
              <textarea rows={10} {...register('body')} />
            </label>

            <h3>Search and sharing</h3>
            <label>
              Search title (leave empty to use the page title)
              <input
                {...register('seoTitle')}
                maxLength={SEO_TITLE_MAX + 20}
                aria-describedby="seo-title-count"
              />
              <span id="seo-title-count" className="muted">
                {seoTitleLength}/{SEO_TITLE_MAX} characters
              </span>
            </label>
            <label>
              Search description
              <textarea
                rows={3}
                {...register('seoDescription')}
                maxLength={SEO_DESCRIPTION_MAX + 40}
                aria-describedby="seo-desc-count"
              />
              <span id="seo-desc-count" className="muted">
                {seoDescriptionLength}/{SEO_DESCRIPTION_MAX} characters
              </span>
            </label>
            <label>
              Image when shared (consented library only)
              <select {...register('seoImageMediaId')}>
                <option value="">No image</option>
                {media.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="row">
              <button type="submit" disabled={busy || savingPage}>
                {busy || savingPage ? 'Saving…' : 'Save draft'}
              </button>
              <button type="button" className="ghost" onClick={preview}>
                Preview draft
              </button>
            </div>
          </form>

          <h3>Other language</h3>
          {translationNote && (
            <p className={`translation-status ${translationNote.tone}`} role="status" data-state={translationNote.state}>
              {translationNote.message}
            </p>
          )}
          {counterpart ? (
            <>
              <p className="muted">
                {LANG_NAME[counterpart.lang]} version: <strong>{counterpart.title}</strong>. You can edit it below, on this screen.
              </p>
            </>
          ) : (
            <div className="row">
              <p className="muted">There is no {LANG_NAME[otherLang(detail.lang)]} version of this page.</p>
              <button type="button" className="ghost" onClick={createCounterpart} disabled={busy}>
                Create {LANG_NAME[otherLang(detail.lang)]} version
              </button>
            </div>
          )}

          <h3>History</h3>
          {revisions.length === 0 ? (
            <p className="muted">No earlier versions yet. A version is kept each time the text is saved.</p>
          ) : (
            <ul className="history-list">
              {revisions.map((r) => (
                <li key={r.id}>
                  <span>
                    {r.title} <span className="muted">· {when(r.created_at)}</span>
                  </span>
                  <button type="button" className="ghost small" onClick={() => void compareRevision(r)} disabled={busy}>
                    Compare
                  </button>
                  <button type="button" className="ghost small" onClick={() => restore(r)} disabled={busy}>
                    Restore
                  </button>
                </li>
              ))}
            </ul>
          )}
          {revisionPreview && (
            <section className="revision-comparison" aria-labelledby="revision-comparison-heading" aria-live="polite">
              <div className="row">
                <h4 id="revision-comparison-heading">Revision comparison · {when(revisionPreview.created_at)}</h4>
                <button type="button" className="ghost small" onClick={() => setRevisionPreview(null)}>Close</button>
              </div>
              <div className="revision-comparison__columns">
                <article>
                  <h5>Saved revision</h5>
                  <strong>{revisionPreview.title}</strong>
                  <pre>{revisionPreview.body}</pre>
                </article>
                <article>
                  <h5>Current draft</h5>
                  <strong>{detail.title}</strong>
                  <pre>{detail.draft_body}</pre>
                </article>
              </div>
            </section>
          )}
        </>
      )}

      {message && <p role="status">{message}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
    {counterpartPaneNode}
    </div>
  );
}
