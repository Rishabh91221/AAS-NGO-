import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { api, messageFor } from '../api';

interface PageOption {
  id: string;
  title: string;
  lang: string;
}

interface MediaOption {
  id: string;
  label: string;
}

/**
 * Chooses the hero photo for a page. Only photos with recorded consent are offered, and the
 * server checks the same rule. The photo goes live when the page is next published.
 */
export function HeroPanel({ pages }: { pages: PageOption[] }) {
  const hero = useForm<{ pageId: string; heroId: string }>({ defaultValues: { pageId: '', heroId: '' } });
  const { register, handleSubmit, setValue, watch, formState: { isSubmitting } } = hero;
  const pageId = watch('pageId');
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

  async function choosePage(id: string) {
    setValue('heroId', '');
    setMessage(null);
    setError(null);
    if (!id) return;
    try {
      const d = await api.get<{ page: { hero_media_id: string | null } }>(`/api/cms/pages/${id}`);
      setValue('heroId', d.page.hero_media_id ?? '');
    } catch (e) {
      setError(messageFor(e));
    }
  }

  const save = handleSubmit(async (values) => {
    if (!values.pageId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.put(`/api/cms/pages/${values.pageId}/hero`, { heroMediaId: values.heroId || null });
      setMessage('Photo saved to the draft. It goes live when the page is next published.');
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  });

  return (
    <form className="card form" onSubmit={save} aria-labelledby="hero-heading" noValidate>
      <h2 id="hero-heading">Hero photos</h2>
      <p className="muted">Choose a page, then a photo from the library. Only photos with recorded consent are offered.</p>
      <label>
        Page
        <select {...register('pageId', { onChange: (e) => choosePage(e.target.value) })}>
          <option value="">Choose a page</option>
          {pages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title} ({p.lang})
            </option>
          ))}
        </select>
      </label>
      <label>
        Photo
        <select {...register('heroId')} disabled={!pageId}>
          <option value="">No photo (gradient)</option>
          {media.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={!pageId || busy || isSubmitting}>
        {busy || isSubmitting ? 'Saving…' : 'Save photo'}
      </button>
      {message && <p role="status">{message}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
