import { confirmDialog } from '../dialogs';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable } from '../components/DataTable';
import { api, messageFor, withStepUp } from '../api';

interface Attachment {
  id: string;
  filename: string;
  size_bytes: number;
  source: 'upload' | 'generated';
  is_public: number;
  scan_status: 'pending' | 'clean' | 'infected';
  created_at: number;
}

interface Props {
  /** The module's path, e.g. /api/centres/reports. */
  basePath: string;
  owner: Record<string, unknown>;
  canWrite: boolean;
  canApprove: boolean;
  canGenerate: boolean;
  onChanged: () => void;
}

/** Files attached to one record: upload, download, public switch (approvers), removal (drafts), and report PDFs. */
export function AttachmentsPanel({ basePath, owner, canWrite, canApprove, canGenerate, onChanged }: Props) {
  const ownerId = String(owner.id);
  const status = String(owner.review_status ?? '');
  const [items, setItems] = useState<Attachment[]>([]);
  const attachForm = useForm<{ file: FileList | null }>({ mode: 'onChange', defaultValues: { file: null } });
  const { register: registerAttach, handleSubmit: handleAttachSubmit, reset: resetAttach, formState: { errors: attachErrors, isValid: attachValid, isSubmitting: attaching } } = attachForm;
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api.get<{ items: Attachment[] }>(`${basePath}/${ownerId}/attachments`);
      setItems(data.items);
    } catch (err) {
      setError(messageFor(err));
    }
  }, [basePath, ownerId]);

  useEffect(() => {
    setError(null);
    setNotice(null);
    load();
  }, [load]);

  const upload = handleAttachSubmit(async (values) => {
    const picked = values.file?.[0];
    if (!picked) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', picked);
      await api.upload(`${basePath}/${ownerId}/attachments`, form);
      resetAttach({ file: null });
      setNotice('File uploaded. It stays private until an approver makes it public.');
      await load();
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  });

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ filename: string; activities: number; impacts: number }>(`${basePath}/${ownerId}/generate`);
      setNotice(`PDF created from approved records: ${result.activities} activities and ${result.impacts} impact figures.`);
      await load();
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  }

  async function setPublic(a: Attachment, value: boolean) {
    setError(null);
    try {
      await withStepUp(() => api.post(`/api/centres/attachments/${a.id}/visibility`, { public: value }));
      setNotice(value ? 'Now public on the website.' : 'Now private.');
      await load();
      onChanged();
    } catch (err) {
      setError(messageFor(err));
    }
  }

  async function remove(a: Attachment) {
    if (!await confirmDialog(`Remove ${a.filename}?`)) return;
    setError(null);
    try {
      await api.post(`/api/centres/attachments/${a.id}/remove`);
      await load();
    } catch (err) {
      setError(messageFor(err));
    }
  }


  const attachmentColumns = useMemo<ColumnDef<Attachment, unknown>[]>(() => [
    { accessorKey: 'filename', header: 'File' },
    { id: 'kind', accessorFn: (a) => a.source, header: 'Kind', cell: (info) => (info.getValue() === 'generated' ? 'Generated from approved records' : 'Uploaded') },
    { id: 'size', accessorFn: (a) => a.size_bytes, header: 'Size', cell: (info) => `${Math.max(1, Math.round(Number(info.getValue()) / 1024))} KB` },
    { id: 'website', accessorFn: (a) => a.is_public, header: 'Website', cell: (info) => (info.row.original.is_public ? 'Public' : 'Private') + (info.row.original.scan_status === 'clean' ? '' : ' · not cleared for sharing') },
    {
      id: 'actions',
      header: () => <span className="sr-only">Actions</span>,
      enableSorting: false,
      enableHiding: false,
      cell: (info) => {
        const a = info.row.original;
        return (
          <div className="actions-cell">
            {a.scan_status === 'clean' && (
              <a className="button ghost small" href={`/api/centres/attachments/${a.id}/download`}>Download</a>
            )}
            {canApprove && status === 'approved' && (
              <button type="button" className="ghost small" onClick={() => setPublic(a, !a.is_public)}>
                {a.is_public ? 'Make private' : 'Make public'}
              </button>
            )}
            {canWrite && status === 'draft' && (
              <button type="button" className="ghost small" onClick={() => remove(a)}>Remove</button>
            )}
          </div>
        );
      },
    },
  ], [canApprove, canWrite, status, items]);

  return (
    <section className="card files-panel" aria-label="Files">
      <h3>Files for {String(owner.title ?? 'this record')}</h3>
      {status !== 'approved' && <p className="muted">Files can be made public only after the record is approved.</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status" className="muted">{notice}</p>}

      {items.length === 0 ? (
        <p className="muted">No files yet.</p>
      ) : (
        <DataTable<Attachment>
          data={items}
          columns={attachmentColumns}
          emptyMessage="No files yet."
          globalFilterPlaceholder="Filter files"
        />
      )}

      {canWrite && (
        <form className="form" onSubmit={upload} noValidate>
          <label>
            PDF file (up to 10 MB)
            <input type="file" accept="application/pdf,.pdf" {...registerAttach('file', { validate: (v) => (v && v.length > 0) || 'Choose a PDF to upload.' })} />
          </label>
          {attachErrors.file && <span className="field-error" role="alert">{attachErrors.file.message}</span>}
          <button type="submit" disabled={busy || attaching || !attachValid}>{busy || attaching ? 'Uploading…' : 'Upload PDF'}</button>
        </form>
      )}
      {canGenerate && canWrite && status === 'approved' && (
        <p>
          <button type="button" className="ghost" onClick={generate} disabled={busy}>
            Create report PDF from approved records
          </button>
        </p>
      )}
    </section>
  );
}
