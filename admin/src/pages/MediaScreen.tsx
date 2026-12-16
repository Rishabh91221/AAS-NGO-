import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable } from '../components/DataTable';
import { createSizes, describeSizes } from '../mediaVariants';
import { api, ApiError, withStepUp } from '../api';
import { confirmDialog } from '../dialogs';

interface MediaUsage { id: string; entity_type: string; entity_id: string; field_key: string; created_at: number }

interface MediaRow {
  id: string;
  mime: string;
  size_bytes: number;
  alt_text_en: string;
  alt_text_hi: string | null;
  usage_count: number;
  consent_revoked_at: number | null;
  created_at: number;
}

interface VariantInfo {
  variantKey: string;
  width: number | null;
  status: string;
  url: string | null;
}

interface VariantsResponse {
  mediaId: string;
  originalUrl: string;
  srcSet: string;
  variants: VariantInfo[];
}

const variantColumns: ColumnDef<VariantInfo, unknown>[] = [
  { accessorKey: 'variantKey', header: 'Variant' },
  { accessorKey: 'width', header: 'Width', cell: (i) => (i.getValue() ?? '—') as string },
  { accessorKey: 'status', header: 'Status' },
  { accessorKey: 'url', header: 'URL', cell: (i) => (i.getValue() ? <code style={{ fontSize: '0.75rem' }}>{String(i.getValue())}</code> : <span className="muted">Original used</span>) },
];

