// Content builder: content types with their own fields, entries written against those fields,
// and form definitions with an editable field list. Both go through the same review as pages.
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Controller, useForm } from 'react-hook-form';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable } from '../components/DataTable';
import { useQuery } from '@tanstack/react-query';
import { api, downloadFile, messageFor, withStepUp } from '../api';
import { confirmDialog, promptDialog } from '../dialogs';
import { BilingualStatus } from '../components/BilingualStatus';

type Kind = 'text' | 'longtext' | 'number' | 'date' | 'url' | 'boolean' | 'select' | 'email';
interface FieldDef { id?: string; key: string; label: string; kind: Kind; required: boolean; options: string[] }
interface FieldDraft { key: string; label: string; kind: Kind; required: boolean; options: string }
interface ContentType { id: string; key: string; label: string; fields: FieldDef[] }
interface Entry { id: string; slug: string; title: string; data: Record<string, string | number | boolean>; category_id: string | null; tagIds: string[]; review_status: string; review_note: string | null }
interface EntryRevision { id: string; revision_number: number; change_note: string; created_at: number; author_name: string | null }
interface EntryTranslation { locale: 'en' | 'hi'; id: string; slug: string; title: string; review_status: string }
interface EntryPreview { id: string; slug: string; title: string; typeKey: string; typeLabel: string; reviewStatus: string; reviewNote: string | null; updatedAt: number; fields: { key: string; label: string; kind: string }[]; data: Record<string, string | number | boolean>; tags: { slug: string; name: string }[]; translations: { locale: string; slug: string; title: string; review_status: string }[] }
interface Option { id: string; name?: string; slug: string }
interface FormDef { id: string; key: string; title: string; intro: string; fields: FieldDef[]; accepting: boolean; reviewStatus: string; reviewNote: string | null }
interface SubmissionNote { id: string; note: string; authorName: string | null; createdAt: number }
interface Submission { id: string; data: Record<string, unknown>; status: string; submittedAt: number; assignedTo: string | null; internalNote: string | null; notes: SubmissionNote[]; handledBy: string | null; handledAt: number | null }

const CONTENT_KINDS: Kind[] = ['text', 'longtext', 'number', 'date', 'url', 'boolean', 'select'];
const FORM_KINDS: Kind[] = ['text', 'longtext', 'email', 'number', 'boolean', 'select'];
const KIND_LABEL: Record<Kind, string> = {
  text: 'Short text', longtext: 'Long text', number: 'Number', date: 'Date', url: 'Link (https or site path)',
  boolean: 'Yes / no', select: 'Choice from a list', email: 'Email address',
};

/** One field of a content type, with edit and remove. The key and kind are fixed once created. */
function FieldRow({ typeId, field, canWrite, onChanged, onMessage }: {
  typeId: string; field: FieldDef; canWrite: boolean; onChanged: () => void; onMessage: (m: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(field.label);
  const [required, setRequired] = useState(field.required);
  const [options, setOptions] = useState(field.options.join(', '));
  const fieldPath = `/api/content/types/${typeId}/fields/${field.id ?? ''}`;

  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      await api.put(fieldPath, {
        label: label.trim(),
        required,
        ...(field.kind === 'select' ? { options: options.split(',').map((o) => o.trim()).filter(Boolean) } : {}),
      });
      setEditing(false);
      onMessage('Field saved.');
      onChanged();
    } catch (err) { onMessage(messageFor(err)); }
  }

  async function remove() {
    const ok = await confirmDialog(
      `Remove the field "${field.label}"? Existing entries keep their values, but the field is no longer shown or checked.`,
      { confirmLabel: 'Remove field', destructive: true },
    );
    if (!ok) return;
    try {
      await api.delete(fieldPath);
      onMessage('Field removed.');
      onChanged();
    } catch (err) { onMessage(messageFor(err)); }
  }

  return (
    <li>
      {!editing && (
        <>
          {field.label} — {KIND_LABEL[field.kind]}{field.required ? ', required' : ''} <span className="muted">({field.key})</span>{' '}
          {canWrite && <button type="button" className="ghost" onClick={() => setEditing(true)} aria-label={`Edit field ${field.label}`}>Edit</button>}{' '}
          {canWrite && <button type="button" className="ghost" onClick={remove} aria-label={`Remove field ${field.label}`}>Remove</button>}
        </>
      )}
      {editing && (
        <form onSubmit={save} className="form-stack">
          <label>Label<input value={label} onChange={(e) => setLabel(e.target.value)} required /></label>
          {field.kind === 'select' && (
            <label>Choices (comma separated)<input value={options} onChange={(e) => setOptions(e.target.value)} required /></label>
          )}
          <label className="inline"><input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} /> Required</label>
          <p className="muted">The key ({field.key}) and the kind ({KIND_LABEL[field.kind]}) cannot be changed.</p>
          <div className="row-actions">
            <button type="submit">Save field</button>
            <button type="button" className="ghost" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      )}
    </li>
  );
}

const blankDraft = (kinds: Kind[]): FieldDraft => ({ key: '', label: '', kind: kinds[0] ?? 'text', required: false, options: '' });
const toApiField = (d: FieldDraft) => ({
  key: d.key.trim(),
  label: d.label.trim(),
  kind: d.kind,
  required: d.required,
  ...(d.kind === 'select' ? { options: d.options.split(',').map((o) => o.trim()).filter(Boolean) } : {}),
});

/**
 * Loads one list from the API through TanStack Query: cached, shared between screens, and refetched after a change.
 * `reload` refetches this list.
 */
