import { describe, it, expect } from 'vitest';
import { blocksToText, parseStoredBlocks, renderBlocks, validateBlocks } from '../src/studio/blocks';

const card = { type: 'cards', items: [{ title: 'Schools', text: 'Books and fees', href: '/programme-education' }] };

describe('new block types: validation', () => {
  it('validates media slider slides and settings', () => {
    const r = validateBlocks([{ type: 'media-slider', slides: [
      { type: 'image', mediaId: 'abcdefgh', alt: 'Children learning', caption: 'At the centre' },
      { type: 'video', mediaId: 'ijklmnop', posterMediaId: 'qrstuvwx', caption: 'A short programme clip' },
    ], autoplay: true, interval: 5, dots: true, arrows: true, size: 'hero' }]);
    expect(r.ok).toBe(true);
  });

  it('rejects incomplete or oversized media sliders', () => {
    expect(validateBlocks([{ type: 'media-slider', slides: [{ type: 'image', mediaId: 'abcdefgh', alt: '' }], autoplay: false, interval: 5, dots: true, arrows: true, size: 'large' }]).ok).toBe(false);
    expect(validateBlocks([{ type: 'media-slider', slides: [], autoplay: false, interval: 5, dots: true, arrows: true, size: 'large' }]).ok).toBe(false);
    expect(validateBlocks([{ type: 'media-slider', slides: [{ type: 'video', mediaId: 'abcdefgh' }], autoplay: false, interval: 2, dots: true, arrows: true, size: 'large' }]).ok).toBe(false);
  });
  it('accepts hero, cards, stats, faq and cta', () => {
    const r = validateBlocks([
      { type: 'hero', title: 'Help children learn', text: 'Every rupee counts', label: 'Donate', href: '/support' },
      card,
      { type: 'stats', items: [{ value: '1,200', label: 'children reached' }] },
      { type: 'faq', items: [{ question: 'Is it tax exempt?', answer: 'Yes, see the receipts page.' }] },
      { type: 'cta', text: 'Join us', label: 'Volunteer', href: '/volunteer' },
    ]);
    expect(r.ok).toBe(true);
  });

  it('refuses a hero button with a link but no label', () => {
    expect(validateBlocks([{ type: 'hero', title: 'x', href: '/support' }]).ok).toBe(false);
  });

  it('refuses unsafe links in cards and calls to action', () => {
    expect(validateBlocks([{ type: 'cards', items: [{ title: 'x', href: 'javascript:alert(1)' }] }]).ok).toBe(false);
    expect(validateBlocks([{ type: 'cta', text: 'x', label: 'y', href: 'data:text/html,hi' }]).ok).toBe(false);
  });

  it('enforces list limits', () => {
    const stats = Array.from({ length: 7 }, (_, i) => ({ value: String(i), label: 'x' }));
    expect(validateBlocks([{ type: 'stats', items: stats }]).ok).toBe(false);
    expect(validateBlocks([{ type: 'faq', items: [] }]).ok).toBe(false);
  });

  it('drops unknown fields from new blocks', () => {
    const r = validateBlocks([{ type: 'stats', items: [{ value: '5', label: 'x', onclick: 'steal()' }] }]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(JSON.stringify(r.blocks).includes('onclick')).toBe(false);
  });

  it('allows a shared section on a page', () => {
    expect(validateBlocks([{ type: 'shared', sectionId: 'abc12345' }]).ok).toBe(true);
  });

  it('refuses a shared section inside a saved section (no loops)', () => {
    const r = validateBlocks([{ type: 'shared', sectionId: 'abc12345' }], { allowShared: false });
    expect(r.ok).toBe(false);
  });

  it('refuses malformed section ids', () => {
    expect(validateBlocks([{ type: 'shared', sectionId: '../../etc' }]).ok).toBe(false);
  });

  it('still refuses unknown block types', () => {
    expect(validateBlocks([{ type: 'script', text: 'x' }]).ok).toBe(false);
  });
});

describe('new block types: rendering', () => {
  it('renders an accessible media slider shell with escaped captions', () => {
    const r = validateBlocks([{ type: 'media-slider', slides: [
      { type: 'image', mediaId: 'abcdefgh', alt: 'A <child>', caption: '<b>Caption</b>' },
      { type: 'image', mediaId: 'ijklmnop', alt: 'Children reading' },
    ], autoplay: true, interval: 6, dots: true, arrows: true, size: 'large' }]);
    if (!r.ok) throw new Error('setup');
    const html = renderBlocks(r.blocks);
    expect(html).toContain('role="region"');
    expect(html).toContain('aria-roledescription="carousel"');
    expect(html).toContain('data-slider-toggle');
    expect(html).toContain('role="group" aria-label="Choose slide"');
    expect(html).toContain('&lt;b&gt;Caption&lt;/b&gt');
    expect(html).toContain('media-slider--large');
  });
  it('localizes slider controls and omits autoplay controls for a single slide', () => {
    const r = validateBlocks([{ type: 'media-slider', slides: [
      { type: 'image', mediaId: 'abcdefgh', alt: 'बच्चे पढ़ रहे हैं' },
    ], autoplay: true, interval: 6, dots: true, arrows: true, size: 'large' }]);
    if (!r.ok) throw new Error('setup');
    const html = renderBlocks(r.blocks, 'hi');
    expect(html).toContain('aria-label="चित्र स्लाइडर"');
    expect(html).toContain('aria-label="स्लाइड चुनें"');
    expect(html).not.toContain('data-slider-toggle');
  });
  it('escapes every text field', () => {
    const v = validateBlocks([
      { type: 'hero', title: '<img src=x onerror=alert(1)>' },
      { type: 'faq', items: [{ question: '<b>q</b>', answer: '<script>a()</script>' }] },
    ]);
    if (!v.ok) throw new Error('setup');
    const html = renderBlocks(v.blocks);
    expect(html.includes('<img src=x')).toBe(false);
    expect(html.includes('<script>')).toBe(false);
    expect(html).toContain('&lt;img');
  });

  it('renders cards as a grid and links only safe targets', () => {
    const r = validateBlocks([card]);
    if (!r.ok) throw new Error('setup');
    const html = renderBlocks(r.blocks);
    expect(html).toContain('class="card-grid"');
    expect(html).toContain('href="/programme-education"');
  });

  it('renders a hero button only when it has both a label and a link', () => {
    const r = validateBlocks([{ type: 'hero', title: 'Hi', label: 'Donate', href: '/support' }]);
    if (!r.ok) throw new Error('setup');
    expect(renderBlocks(r.blocks)).toContain('button button-primary');
  });

  it('shared sections render nothing inline (the renderer loads them)', () => {
    const r = validateBlocks([{ type: 'shared', sectionId: 'abc12345' }]);
    if (!r.ok) throw new Error('setup');
    expect(renderBlocks(r.blocks)).toBe('');
  });

  it('puts the text of new blocks into the searchable plain text', () => {
    const r = validateBlocks([{ type: 'faq', items: [{ question: 'Where is the money spent?', answer: 'On programmes.' }] }]);
    if (!r.ok) throw new Error('setup');
    expect(blocksToText(r.blocks)).toContain('Where is the money spent?');
  });
});

describe('stored blocks', () => {
  it('treats old, invalid stored JSON as absent rather than rendering it', () => {
    expect(parseStoredBlocks('[{"type":"shared","sectionId":"x"}]', { allowShared: false })).toBe(null);
    expect(parseStoredBlocks('not json')).toBe(null);
  });
});
