import { confirmDialog, promptDialog } from '../dialogs';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable } from '../components/DataTable';
import { StatusBadge } from '../components/StatusBadge';
import { api, messageFor, withStepUp } from '../api';
import { HeroPanel } from './HeroPanel';
import { PageEditor } from './PageEditor';

interface PageSummary {
  id: string;
  slug: string;
  lang: 'en' | 'hi';
  title: string;
  published_at: number | null;
  has_unpublished_changes: number;
  review_status: 'draft' | 'in_review' | 'scheduled';
  publish_at: number | null;
  archived_at: number | null;
  archived_by_name?: string | null;
  restored_at?: number | null;
  restored_by_name?: string | null;
  has_counterpart?: number | boolean;
  has_verification_marker?: number | boolean;
  archived_by: string | null;
}

const when = (ts: number) => new Date(ts * 1000).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

function statusText(p: PageSummary): string {
  if (p.archived_at) return `Archived ${when(p.archived_at)}${p.archived_by_name ? ` by ${p.archived_by_name}` : ''}`;
  if (p.restored_at && p.published_at === null) return `Draft, restored ${when(p.restored_at)}${p.restored_by_name ? ` by ${p.restored_by_name}` : ''}`;
  if (p.review_status === 'in_review') return 'Waiting for review';
  if (p.review_status === 'scheduled' && p.publish_at) return `Scheduled for ${when(p.publish_at)}`;
  if (p.published_at === null) return 'Draft';
  return p.has_unpublished_changes ? 'Published, with unpublished changes' : 'Published';
}

/**
 * Website pages. Editors write and send for review. Approvers (administrators) publish or
 * schedule. The server enforces that the approver is not the person who submitted the page.
 */