function useLoad<T>(path: string | null, pick: (raw: unknown) => T, fallback: T) {
  const query = useQuery({
    queryKey: ['admin', path ?? 'none'],
    queryFn: async () => pick(await api.get<unknown>(path as string)),
    enabled: !!path,
  });
  return {
    data: query.data ?? fallback,
    error: query.error ? messageFor(query.error) : null,
    reload: () => {
      void query.refetch();
    },
  };
}

/** Editable list of fields: the same editor serves content types and forms. */
function FieldsEditor({ value, onChange, kinds }: { value: FieldDraft[]; onChange: (v: FieldDraft[]) => void; kinds: Kind[] }) {
  const update = (i: number, patch: Partial<FieldDraft>) => onChange(value.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  return (
    <div className="field-editor">
      {value.map((f, i) => (
        <fieldset key={i} className="field-row">
          <legend>Field {i + 1}</legend>
          <label>Label<input value={f.label} onChange={(e) => update(i, { label: e.target.value })} required /></label>
          <label>Key (lowercase, used in data)<input value={f.key} onChange={(e) => update(i, { key: e.target.value.toLowerCase() })} required /></label>
          <label>Kind
            <select value={f.kind} onChange={(e) => update(i, { kind: e.target.value as Kind })}>
              {kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </select>
          </label>
          {f.kind === 'select' && (
            <label>Choices (comma separated)<input value={f.options} onChange={(e) => update(i, { options: e.target.value })} /></label>
          )}
          <label className="inline"><input type="checkbox" checked={f.required} onChange={(e) => update(i, { required: e.target.checked })} /> Required</label>
          <button type="button" className="ghost" onClick={() => onChange(value.filter((_, j) => j !== i))}>Remove field</button>
        </fieldset>
      ))}
      <button type="button" className="ghost" onClick={() => onChange([...value, blankDraft(kinds)])}>Add field</button>
    </div>
  );
}

/** Renders inputs for one entry from its type's fields. */
function DynamicInputs({ fields, value, onChange }: { fields: FieldDef[]; value: Record<string, string | number | boolean>; onChange: (v: Record<string, string | number | boolean>) => void }) {
  const set = (key: string, v: string | number | boolean) => onChange({ ...value, [key]: v });
  return (
    <>
      {fields.map((f) => {
        const id = `dyn-${f.key}`;
        const current = value[f.key];
        const req = f.required;
        if (f.kind === 'boolean') {
          return <label key={f.key} className="inline"><input id={id} type="checkbox" checked={current === true} onChange={(e) => set(f.key, e.target.checked)} /> {f.label}</label>;
        }
        if (f.kind === 'select') {
          return (
            <label key={f.key}>{f.label}
              <select id={id} value={typeof current === 'string' ? current : ''} required={req} onChange={(e) => set(f.key, e.target.value)}>
                <option value="">—</option>
                {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </label>
          );
        }
        if (f.kind === 'longtext') {
          return <label key={f.key}>{f.label}<textarea id={id} rows={5} value={String(current ?? '')} required={req} onChange={(e) => set(f.key, e.target.value)} /></label>;
        }
        const type = f.kind === 'number' ? 'number' : f.kind === 'date' ? 'date' : f.kind === 'email' ? 'email' : 'text';
        return (
          <label key={f.key}>{f.label}
            <input id={id} type={type} value={String(current ?? '')} required={req}
              onChange={(e) => set(f.key, f.kind === 'number' ? Number(e.target.value) : e.target.value)} />
          </label>
        );
      })}
    </>
  );
}

function ContentTypes({ canWrite }: { canWrite: boolean }) {
  const types = useLoad<ContentType[]>('/api/content/types', (r) => (r as { types: ContentType[] }).types, []);
  const [selected, setSelected] = useState<string>('');
  const typeForm = useForm<{ key: string; label: string }>({ defaultValues: { key: '', label: '' } });
  const { register: registerType, handleSubmit: handleTypeSubmit, reset: resetType, formState: { isSubmitting: savingType } } = typeForm;
  const fieldForm = useForm<{ draft: FieldDraft }>({ defaultValues: { draft: blankDraft(CONTENT_KINDS) } });
  const { control: fieldControl, handleSubmit: handleFieldSubmit, reset: resetFieldDraft, formState: { isSubmitting: savingField } } = fieldForm;
  const [message, setMessage] = useState<string | null>(null);
  const current = types.data.find((t) => t.id === selected) ?? types.data[0];

  const createType = handleTypeSubmit(async (values) => {
    try {
      await api.post('/api/content/types', { key: values.key, label: values.label });
      resetType({ key: '', label: '' }); setMessage('Content type created.'); types.reload();
    } catch (err) { setMessage(messageFor(err)); }
  });
  const addField = handleFieldSubmit(async (values) => {
    if (!current) return;
    try {
      await api.post(`/api/content/types/${current.id}/fields`, toApiField(values.draft));
      resetFieldDraft({ draft: blankDraft(CONTENT_KINDS) }); setMessage('Field added.'); types.reload();
    } catch (err) { setMessage(messageFor(err)); }
  });

  return (
    <section aria-labelledby="types-h">
      <h2 id="types-h">Content types</h2>
      <p className="muted">A content type is a kind of entry, such as news or a programme update. Fields are added here; once entries exist, adding fields does not change them.</p>
      {types.error && <p role="alert" className="error">{types.error}</p>}
      <ul className="type-list">
        {types.data.map((t) => (
          <li key={t.id}><button type="button" className="ghost" aria-current={current?.id === t.id} onClick={() => setSelected(t.id)}>{t.label} ({t.fields.length} fields)</button></li>
        ))}
      </ul>
      {current && (
        <div className="card">
          <h3>{current.label} <span className="muted">({current.key})</span></h3>
          <ul className="field-list">
            {current.fields.map((f) => (
              <FieldRow key={f.id ?? f.key} typeId={current.id} field={f} canWrite={canWrite} onChanged={types.reload} onMessage={setMessage} />
            ))}
          </ul>
          {canWrite && (
            <form onSubmit={addField} className="form-stack" noValidate>
              <h4>Add a field</h4>
              <Controller
                name="draft"
                control={fieldControl}
                render={({ field }) => (
                  <FieldsEditor value={[field.value]} onChange={(v) => field.onChange(v[0] ?? blankDraft(CONTENT_KINDS))} kinds={CONTENT_KINDS} />
                )}
              />
              <button type="submit" disabled={savingField}>{savingField ? 'Adding…' : `Add field to ${current.label}`}</button>
            </form>
          )}
        </div>
      )}
      {canWrite && (
        <form onSubmit={createType} className="form-stack card" noValidate>
          <h3>New content type</h3>
          <label>Key (lowercase, e.g. news)
            <input {...registerType('key', { required: 'Enter a key.', setValueAs: (v: string) => v.toLowerCase(), pattern: { value: /^[a-z0-9]+(-[a-z0-9]+)*$/, message: 'Use lowercase letters, numbers and hyphens only.' } })} />
          </label>
          <label>Name<input {...registerType('label', { required: 'Enter a name.' })} /></label>
          <button type="submit" disabled={savingType}>{savingType ? 'Creating…' : 'Create content type'}</button>
        </form>
      )}
      {message && <p role="status" className="muted">{message}</p>}
    </section>
  );
}

/** Opens the entry as it will look on the public site, in a new tab, at the chosen language and width. */
function EntryPreviewControls({ id }: { id: string }) {
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  return (
    <span style={{ display: 'inline-flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
      <select aria-label="Preview language" value={lang} onChange={(e) => setLang(e.target.value as 'en' | 'hi')}>
        <option value="en">English</option>
        <option value="hi">Hindi</option>
      </select>
      <select aria-label="Preview width" value={viewport} onChange={(e) => setViewport(e.target.value as 'desktop' | 'tablet' | 'mobile')}>
        <option value="desktop">Desktop</option>
        <option value="tablet">Tablet</option>
        <option value="mobile">Mobile</option>
      </select>
      <button
        type="button"
        className="ghost"
        onClick={() => window.open(`/api/content/entries/${id}/preview.html?lang=${lang}&viewport=${viewport}`, '_blank', 'noopener')}
      >
        Open live preview
      </button>
    </span>
  );
}

function ContentEntries({ canWrite, canApprove }: { canWrite: boolean; canApprove: boolean }) {
  const types = useLoad<ContentType[]>('/api/content/types', (r) => (r as { types: ContentType[] }).types, []);
  const [typeKey, setTypeKey] = useState('');
  const type = types.data.find((t) => t.key === typeKey) ?? types.data[0];
  const entries = useLoad<Entry[]>(type ? `/api/content/entries?type=${encodeURIComponent(type.key)}` : null, (r) => (r as { entries: Entry[] }).entries, []);
  const categories = useLoad<Option[]>('/api/content/categories', (r) => (r as { categories: Option[] }).categories, []);
  const tags = useLoad<Option[]>('/api/content/tags', (r) => (r as { tags: Option[] }).tags, []);

  const [editing, setEditing] = useState<string | null>(null);
  type EntryForm = { title: string; slug: string; categoryId: string; tagIds: string[]; data: Record<string, string | number | boolean> };
  const entryForm = useForm<EntryForm>({ defaultValues: { title: '', slug: '', categoryId: '', tagIds: [], data: {} } });
  const { register, control, handleSubmit, reset: resetEntry, formState: { isSubmitting: savingEntry } } = entryForm;
  const [message, setMessage] = useState<string | null>(null);
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [revisions, setRevisions] = useState<EntryRevision[]>([]);
  const [historyError, setHistoryError] = useState('');
  const [translationFor, setTranslationFor] = useState<string | null>(null);
  const [translationLocale, setTranslationLocale] = useState<'en' | 'hi'>('hi');
  const [translationTargetId, setTranslationTargetId] = useState('');
  const [translations, setTranslations] = useState<EntryTranslation[]>([]);
  const [previewFor, setPreviewFor] = useState<string | null>(null);
  const [preview, setPreview] = useState<EntryPreview | null>(null);
  const [previewError, setPreviewError] = useState('');

  async function openHistory(id: string) {
    setHistoryFor(id); setHistoryError(''); setRevisions([]);
    try { setRevisions((await api.get<{ revisions: EntryRevision[] }>(`/api/content/entries/${id}/revisions`)).revisions); }
    catch { setHistoryError('Revision history could not be loaded.'); }
  }
  async function restoreRevision(id: string, revisionId: string, number: number) {
    const ok = await confirmDialog(`Restore revision ${number}? The current entry will be preserved in history and the restored version will become a new draft.`);
    if (!ok) return;
    try { await api.post(`/api/content/entries/${id}/revisions/${revisionId}/restore`); setMessage(`Revision ${number} restored as a draft.`); setHistoryFor(null); entries.reload(); }
    catch (err) { setMessage(messageFor(err)); }
  }

  async function openPreview(id: string) {
    setPreviewFor(id); setPreview(null); setPreviewError('');
    try {
      const result = await api.get<{ preview: EntryPreview }>(`/api/content/entries/${encodeURIComponent(id)}/preview`);
      setPreview(result.preview);
    } catch (err) { setPreviewError(messageFor(err)); }
  }

  async function openTranslations(id: string) {
    setTranslationFor(id); setTranslationTargetId('');
    try { setTranslations((await api.get<{ translations: EntryTranslation[] }>(`/api/content/entries/${id}/translations`)).translations); }
    catch { setMessage('Translation links could not be loaded.'); }
  }
  async function saveTranslation() {
    if (!translationFor || !translationTargetId) return;
    try {
      await api.put(`/api/content/entries/${translationFor}/translations/${translationLocale}`, { translatedEntryId: translationTargetId });
      setMessage('Translation linked. Its approval and publication remain independent.');
      await openTranslations(translationFor);
    } catch (err) { setMessage(messageFor(err)); }
  }

  function startNew() { setEditing(''); resetEntry({ title: '', slug: '', categoryId: '', tagIds: [], data: {} }); }
  function startEdit(e: Entry) { setEditing(e.id); resetEntry({ title: e.title, slug: e.slug, categoryId: e.category_id ?? '', tagIds: e.tagIds, data: e.data }); }

  const save = handleSubmit(async (values) => {
    if (!type) return;
    const body = { type: type.key, slug: values.slug, title: values.title, data: values.data, categoryId: values.categoryId || null, tagIds: values.tagIds };
    try {
      if (editing) await api.put(`/api/content/entries/${editing}`, body);
      else await api.post('/api/content/entries', body);
      setEditing(null); setMessage('Saved as a draft. Send it for approval when it is ready.'); entries.reload();
    } catch (err) { setMessage(messageFor(err)); }
  });
  async function act(id: string, action: 'submit' | 'approve' | 'return') {
    try {
      const path = `/api/content/entries/${id}/${action}`;
      if (action === 'approve') await withStepUp(() => api.post(path));
      else if (action === 'return') {
        const reason = await promptDialog('What should the author change?');
        if (!reason) return;
        await api.post(path, { reason });
      } else await api.post(path);
      setMessage(action === 'submit' ? 'Sent for approval.' : action === 'approve' ? 'Approved and published.' : 'Returned to the author.');
      entries.reload();
    } catch (err) { setMessage(messageFor(err)); }
  }

  function renderEntryActions(e: Entry) {
    return (<>
                {canWrite && e.review_status !== 'submitted' && <button type="button" className="ghost" onClick={() => startEdit(e)}>Edit</button>}
                {canWrite && e.review_status === 'draft' && <button type="button" className="ghost" onClick={() => act(e.id, 'submit')}>Send for approval</button>}
                {canApprove && e.review_status === 'submitted' && <button type="button" onClick={() => act(e.id, 'approve')}>Approve</button>}
                {canApprove && e.review_status === 'submitted' && <button type="button" className="ghost" onClick={() => act(e.id, 'return')}>Send back</button>}
                {canApprove && e.review_status === 'approved' && <button type="button" className="ghost" onClick={async () => { const ok = await confirmDialog('Unpublish this entry? Its content and history will remain saved as a draft.'); if (!ok) return; try { await withStepUp(() => api.post(`/api/content/entries/${e.id}/unpublish`)); setMessage('Entry unpublished.'); entries.reload(); } catch (err) { setMessage(messageFor(err)); } }}>Unpublish</button>}
                <button type="button" className="ghost" onClick={() => openPreview(e.id)}>Preview</button>
                <EntryPreviewControls id={e.id} />
                <button type="button" className="ghost" onClick={async () => {
                  try {
                    const res = await api.post<{ url: string }>('/api/preview/token', {
                      entityType: 'content_entry',
                      entityId: e.id,
                      locale: 'en',
                      viewport: 'desktop',
                    });
                    window.open(res.url, '_blank', 'noopener,noreferrer');
                  } catch (err) {
                    setMessage(messageFor(err));
                  }
                }}>Public layout</button>
                <button type="button" className="ghost" onClick={() => openHistory(e.id)}>History</button>
                <button type="button" className="ghost" onClick={() => openTranslations(e.id)}>Translations</button>
              </>);
  }

  const entryColumns = useMemo<ColumnDef<Entry, unknown>[]>(() => [
    {
      id: 'title',
      accessorFn: (e) => e.title,
      header: 'Title',
      cell: (info) => {
        const e = info.row.original;
        return <>{e.title}{e.review_note && <span className="muted"> — note: {e.review_note}</span>}</>;
      },
    },
    {
      id: 'status',
      accessorFn: (e) => e.review_status,
      header: 'Status',
      cell: (info) => {
        const v = String(info.getValue());
        return v === 'approved' ? 'Published' : v === 'submitted' ? 'Waiting for approval' : 'Draft';
      },
    },
    {
      id: 'actions',
      header: () => <span className="sr-only">Actions</span>,
      enableSorting: false,
      enableHiding: false,
      cell: (info) => <div className="row-actions">{renderEntryActions(info.row.original)}</div>,
    },
  ], [entries.data, canWrite, canApprove]);

  if (types.data.length === 0) return <p className="muted">Create a content type first.</p>;
  return (
    <section aria-labelledby="entries-h">
      <h2 id="entries-h">Entries</h2>
      <label>Content type
        <select value={type?.key ?? ''} onChange={(e) => { setTypeKey(e.target.value); setEditing(null); }}>
          {types.data.map((t) => <option key={t.id} value={t.key}>{t.label}</option>)}
        </select>
      </label>
      {entries.error && <p role="alert" className="error">{entries.error}</p>}
      {canWrite && <button type="button" onClick={startNew}>New entry</button>}
      {message && <p role="status" className="muted">{message}</p>}

      {editing !== null && type && (
        <form onSubmit={save} className="form-stack card" noValidate>
          <h3>{editing ? 'Edit entry' : 'New entry'}</h3>
          <label>Title
            <input {...register('title', { required: 'Enter a title.', maxLength: { value: 200, message: 'Keep the title under 200 characters.' } })} />
          </label>
          <label>Address (lowercase, hyphens)
            <input {...register('slug', { required: 'Enter an address.', setValueAs: (v: string) => v.toLowerCase(), pattern: { value: /^[a-z0-9]+(-[a-z0-9]+)*$/, message: 'Use lowercase letters, numbers and hyphens only.' } })} />
          </label>
          <label>Category
            <select {...register('categoryId')}>
              <option value="">None</option>
              {categories.data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <Controller
            name="tagIds"
            control={control}
            render={({ field }) => (
              <fieldset>
                <legend>Tags</legend>
                {tags.data.map((t) => (
                  <label key={t.id} className="inline">
                    <input
                      type="checkbox"
                      checked={field.value.includes(t.id)}
                      onChange={(e) => field.onChange(e.target.checked ? [...field.value, t.id] : field.value.filter((x) => x !== t.id))}
                    /> {t.name}
                  </label>
                ))}
              </fieldset>
            )}
          />
          <Controller
            name="data"
            control={control}
            render={({ field }) => <DynamicInputs fields={type.fields} value={field.value} onChange={(v) => field.onChange(v)} />}
          />
          <button type="submit" disabled={savingEntry}>{savingEntry ? 'Saving…' : 'Save draft'}</button>{' '}
          <button type="button" className="ghost" onClick={() => setEditing(null)}>Cancel</button>
        </form>
      )}

      <DataTable<Entry>
        data={entries.data}
        columns={entryColumns}
        emptyMessage="No content entries yet."
        globalFilterPlaceholder="Filter entries by title"
      />
      {previewFor && (
        <section className="card content-entry-preview" aria-labelledby="entry-preview-title">
          <div className="row-actions"><h3 id="entry-preview-title">Content preview</h3><button type="button" className="ghost" onClick={() => { setPreviewFor(null); setPreview(null); }}>Close</button></div>
          {previewError && <p role="alert" className="error">{previewError}</p>}
          {!preview && !previewError && <p className="muted" role="status">Loading preview…</p>}
          {preview && <>
            <p className="eyebrow">{preview.typeLabel} · {preview.reviewStatus.replace(/_/g, ' ')}</p>
            <h2>{preview.title}</h2>
            <p className="muted">/{preview.typeKey}/{preview.slug} · Updated {new Date(preview.updatedAt * 1000).toLocaleString('en-IN')}</p>
            {preview.reviewNote && <p className="preview-banner">Reviewer note: {preview.reviewNote}</p>}
            <dl className="preview-fields">
              {preview.fields.map((field) => {
                const value = preview.data[field.key];
                if (value === undefined || value === '') return null;
                return <div key={field.key}><dt>{field.label}</dt><dd>{typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value)}</dd></div>;
              })}
            </dl>
            {preview.tags.length > 0 && <p><strong>Tags:</strong> {preview.tags.map((tag) => tag.name).join(' · ')}</p>}
            {preview.translations.length > 0 && <p><strong>Linked translations:</strong> {preview.translations.map((t) => `${t.locale.toUpperCase()}: ${t.title} (${t.review_status})`).join(' · ')}</p>}
            <p className="muted">Private CMS preview. This does not publish the entry or make draft data publicly accessible.</p>
          </>}
        </section>
      )}
      {translationFor && (
        <section className="card" aria-labelledby="entry-translations-title">
          <div className="row-actions">
            <h3 id="entry-translations-title">
              Translations · {entries.data.find((e) => e.id === translationFor)?.title ?? 'Entry'}{' '}
              <BilingualStatus
                en={translations.some((t) => t.locale === 'en') || true}
                hi={translations.some((t) => t.locale === 'hi')}
              />
            </h3>
            <button type="button" className="ghost" onClick={() => setTranslationFor(null)}>Close</button>
          </div>
          <p className="muted">Link a separate entry as the Hindi or English counterpart. Each language keeps its own review and publication status.</p>
          {translations.length ? <ul>{translations.map((t) => <li key={t.locale}>{t.locale.toUpperCase()} · {t.title} · {t.review_status}{canWrite && <> <button type="button" className="ghost" onClick={async () => { try { await api.delete(`/api/content/entries/${translationFor}/translations/${t.locale}`); await openTranslations(translationFor); } catch (err) { setMessage(messageFor(err)); } }}>Unlink</button></>}</li>)}</ul> : <p className="muted">No translations linked yet — mark completeness incomplete until both languages exist.</p>}
          {canWrite && <div className="form-stack">
            <label>Translation language<select value={translationLocale} onChange={(e) => setTranslationLocale(e.target.value as 'en' | 'hi')}><option value="hi">Hindi</option><option value="en">English</option></select></label>
            <label>Existing translated entry<select value={translationTargetId} onChange={(e) => setTranslationTargetId(e.target.value)}><option value="">Choose an entry</option>{entries.data.filter((e) => e.id !== translationFor).map((e) => <option key={e.id} value={e.id}>{e.title} · {e.slug}</option>)}</select></label>
            <button type="button" disabled={!translationTargetId} onClick={saveTranslation}>Link translation</button>
          </div>}
          <p className="muted">A translation is visible to visitors only after that entry is independently approved.</p>
        </section>
      )}
      {historyFor && (
        <section className="card" aria-labelledby="entry-history-title">
          <div className="row-actions"><h3 id="entry-history-title">Revision history · {entries.data.find((e) => e.id === historyFor)?.title ?? 'Entry'}</h3><button type="button" className="ghost" onClick={() => setHistoryFor(null)}>Close</button></div>
          {historyError && <p role="alert" className="error">{historyError}</p>}
          {revisions.length === 0 && !historyError && <p className="muted">No revisions are recorded yet.</p>}
          <ol className="revision-list">
            {revisions.map((r) => <li key={r.id}><div><strong>Revision {r.revision_number}</strong><span className="muted"> · {new Date(r.created_at * 1000).toLocaleString('en-IN')} · {r.author_name ?? 'System'}</span><p className="muted">{r.change_note || 'Saved revision'}</p></div>{canWrite && <button type="button" className="ghost" onClick={() => restoreRevision(historyFor, r.id, r.revision_number)}>Restore as draft</button>}</li>)}
          </ol>
        </section>
      )}
    </section>
  );
}

function Forms({ canWrite, canApprove }: { canWrite: boolean; canApprove: boolean }) {
  const forms = useLoad<FormDef[]>('/api/forms/definitions', (r) => (r as { forms: FormDef[] }).forms, []);
  const [editing, setEditing] = useState<string | null>(null);
  type FormDefValues = { key: string; title: string; intro: string };
  const formDefForm = useForm<FormDefValues>({ defaultValues: { key: '', title: '', intro: '' } });
  const { register: registerDef, handleSubmit: handleDefSubmit, reset: resetDef, formState: { isSubmitting: savingDef } } = formDefForm;
  const [fields, setFields] = useState<FieldDraft[]>([blankDraft(FORM_KINDS)]);
  const [viewing, setViewing] = useState<string | null>(null);
  // The server returns responses a page at a time, newest first. The first page loads here; older pages load on request.
  const submissionsPage = useLoad<{ rows: Submission[]; nextCursor: string | null }>(
    viewing ? `/api/forms/definitions/${viewing}/submissions?limit=100` : null,
    (r) => {
      const x = r as { submissions: Submission[]; nextCursor: string | null };
      return { rows: x.submissions, nextCursor: x.nextCursor };
    },
    { rows: [], nextCursor: null },
  );
  const [olderRows, setOlderRows] = useState<Submission[]>([]);
  const [olderCursor, setOlderCursor] = useState<string | null | undefined>(undefined);
  const [loadingOlder, setLoadingOlder] = useState(false);
  useEffect(() => { setOlderRows([]); setOlderCursor(undefined); }, [viewing]);
  const submissions = { ...submissionsPage, data: [...submissionsPage.data.rows, ...olderRows] };
  const nextCursor = olderCursor !== undefined ? olderCursor : submissionsPage.data.nextCursor;
  async function loadOlder() {
    if (!viewing || !nextCursor) return;
    setLoadingOlder(true);
    try {
      const res = await api.get<{ submissions: Submission[]; nextCursor: string | null }>(
        `/api/forms/definitions/${viewing}/submissions?limit=100&before=${encodeURIComponent(nextCursor)}`,
      );
      setOlderRows((rows) => [...rows, ...res.submissions]);
      setOlderCursor(res.nextCursor);
    } catch (err) {
      setMessage(messageFor(err));
    } finally {
      setLoadingOlder(false);
    }
  }
  const [responseQuery, setResponseQuery] = useState('');
  const [responseStatus, setResponseStatus] = useState<'all' | 'new' | 'handled'>('all');
  const [responseFrom, setResponseFrom] = useState('');
  const [responseTo, setResponseTo] = useState('');
  const [responsePage, setResponsePage] = useState(0);
  const todayIso = new Date().toISOString().slice(0, 10);
  const [exportFrom, setExportFrom] = useState('');
  const [exportTo, setExportTo] = useState(todayIso);
  const exportRangeValid = exportFrom === '' || exportTo === '' || exportFrom <= exportTo;
  const RESPONSES_PER_PAGE = 20;
  const filteredResponses = submissions.data.filter((r) => {
    if (responseStatus !== 'all' && r.status !== responseStatus) return false;
    const submittedDay = new Date(r.submittedAt * 1000).toISOString().slice(0, 10);
    if (responseFrom && submittedDay < responseFrom) return false;
    if (responseTo && submittedDay > responseTo) return false;
    const q = responseQuery.trim().toLowerCase();
    if (!q) return true;
    return Object.values(r.data).some((v) => String(v).toLowerCase().includes(q));
  });
  const pageCount = Math.max(1, Math.ceil(filteredResponses.length / RESPONSES_PER_PAGE));
  const safePage = Math.min(responsePage, pageCount - 1);
  const visibleResponses = filteredResponses.slice(safePage * RESPONSES_PER_PAGE, (safePage + 1) * RESPONSES_PER_PAGE);
  const [message, setMessage] = useState<string | null>(null);
  function startNew() { setEditing(''); resetDef({ key: '', title: '', intro: '' }); setFields([blankDraft(FORM_KINDS)]); }
  function startEdit(f: FormDef) {
    setEditing(f.id); resetDef({ key: f.key, title: f.title, intro: f.intro });
    setFields(f.fields.map((x) => ({ key: x.key, label: x.label, kind: x.kind, required: x.required, options: x.options.join(', ') })));
  }

  const save = handleDefSubmit(async (values) => {
    const body = { key: values.key, title: values.title, intro: values.intro, fields: fields.map(toApiField) };
    try {
      if (editing) await api.put(`/api/forms/definitions/${editing}`, body);
      else await api.post('/api/forms/definitions', body);
      setEditing(null); setMessage('Saved as a draft. It is not public until it is approved.'); forms.reload();
    } catch (err) { setMessage(messageFor(err)); }
  });
  async function act(id: string, action: 'submit' | 'approve' | 'return' | 'close') {
    try {
      const path = `/api/forms/definitions/${id}/${action}`;
      if (action === 'approve' || action === 'close') await withStepUp(() => api.post(path));
      else if (action === 'return') {
        const reason = await promptDialog('What should the author change?');
        if (!reason) return;
        await api.post(path, { reason });
      } else await api.post(path);
      setMessage({ submit: 'Sent for approval.', approve: 'Approved. The form is now open.', return: 'Returned to the author.', close: 'Form closed.' }[action]);
      forms.reload();
    } catch (err) { setMessage(messageFor(err)); }
  }

  function renderFormActions(f: FormDef) {
    return (<>
                <button type="button" className="ghost" onClick={() => setViewing(viewing === f.id ? null : f.id)}>Responses</button>
                {canWrite && f.reviewStatus !== 'submitted' && <button type="button" className="ghost" onClick={() => startEdit(f)}>Edit</button>}
                {canWrite && f.reviewStatus === 'draft' && <button type="button" className="ghost" onClick={() => act(f.id, 'submit')}>Send for approval</button>}
                {canApprove && f.reviewStatus === 'submitted' && <button type="button" onClick={() => act(f.id, 'approve')}>Approve and open</button>}
                {canApprove && f.reviewStatus === 'submitted' && <button type="button" className="ghost" onClick={() => act(f.id, 'return')}>Send back</button>}
                {canApprove && f.reviewStatus === 'approved' && f.accepting && <button type="button" className="ghost" onClick={() => act(f.id, 'close')}>Close</button>}
              </>);
  }

  const formColumns = useMemo<ColumnDef<FormDef, unknown>[]>(() => [
    {
      id: 'form',
      accessorFn: (f) => f.title,
      header: 'Form',
      cell: (info) => {
        const f = info.row.original;
        return <>{f.title} <span className="muted">/s/en/forms/{f.key}</span>{f.reviewNote && <span className="muted"> — note: {f.reviewNote}</span>}</>;
      },
    },
    {
      id: 'status',
      accessorFn: (f) => f.reviewStatus,
      header: 'Status',
      cell: (info) => {
        const f = info.row.original;
        return f.reviewStatus === 'approved' ? (f.accepting ? 'Open' : 'Closed') : f.reviewStatus === 'submitted' ? 'Waiting for approval' : 'Draft';
      },
    },
    {
      id: 'actions',
      header: () => <span className="sr-only">Actions</span>,
      enableSorting: false,
      enableHiding: false,
      cell: (info) => <div className="row-actions">{renderFormActions(info.row.original)}</div>,
    },
  ], [forms.data, canWrite, canApprove, viewing]);

  return (
    <section aria-labelledby="forms-h">
      <h2 id="forms-h">Forms</h2>
      <p className="muted">A form is public only after an approver who did not write it approves it. Editing an approved form closes it until it is approved again.</p>
      {forms.error && <p role="alert" className="error">{forms.error}</p>}
      {canWrite && <button type="button" onClick={startNew}>New form</button>}
      {message && <p role="status" className="muted">{message}</p>}

      {editing !== null && (
        <form onSubmit={save} className="form-stack card">
          <h3>{editing ? 'Edit form' : 'New form'}</h3>
          <label>Address (lowercase, e.g. volunteer-interest)
            <input {...registerDef('key', { required: 'Enter an address.', setValueAs: (v: string) => v.toLowerCase(), pattern: { value: /^[a-z0-9]+(-[a-z0-9]+)*$/, message: 'Use lowercase letters, numbers and hyphens only.' } })} />
          </label>
          <label>Title<input {...registerDef('title', { required: 'Enter a title.' })} /></label>
          <label>Introduction<textarea rows={3} {...registerDef('intro')} /></label>
          <FieldsEditor value={fields} onChange={setFields} kinds={FORM_KINDS} />
          <button type="submit">Save draft</button>{' '}
          <button type="button" className="ghost" onClick={() => setEditing(null)}>Cancel</button>
        </form>
      )}

      <DataTable<FormDef>
        data={forms.data}
        columns={formColumns}
        emptyMessage="No forms yet."
        globalFilterPlaceholder="Filter forms by title"
      />

      {viewing && (
        <div className="card">
          <div className="section-heading">
            <h3>Responses</h3>
            {canApprove && viewing && (
              <div className="row">
                <label className="inline-field">From{' '}<input type="date" value={exportFrom} max={exportTo || todayIso} onChange={(e) => setExportFrom(e.target.value)} /></label>
                <label className="inline-field">To{' '}<input type="date" value={exportTo} min={exportFrom || undefined} max={todayIso} onChange={(e) => setExportTo(e.target.value)} /></label>
                {!exportRangeValid && <span className="error" role="alert">Start must be on or before the end date.</span>}
              <button
                type="button"
                className="ghost"
                disabled={!exportRangeValid}
                onClick={async () => {
                  setMessage(null);
                  const params = new URLSearchParams();
                  if (exportFrom && exportTo) { params.set('from', exportFrom); params.set('to', exportTo); }
                  const query = params.toString() ? `?${params.toString()}` : '';
                  try {
                    await withStepUp(() => downloadFile(`/api/forms/definitions/${viewing}/submissions/export.csv${query}`));
                    setMessage('Export downloaded. It is logged in the audit trail.');
                  } catch (err) {
                    setMessage(messageFor(err));
                  }
                }}
              >
                Export CSV
              </button>
              </div>
            )}
          </div>
          {submissions.data.length === 0 && <p className="muted">No responses yet.</p>}
          {submissions.data.length > 0 && (
            <div className="row" role="search" aria-label="Filter responses">
              <label>Search responses
                <input type="search" value={responseQuery} onChange={(e) => { setResponseQuery(e.target.value); setResponsePage(0); }} placeholder="Search answers" />
              </label>
              <label>Status
                <select value={responseStatus} onChange={(e) => { setResponseStatus(e.target.value as 'all' | 'new' | 'handled'); setResponsePage(0); }}>
                  <option value="all">All</option>
                  <option value="new">New</option>
                  <option value="handled">Handled</option>
                </select>
              </label>
              <label>Submitted from
                <input type="date" value={responseFrom} max={responseTo || todayIso} onChange={(e) => { setResponseFrom(e.target.value); setResponsePage(0); }} />
              </label>
              <label>Submitted to
                <input type="date" value={responseTo} min={responseFrom || undefined} max={todayIso} onChange={(e) => { setResponseTo(e.target.value); setResponsePage(0); }} />
              </label>
              <span className="muted" role="status">{filteredResponses.length} matching</span>
            </div>
          )}
          {submissions.data.length > 0 && filteredResponses.length === 0 && <p className="muted">No responses match these filters.</p>}
          <ul className="submission-list">
            {visibleResponses.map((s) => (
              <li key={s.id}>
                <div><strong>{new Date(s.submittedAt * 1000).toLocaleString('en-IN')}</strong> · {s.status === 'handled' ? 'Handled' : 'New'}
                  <p>{Object.entries(s.data).map(([k, v]) => `${k}: ${String(v)}`).join('; ')}</p>
                  {s.notes?.length ? <ol className="submission-notes" aria-label="Internal staff notes">{s.notes.map((n) => <li key={n.id}><span>{n.note}</span><small className="muted">{n.authorName ?? 'Staff'} · {new Date(n.createdAt * 1000).toLocaleString('en-IN')}</small></li>)}</ol> : s.internalNote && <p className="muted">Latest internal note: {s.internalNote}</p>}
                </div>
                <div className="row-actions">
                  <span className="muted">{s.assignedTo ? 'Assigned to a staff member' : 'Unassigned'}</span>
                  {!s.assignedTo && <button type="button" className="ghost" onClick={async () => { try { await api.post(`/api/forms/definitions/${viewing}/submissions/${s.id}/claim`); submissions.reload(); } catch (err) { setMessage(messageFor(err)); } }}>Take ownership</button>}
                  <button type="button" className="ghost" onClick={async () => { const note = await promptDialog('Add an internal staff note. Previous notes are preserved.'); if (!note) return; try { await api.post(`/api/forms/definitions/${viewing}/submissions/${s.id}/note`, { note }); submissions.reload(); } catch (err) { setMessage(messageFor(err)); } }}>Internal note</button>
                  {s.status === 'new' && <button type="button" onClick={async () => { try { await api.post(`/api/forms/definitions/${viewing}/submissions/${s.id}/handled`); submissions.reload(); } catch (err) { setMessage(messageFor(err)); } }}>Mark handled</button>}
                </div>
              </li>
            ))}
          </ul>
          {pageCount > 1 && (
            <nav className="row" aria-label="Response pages">
              <button type="button" className="ghost" onClick={() => setResponsePage(Math.max(0, safePage - 1))} disabled={safePage === 0}>Previous</button>
              <span className="muted">Page {safePage + 1} of {pageCount}</span>
              <button type="button" className="ghost" onClick={() => setResponsePage(Math.min(pageCount - 1, safePage + 1))} disabled={safePage >= pageCount - 1}>Next</button>
              {nextCursor && (
                <button type="button" className="ghost" onClick={loadOlder} disabled={loadingOlder}>
                  {loadingOlder ? 'Loading older responses…' : 'Load older responses'}
                </button>
              )}
            </nav>
          )}
        </div>
      )}
    </section>
  );
}

export function ContentBuilder({ canWrite, canApprove }: { canWrite: boolean; canApprove: boolean }) {
  const [tab, setTab] = useState<'types' | 'entries' | 'forms'>('types');
  return (
    <div className="builder">
      <h1>Content builder</h1>
      <div className="tabs" role="tablist" aria-label="Builder sections">
        {([['types', 'Content types'], ['entries', 'Entries'], ['forms', 'Forms']] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === 'types' && <ContentTypes canWrite={canWrite} />}
      {tab === 'entries' && <ContentEntries canWrite={canWrite} canApprove={canApprove} />}
      {tab === 'forms' && <Forms canWrite={canWrite} canApprove={canApprove} />}
    </div>
  );
}
