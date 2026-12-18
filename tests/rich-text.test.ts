import { describe, expect, it } from 'vitest';
import { renderBlocks, richSpans, validateBlocks } from '../src/studio/blocks';

describe('rich paragraphs', () => {
  it('derives the plain text from the runs and keeps the formats', () => {
    const result = validateBlocks([{ type: 'paragraph', rich: [{ text: 'Hello ', bold: true }, { text: 'world', italic: true }] }] as never);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.blocks[0]).toEqual({
      type: 'paragraph',
      text: 'Hello world',
      rich: [{ text: 'Hello ', bold: true }, { text: 'world', italic: true }],
    });
  });

  it('escapes markup inside the text, so it can never become HTML', () => {
    const result = validateBlocks([{ type: 'paragraph', rich: [{ text: '<script>alert(1)</script>', bold: true }] }] as never);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const html = renderBlocks(result.blocks);
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script');
    expect(html).toContain('<strong>');
  });

  it('refuses a format flag that is not a boolean', () => {
    expect(richSpans([{ text: 'x', bold: 'yes' }])).toBeNull();
  });

  it('refuses unknown or missing text', () => {
    expect(richSpans([{ bold: true }])).toBeNull();
    expect(richSpans([])).toBeNull();
  });

  it('refuses text over the paragraph limit', () => {
    expect(richSpans([{ text: 'a'.repeat(3001) }])).toBeNull();
  });
});
