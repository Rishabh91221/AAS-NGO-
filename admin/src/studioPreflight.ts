export interface PreflightMedia {
  id: string;
  mime: string;
  size_bytes?: number;
  consent_revoked_at?: number | null;
}

export interface PreflightResult {
  errors: string[];
  warnings: string[];
}

const MAX_BLOCKS = 40;
const MAX_SLIDER_SLIDES = 10;
const LARGE_MEDIA_BYTES = 5 * 1024 * 1024;

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export function inspectStudioDraft(blocks: readonly unknown[], media: readonly PreflightMedia[]): PreflightResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const byId = new Map(media.map((item) => [item.id, item]));
  if (blocks.length > MAX_BLOCKS) errors.push(`A page can have at most ${MAX_BLOCKS} blocks.`);

  let sawH2 = false;
  let warnedLargeMedia = false;
  let warnedVideoCaption = false;
  for (const [blockIndex, value] of blocks.entries()) {
    const block = record(value);
    if (!block) continue;
    if (block.type === 'heading') {
      if (block.level === 3 && !sawH2) warnings.push(`Block ${blockIndex + 1}: add a level 2 heading before the first level 3 heading.`);
      if (block.level === 2) sawH2 = true;
    }

    const inspectMedia = (mediaId: unknown, expected: 'image' | 'video', label: string) => {
      if (typeof mediaId !== 'string' || !mediaId.trim()) {
        errors.push(`${label}: choose a ${expected} from the media library.`);
        return;
      }
      const item = byId.get(mediaId);
      if (!item) return;
      if (!item.mime.startsWith(`${expected}/`)) {
        errors.push(`${label}: selected media is not ${expected === 'image' ? 'an image' : 'a video'}.`);
      }
      if (item.consent_revoked_at !== null && item.consent_revoked_at !== undefined) {
        errors.push(`${label}: publishing consent has been revoked for this media.`);
      }
      if (!warnedLargeMedia && item.size_bytes !== undefined && item.size_bytes > LARGE_MEDIA_BYTES) {
        warnings.push('A selected media file is larger than 5 MB. Use an optimized image variant or a smaller video to improve load time.');
        warnedLargeMedia = true;
      }
    };

    if (block.type === 'image') {
      inspectMedia(block.mediaId, 'image', `Block ${blockIndex + 1}`);
      if (typeof block.alt !== 'string' || !block.alt.trim()) errors.push(`Block ${blockIndex + 1}: add descriptive alt text for the image.`);
    }

    if (block.type !== 'media-slider') continue;
    const slides = Array.isArray(block.slides) ? block.slides : [];
    if (slides.length < 1 || slides.length > MAX_SLIDER_SLIDES) {
      errors.push(`Block ${blockIndex + 1}: a media slider needs 1–${MAX_SLIDER_SLIDES} slides.`);
    }
    slides.forEach((slideValue, slideIndex) => {
      const slide = record(slideValue);
      const label = `Block ${blockIndex + 1}, slide ${slideIndex + 1}`;
      if (!slide || (slide.type !== 'image' && slide.type !== 'video')) {
        errors.push(`${label}: choose whether this slide is an image or video.`);
        return;
      }
      inspectMedia(slide.mediaId, slide.type, label);
      if (slide.type === 'image') {
        if (typeof slide.alt !== 'string' || !slide.alt.trim()) errors.push(`${label}: add descriptive alt text for the image.`);
      } else {
        if (slide.posterMediaId) inspectMedia(slide.posterMediaId, 'image', `${label} poster`);
        if (!(typeof slide.caption === 'string' && slide.caption.trim()) && !warnedVideoCaption) {
          warnings.push('Add a short caption to videos to help visitors understand their content.');
          warnedVideoCaption = true;
        }
      }
    });
  }
  return { errors, warnings };
}
