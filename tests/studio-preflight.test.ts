import { describe, expect, it } from 'vitest';
import { inspectStudioDraft } from '../admin/src/studioPreflight';

describe('Studio review preflight', () => {
  it('flags missing alt text and revoked or wrongly typed media', () => {
    const result = inspectStudioDraft([
      { type: 'image', mediaId: 'image-id', alt: ' ' },
      {
        type: 'media-slider',
        slides: [
          { type: 'image', mediaId: 'revoked-id', alt: '' },
          { type: 'video', mediaId: 'image-id', posterMediaId: 'video-id' },
        ],
      },
    ], [
      { id: 'image-id', mime: 'image/jpeg' },
      { id: 'revoked-id', mime: 'image/jpeg', consent_revoked_at: 1 },
      { id: 'video-id', mime: 'video/mp4' },
    ]);

    expect(result.errors).toEqual(expect.arrayContaining([
      expect.stringContaining('add descriptive alt text'),
      expect.stringContaining('consent has been revoked'),
      expect.stringContaining('not a video'),
      expect.stringContaining('poster: selected media is not an image'),
    ]));
  });

  it('warns about the first level-three heading, large media and uncaptained video without blocking valid drafts', () => {
    const result = inspectStudioDraft([
      { type: 'heading', level: 3 },
      { type: 'media-slider', slides: [{ type: 'video', mediaId: 'video-id' }] },
    ], [{ id: 'video-id', mime: 'video/mp4', size_bytes: 6 * 1024 * 1024 }]);

    expect(result.errors).toEqual([]);
    expect(result.warnings).toHaveLength(3);
    expect(result.warnings.join(' ')).toContain('level 2 heading');
    expect(result.warnings.join(' ')).toContain('larger than 5 MB');
    expect(result.warnings.join(' ')).toContain('caption');
  });

  it('enforces the documented block and slider slide limits', () => {
    const result = inspectStudioDraft([
      ...Array.from({ length: 41 }, () => ({ type: 'divider' })),
      { type: 'media-slider', slides: Array.from({ length: 11 }, () => ({ type: 'image', mediaId: 'x', alt: 'Photo' })) },
    ], []);

    expect(result.errors).toEqual(expect.arrayContaining([
      expect.stringContaining('at most 40 blocks'),
      expect.stringContaining('1–10 slides'),
    ]));
  });
});