export function MediaScreen() {
  const [rows, setRows] = useState<MediaRow[]>([]);
  type UploadValues = { file: FileList | null; altEn: string; altHi: string; consent: boolean };
  const uploadForm = useForm<UploadValues>({ mode: 'onChange', defaultValues: { file: null, altEn: '', altHi: '', consent: false } });
  const { register: registerUpload, handleSubmit: handleUploadSubmit, reset: resetUpload, formState: { errors: uploadErrors, isValid: uploadValid, isSubmitting: uploading } } = uploadForm;
  const [selectedMedia, setSelectedMedia] = useState<string | null>(null);
  const [usage, setUsage] = useState<MediaUsage[]>([]);
  const [variants, setVariants] = useState<VariantsResponse | null>(null);
  const [search, setSearch] = useState('');
  const [editAltEn, setEditAltEn] = useState('');
  const [editAltHi, setEditAltHi] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      setRows((await api.get<{ media: MediaRow[] }>('/api/media')).media);
    } catch {
      setError('Could not load media.');
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function showUsage(id: string) {
    setSelectedMedia(id);
    const asset = rows.find((row) => row.id === id);
    setEditAltEn(asset?.alt_text_en ?? '');
    setEditAltHi(asset?.alt_text_hi ?? '');
    setVariants(null);
    try {
      const [usageRes, variantRes] = await Promise.all([
        api.get<{ usage: MediaUsage[] }>(`/api/media/${id}/usage`),
        api.get<VariantsResponse>(`/api/media/${id}/variants`),
      ]);
      setUsage(usageRes.usage);
      setVariants(variantRes);
    } catch {
      setError('Could not load media details.');
    }
  }

  async function saveMetadata() {
    if (!selectedMedia) return;
    setBusy(true); setError(null);
    try {
      await api.put(`/api/media/${selectedMedia}/metadata`, { altEn: editAltEn, altHi: editAltHi });
      setNotice('Media descriptions updated.');
      await load();
    } catch (err) { setError(err instanceof ApiError && err.code === 'alt_text_required' ? 'English description is required.' : 'Could not update media descriptions.'); }
    finally { setBusy(false); }
  }

  async function revokeConsent(id: string) {
    const confirmed = await confirmDialog('This immediately blocks future public delivery of this photo. Existing page references will remain and may show a missing image until replaced. Continue?', { confirmLabel: 'Revoke consent', destructive: true });
    if (!confirmed) return;
    try {
      const result = await withStepUp(() => api.post<{ affectedUsageCount: number }>(`/api/media/${id}/revoke-consent`, {}));
      setNotice(`Publishing consent revoked. ${result.affectedUsageCount} recorded usage location(s) may need an alternative image.`);
      setRows((current) => current.map((row) => row.id === id ? { ...row, consent_revoked_at: Math.floor(Date.now() / 1000) } : row));
      await load();
      if (selectedMedia === id) await showUsage(id);
    } catch { setError('Could not revoke consent. Confirm your authenticator code and try again.'); }
  }

  async function deleteMedia(id: string) {
    const confirmed = await confirmDialog('Permanently delete this orphaned photo and all of its variants? This cannot be undone.', { confirmLabel: 'Delete permanently', destructive: true });
    if (!confirmed) return;
    try {
      await withStepUp(() => api.delete(`/api/media/${id}`));
      setNotice('Orphaned media deleted.');
      setSelectedMedia(null);
      setVariants(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError && err.code === 'media_in_use'
        ? 'This media is still in use. Remove every recorded usage reference first.'
        : 'Could not delete the media. Confirm your authenticator code and try again.');
    }
  }

  const upload = handleUploadSubmit(async (values) => {
    const picked = values.file?.[0];
    if (!picked) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.set('file', picked);
      form.set('altEn', values.altEn);
      form.set('altHi', values.altHi);
      form.set('consent', values.consent ? 'yes' : 'no');
      const created = await api.upload<{ id: string }>('/api/media', form);
      resetUpload({ file: null, altEn: '', altHi: '', consent: false });
      if (picked.type.startsWith('image/')) {
        const sizes = await createSizes(created.id, picked);
        setNotice(`Media uploaded. ${describeSizes(sizes)}`);
      } else {
        setNotice('Short video uploaded and ready to use in a media slider.');
      }
      await load();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      const message: Record<string, string> = {
        unsupported_file_type: 'Only JPEG, PNG, WebP photos or MP4/WebM videos can be uploaded.',
        malware_detected: 'The photo was flagged by the malware scanner and was not stored.',
        scanner_unavailable: 'The photo could not be scanned. It was not stored; ask an administrator to check the scanner.',
        consent_required: 'Record consent before uploading.',
        alt_text_required: 'Describe the photo for people who cannot see it.',
        invalid_size: 'The photo must be under 10 MB.',
        invalid_image_dimensions: 'The image is malformed or its dimensions are too large. Use a valid image under 40 megapixels and 12,000 pixels per side.',
      };
      setError(message[code] ?? 'Upload failed. Please try again.');
    } finally {
      setBusy(false);
    }
  });

  return (
    <section>
      <h2>Photos and media</h2>
      <p className="muted">Photos are published only when consent is recorded. Every photo needs a description for accessibility.</p>
      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status" className="muted">{notice}</p>}

      <form className="card form" onSubmit={upload} noValidate>
        <h3>Upload photo or short video</h3>
        <label>Media (JPEG, PNG, WebP up to 10 MB; MP4 or WebM up to 30 MB)
          <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" {...registerUpload('file', { validate: (v) => (v && v.length > 0) || 'Choose media to upload.' })} />
          {uploadErrors.file && <span className="field-error" role="alert">{uploadErrors.file.message}</span>}
        </label>
        <label>Description (English)
          <input {...registerUpload('altEn', { required: 'Enter a description.', maxLength: { value: 240, message: 'Keep the description under 240 characters.' } })} />
          {uploadErrors.altEn && <span className="field-error" role="alert">{uploadErrors.altEn.message}</span>}
        </label>
        <label>Description (Hindi, optional)
          <input {...registerUpload('altHi', { maxLength: { value: 240, message: 'Keep the description under 240 characters.' } })} />
        </label>
        <label className="check">
          <input type="checkbox" {...registerUpload('consent', { validate: (v) => v === true || 'Confirm consent before uploading.' })} />
          The people in this photo have consented to it being published.
        </label>
        {uploadErrors.consent && <span className="field-error" role="alert">{uploadErrors.consent.message}</span>}
        <button type="submit" disabled={busy || uploading || !uploadValid}>{busy || uploading ? 'Uploading…' : 'Upload'}</button>
      </form>

      <label className="media-search">Search media
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search descriptions or media ID" />
      </label>
      <div className="media-grid">
        {rows.filter((m) => `${m.id} ${m.alt_text_en} ${m.alt_text_hi ?? ''}`.toLowerCase().includes(search.toLowerCase())).map((m) => (
          <figure key={m.id} className="card">
            {m.consent_revoked_at ? <div className="media-revoked" role="img" aria-label="Media unavailable because publishing consent was withdrawn">Consent withdrawn</div> : m.mime.startsWith('video/') ? <video src={`/media/${m.id}`} muted playsInline preload="metadata" width={200} /> : <img src={`/media/${m.id}`} alt={m.alt_text_en} loading="lazy" width={200} />}
            {m.consent_revoked_at ? <p className="error">Publishing consent withdrawn</p> : null}
            <figcaption className="muted">{m.alt_text_en}{m.alt_text_hi ? ` · ${m.alt_text_hi}` : ''}</figcaption>
            <p className="muted">Used in {m.usage_count} recorded location(s).</p>
            <div className="row-actions">
              <button type="button" className="ghost" onClick={() => showUsage(m.id)}>Manage</button>
              {!m.consent_revoked_at && <button type="button" className="ghost danger" onClick={() => revokeConsent(m.id)}>Revoke consent</button>}
              {m.usage_count === 0 && <button type="button" className="ghost danger" onClick={() => deleteMedia(m.id)}>Delete orphan</button>}
            </div>
          </figure>
        ))}
        {rows.length > 0 && rows.filter((m) => `${m.id} ${m.alt_text_en} ${m.alt_text_hi ?? ''}`.toLowerCase().includes(search.toLowerCase())).length === 0 && <p className="muted">No media matches this search.</p>}
      </div>
      {selectedMedia && <section className="card" aria-labelledby="media-usage-title">
        <div className="row-actions"><h3 id="media-usage-title">Recorded usage</h3><button type="button" className="ghost" onClick={() => { setSelectedMedia(null); setVariants(null); }}>Close</button></div>
        <div className="form">
          <label>Description (English)<input value={editAltEn} onChange={(e) => setEditAltEn(e.target.value)} maxLength={240} required /></label>
          <label>Description (Hindi)<input value={editAltHi} onChange={(e) => setEditAltHi(e.target.value)} maxLength={240} /></label>
          <button type="button" onClick={saveMetadata} disabled={busy || !editAltEn.trim()}>{busy ? 'Saving…' : 'Save descriptions'}</button>
        </div>
        {variants && (
          <div style={{ marginTop: '1rem' }}>
            <h4>Image variants</h4>
            <p className="muted">
              {(() => {
                const sized = variants.variants.filter((v) => v.variantKey !== 'original');
                const ready = sized.filter((v) => v.status === 'ready').length;
                return ready === sized.length
                  ? `All ${sized.length} sizes are created in WebP.`
                  : `${ready} of ${sized.length} sizes are created. Sizes that are not created show the original photo.`;
              })()}
            </p>
            {variants.variants.some((v) => v.variantKey !== 'original' && v.status !== 'ready') && (
              <button
                type="button"
                className="ghost"
                disabled={busy}
                onClick={async () => {
                  if (!selectedMedia || !variants.originalUrl) return;
                  setBusy(true);
                  setError(null);
                  try {
                    const response = await fetch(variants.originalUrl, { credentials: 'same-origin' });
                    if (!response.ok) throw new Error('original');
                    const sizes = await createSizes(selectedMedia, await response.blob());
                    setNotice(describeSizes(sizes));
                    setVariants(await api.get<VariantsResponse>(`/api/media/${selectedMedia}/variants`));
                  } catch {
                    setError('Could not create the sizes. The original photo is still used.');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Create missing sizes
              </button>
            )}
            <DataTable<VariantInfo>
              data={variants.variants}
              columns={variantColumns}
              emptyMessage="No variants yet."
              globalFilterPlaceholder="Filter variants"
            />
            {variants.srcSet && <p className="muted"><strong>srcset:</strong> <code style={{ fontSize: '0.75rem' }}>{variants.srcSet}</code></p>}
          </div>
        )}
        {usage.length ? <ul>{usage.map((u) => <li key={u.id}>{u.entity_type} · {u.entity_id} · {u.field_key}</li>)}</ul> : <p className="muted">No recorded usage references. Older website references may not yet be indexed.</p>}
        {(() => {
          const selected = rows.find((row) => row.id === selectedMedia);
          return (
            <div className="row-actions">
              {selected?.consent_revoked_at
                ? <p className="error">This image is blocked from public delivery because consent was withdrawn.</p>
                : <button type="button" className="ghost danger" onClick={() => revokeConsent(selectedMedia)}>Revoke publishing consent</button>}
              {selected && selected.usage_count === 0 && (
                <button type="button" className="ghost danger" onClick={() => deleteMedia(selected.id)}>Delete orphan permanently</button>
              )}
            </div>
          );
        })()}
      </section>}
    </section>
  );
}