export function PagesList({ canApprove, canWrite }: { canApprove: boolean; canWrite: boolean }) {
  const [items, setItems] = useState<PageSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  type NewPageForm = { slug: string; lang: 'en' | 'hi'; title: string; body: string };
  const newPage = useForm<NewPageForm>({ defaultValues: { slug: '', lang: 'en', title: '', body: '' }, mode: 'onTouched' });
  const { register, handleSubmit, reset, formState: { errors, isSubmitting, isDirty } } = newPage;
  const [listFilter, setListFilter] = useState<'active' | 'archived' | 'all'>('active');

  async function refresh() {
    try {
      setItems((await api.get<{ pages: PageSummary[] }>(`/api/cms/pages?status=${listFilter}`)).pages);
    } catch {
      setError('Could not load pages.');
    }
  }

  useEffect(() => {
    refresh();
  }, [listFilter]);

  async function run(label: string | ((result: unknown) => string), action: () => Promise<unknown>) {
    setError(null);
    setNotice(null);
    try {
      const result = await withStepUp(action);
      setNotice(typeof label === 'function' ? label(result) : label);
      await refresh();
    } catch (err) {
      setError(messageFor(err));
    }
  }

  const create = handleSubmit(async (values) => {
    setError(null);
    try {
      await api.post('/api/cms/pages', values);
      reset({ slug: '', lang: 'en', title: '', body: '' });
      setNotice('Draft saved.');
      await refresh();
    } catch (err) {
      setError(messageFor(err));
    }
  });

  async function schedule(id: string) {
    const value = await promptDialog('Publish on (date and time, for example 2027-01-15 09:00). Times are in your local time.');
    if (!value) return;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      setError('That date and time is not valid.');
      return;
    }
    run('Scheduled.', () => api.post(`/api/cms/pages/${id}/schedule`, { publishAt: date.toISOString() }));
  }

  async function reject(id: string) {
    const note = await promptDialog('What should the author change? (The author will see this note.)');
    if (!note || !note.trim()) return;
    run('Sent back to the author.', () => api.post(`/api/cms/pages/${id}/reject`, { note: note.trim() }));
  }

  function renderActions(p: PageSummary) {
    return (
      <>
          {canWrite && p.review_status === 'draft' && (
            <button type="button" className="ghost small" onClick={() => run('Sent for review.', () => api.post(`/api/cms/pages/${p.id}/submit`))}>
              Send for review
            </button>
          )}
          {canApprove && p.review_status === 'in_review' && (
            <>
              <button type="button" className="ghost small" onClick={() => run(
                  (result) => {
                    const warnings = (result as { warnings?: string[] } | null)?.warnings ?? [];
                    const other = p.lang === 'hi' ? 'English' : 'Hindi';
                    return warnings.includes('no_counterpart')
                      ? `Published. There is no ${other} version of this page yet. Create it so both languages stay in step.`
                      : 'Published.';
                  },
                  () => api.post(`/api/cms/pages/${p.id}/publish`),
                )}>Publish</button>
              <button type="button" className="ghost small" onClick={() => schedule(p.id)}>Schedule</button>
              <button type="button" className="ghost small" onClick={() => reject(p.id)}>Send back</button>
            </>
          )}
          {canApprove && p.review_status === 'scheduled' && (
            <button type="button" className="ghost small" onClick={() => reject(p.id)}>Cancel schedule</button>
          )}
          {canApprove && p.published_at !== null && !p.archived_at && <button type="button" className="ghost small" onClick={async () => { const ok = await confirmDialog('Unpublish this page? The live version will be removed, but the draft and revision history will remain.'); if (ok) run('Page unpublished.', () => api.post(`/api/cms/pages/${p.id}/unpublish`)); }}>Unpublish</button>}
          {canApprove && !p.archived_at && (
            <button type="button" className="ghost small" onClick={async () => {
              const ok = await confirmDialog('Archive this page? It will be removed from the public site and the default list. Revision history is kept. You can restore it later.');
              if (ok) run('Page archived.', () => api.post(`/api/cms/pages/${p.id}/archive`));
            }}>Archive</button>
          )}
          {canApprove && p.archived_at && (
            <button type="button" className="ghost small" onClick={async () => {
              const ok = await confirmDialog('Restore this page? It returns as a draft and must be reviewed again before it can become public.');
              if (ok) run('Page restored to draft.', () => api.post(`/api/cms/pages/${p.id}/restore`));
            }}>Restore</button>
          )}
          <button
            type="button"
            className="ghost small"
            onClick={async () => {
              try {
                const res = await api.post<{ url: string }>('/api/preview/token', {
                  entityType: 'page',
                  entityId: p.id,
                  locale: p.lang,
                  viewport: 'desktop',
                });
                window.open(res.url, '_blank', 'noopener,noreferrer');
              } catch (err) {
                setError(messageFor(err));
              }
            }}
          >
            Preview
          </button>
      </>
    );
  }

  const pageColumns = useMemo<ColumnDef<PageSummary, unknown>[]>(
    () => [
      { accessorKey: 'title', header: 'Title' },
      { accessorKey: 'slug', header: 'Slug', cell: (info) => <code>{String(info.getValue())}</code> },
      { id: 'lang', accessorFn: (p) => p.lang, header: 'Language', cell: (info) => (info.getValue() === 'hi' ? 'हिन्दी' : 'English') },
      {
        id: 'translation',
        header: 'Translation',
        accessorFn: (p) => (p.has_counterpart ? (p.has_verification_marker ? 'needs verification' : 'complete') : 'missing'),
        cell: (info) => {
          const row = info.row.original;
          const other = row.lang === 'hi' ? 'English' : 'Hindi';
          if (!row.has_counterpart) return <StatusBadge status="draft" label={`No ${other} version`} />;
          if (row.has_verification_marker) return <StatusBadge status="pending" label="Needs verification" />;
          return <StatusBadge status="approved" label="Translation in place" />;
        },
      },
      {
        id: 'status',
        accessorFn: (p) => statusText(p),
        header: 'Status',
        cell: (info) => {
          const row = info.row.original;
          const key = row.archived_at ? 'archived' : row.review_status === 'in_review' ? 'in_review' : row.review_status === 'scheduled' ? 'scheduled' : row.published_at === null ? 'draft' : 'published';
          return <StatusBadge status={key} label={String(info.getValue())} />;
        },
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        enableHiding: false,
        cell: (info) => <div className="actions-cell">{renderActions(info.row.original)}</div>,
      },
    ],
    // Actions depend on the current user's roles and list filter; the renderer reads them directly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canWrite, canApprove, listFilter, items],
  );

  return (
    <section>
      <h2>Website pages</h2>
      <p className="muted">Pages go through review: the person who writes a page cannot approve it. Archived pages are hidden from the public site and can be restored.</p>
      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status" className="muted">{notice}</p>}
      <div className="toolbar" style={{ marginBottom: '0.75rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <label className="muted">Show
          <select value={listFilter} onChange={(e) => setListFilter(e.target.value as 'active' | 'archived' | 'all')} style={{ marginLeft: '0.35rem' }}>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
            <option value="all">All</option>
          </select>
        </label>
      </div>
      <DataTable<PageSummary>
        data={items}
        columns={pageColumns}
        emptyMessage={listFilter === 'archived' ? 'No archived pages.' : 'No pages yet. Create a draft above.'}
        globalFilterPlaceholder="Filter pages by title or slug"
      />

      {canWrite && <PageEditor pages={items} />}
      {canWrite && <HeroPanel pages={items} />}
      {canWrite && (
        <form className="card form" onSubmit={create} noValidate>
          <h3>New page draft</h3>
          <div className="grid">
            <label>Title
              <input {...register('title', { required: 'Enter a title.', maxLength: { value: 200, message: 'Keep the title under 200 characters.' } })} aria-invalid={!!errors.title} />
              {errors.title && <span className="field-error" role="alert">{errors.title.message}</span>}
            </label>
            <label>Slug (lowercase, hyphens)
              <input {...register('slug', { required: 'Enter a slug.', pattern: { value: /^[a-z0-9]+(-[a-z0-9]+)*$/, message: 'Use lowercase letters, numbers and hyphens only.' } })} aria-invalid={!!errors.slug} />
              {errors.slug && <span className="field-error" role="alert">{errors.slug.message}</span>}
            </label>
            <label>Language
              <select {...register('lang')}>
                <option value="en">English</option>
                <option value="hi">हिन्दी</option>
              </select>
            </label>
          </div>
          <label>Body (a blank line starts a new paragraph)
            <textarea rows={8} {...register('body')} />
          </label>
          <div className="form-footer">
            <button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : 'Save draft'}</button>
            {isDirty && !isSubmitting && <span className="muted" role="status">Unsaved text in this form</span>}
          </div>
        </form>
      )}
    </section>
  );
}
