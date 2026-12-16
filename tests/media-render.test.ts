import { describe, expect, it } from 'vitest';
import { createTestDb } from './helpers';
import { defaultSiteConfig, copyOf } from '../src/site/config';
import { renderPageBlocks } from '../src/studio/render';
import type { Block } from '../src/studio/blocks';

describe('responsive consented media rendering', () => {
  it('uses only ready responsive variants and omits revoked or missing slider media', async () => {
    const db = createTestDb();
    const mediaId = 'media1234567890';
    const revokedId = 'revoked12345678';
    await db.prepare(
      `INSERT INTO media (id, storage_key, mime, size_bytes, alt_text_en, consent_recorded)
       VALUES (?, ?, 'image/jpeg', 10, 'A classroom', 1), (?, ?, 'image/jpeg', 10, 'Revoked photo', 1)`,
    ).bind(mediaId, `media/${mediaId}`, revokedId, `media/${revokedId}`).run();
    await db.prepare('UPDATE media SET consent_revoked_at = 1 WHERE id = ?').bind(revokedId).run();
    await db.prepare(
      `INSERT INTO media_variants (id, media_id, variant_key, width, format, storage_key, status)
       VALUES ('variant-small', ?, 'small', 480, 'webp', 'variants/small.webp', 'ready'),
              ('variant-large', ?, 'large', 1600, 'webp', 'variants/large.webp', 'fallback')`,
    ).bind(mediaId, mediaId).run();

    const blocks: Block[] = [
      { type: 'image', mediaId, alt: 'Children reading' },
      {
        type: 'media-slider',
        slides: [
          { type: 'image', mediaId, alt: 'Children reading together' },
          { type: 'image', mediaId: revokedId, alt: 'Revoked photo' },
          { type: 'image', mediaId: 'missing12345678', alt: 'Missing photo' },
        ],
        autoplay: false,
        interval: 5,
        dots: true,
        arrows: true,
        size: 'large',
      },
    ];
    const html = await renderPageBlocks(db, blocks, copyOf(defaultSiteConfig({ ORG_NAME: 'AAS' }), 'en'), 'en');

    expect(html.match(/<img /g)).toHaveLength(2);
    expect(html.match(/srcset="\/media\/media1234567890\/small 480w"/g)).toHaveLength(2);
    expect(html).not.toContain('/media/media1234567890/large');
    expect(html).toContain('aria-label="1 of 1"');
    expect(html).not.toContain('Revoked photo');
    expect(html).not.toContain('missing12345678');
  });
});
