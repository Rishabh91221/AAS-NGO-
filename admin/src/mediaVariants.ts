// Browser-side image sizes. The photo is resized and encoded as WebP on the editor's device, then each
// size is uploaded and checked by the server. Nothing is claimed as ready until the server accepts it.
import { api } from './api';

export type SizeKey = 'thumb' | 'small' | 'medium' | 'large';

export const SIZES: { key: SizeKey; width: number; quality: number }[] = [
  { key: 'thumb', width: 160, quality: 0.7 },
  { key: 'small', width: 480, quality: 0.75 },
  { key: 'medium', width: 960, quality: 0.8 },
  { key: 'large', width: 1600, quality: 0.85 },
];

export interface SizeRunResult {
  stored: SizeKey[];
  /** Sizes not made because the photo is already this small or smaller. Never upscaled. */
  skipped: SizeKey[];
  failed: { key: SizeKey; reason: string }[];
  /** Set when no size could be attempted at all, with the reason. */
  note: string | null;
}

async function canEncodeWebp(): Promise<boolean> {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  return new Promise<boolean>((resolve) => {
    canvas.toBlob((blob) => resolve(!!blob && blob.type === 'image/webp'), 'image/webp');
  });
}

export async function createSizes(mediaId: string, source: Blob): Promise<SizeRunResult> {
  const result: SizeRunResult = { stored: [], skipped: [], failed: [], note: null };
  if (!(await canEncodeWebp())) {
    result.note = 'This browser cannot encode WebP, so the original photo is used at every size.';
    return result;
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(source);
  } catch {
    result.note = 'This browser could not read the photo, so smaller sizes were not made.';
    return result;
  }
  try {
    for (const size of SIZES) {
      if (bitmap.width <= size.width) {
        result.skipped.push(size.key);
        continue;
      }
      const height = Math.round((bitmap.height * size.width) / bitmap.width);
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        result.failed.push({ key: size.key, reason: 'The browser could not draw the image.' });
        continue;
      }
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, size.width, height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', size.quality));
      if (!blob || blob.type !== 'image/webp') {
        result.failed.push({ key: size.key, reason: 'The browser could not encode this size as WebP.' });
        continue;
      }
      const form = new FormData();
      form.set('file', blob, `${size.key}.webp`);
      try {
        await api.upload(`/api/media/${mediaId}/variants/${size.key}`, form);
        result.stored.push(size.key);
      } catch (err) {
        result.failed.push({ key: size.key, reason: err instanceof Error ? err.message : 'The server did not accept this size.' });
      }
    }
  } finally {
    bitmap.close();
  }
  return result;
}

export function describeSizes(result: SizeRunResult): string {
  if (result.note) return result.note;
  const parts: string[] = [];
  if (result.stored.length) parts.push(`${result.stored.length} size${result.stored.length === 1 ? '' : 's'} created`);
  if (result.skipped.length) parts.push(`${result.skipped.length} skipped (the photo is too small for them)`);
  if (result.failed.length) parts.push(`${result.failed.length} failed: ${result.failed.map((f) => f.key).join(', ')}`);
  return parts.length ? parts.join('; ') + '.' : 'No sizes were needed.';
}
