// Unit tests for the pure helpers added in the final pass. Written as source; run in the testing stage.
import { describe, expect, it } from 'vitest';
import { readWebpDimensions, isWebp } from '../src/media/webp';
import { parseViewKey, viewKey } from '../src/analytics/views';

function riffHeader(chunk: string, payload: number[]): Uint8Array {
  const size = 4 + 8 + payload.length;
  const head = [0x52, 0x49, 0x46, 0x46, size & 0xff, (size >> 8) & 0xff, 0, 0, 0x57, 0x45, 0x42, 0x50];
  const tag = [...chunk].map((c) => c.charCodeAt(0));
  const len = [payload.length, 0, 0, 0];
  return new Uint8Array([...head, ...tag, ...len, ...payload]);
}

describe('WebP header reading', () => {
  it('recognises a RIFF/WEBP file', () => {
    expect(isWebp(riffHeader('VP8 ', new Array(18).fill(0)))).toBe(true);
    expect(isWebp(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
  });

  it('reads lossy (VP8) dimensions', () => {
    // Frame tag (3 bytes), start code 9d 01 2a, then 14-bit width and height, little endian.
    const payload = [0, 0, 0, 0x9d, 0x01, 0x2a, 0xa0, 0x00, 0x78, 0x00];
    const bytes = riffHeader('VP8 ', payload.concat(new Array(8).fill(0)));
    expect(readWebpDimensions(bytes)).toEqual({ width: 160, height: 120 });
  });

  it('returns null for an unknown bitstream', () => {
    expect(readWebpDimensions(riffHeader('JUNK', new Array(18).fill(0)))).toBeNull();
  });
});

describe('view counter keys', () => {
  it('round-trips a key', () => {
    const key = viewKey('2026-12-15', 'hi', 'impact', 7);
    expect(parseViewKey(key)).toEqual({ day: '2026-12-15', locale: 'hi', slug: 'impact' });
  });

  it('rejects keys from anywhere else', () => {
    expect(parseViewKey('rate:limit:x')).toBeNull();
    expect(parseViewKey('ana:v1:2026-12-15:fr:impact:1')).toBeNull();
    expect(parseViewKey('ana:v1:2026-12-15:en:impact')).toBeNull();
  });
});
