// WebP detection and dimension reading from the file header. No decoding is performed.
// Supports the three WebP bitstreams: lossy (VP8), lossless (VP8L) and extended (VP8X).

export function isWebp(bytes: Uint8Array): boolean {
  return bytes.length >= 12
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 // RIFF
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50; // WEBP
}

/** Returns the image dimensions from the header, or null if the header is not a recognised WebP. */
export function readWebpDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (!isWebp(bytes) || bytes.length < 30) return null;
  const tag = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
  const u16 = (i: number) => bytes[i]! | (bytes[i + 1]! << 8);
  const u24 = (i: number) => bytes[i]! | (bytes[i + 1]! << 8) | (bytes[i + 2]! << 16);
  if (tag === 'VP8X') {
    return { width: u24(24) + 1, height: u24(27) + 1 };
  }
  if (tag === 'VP8L') {
    if (bytes[20] !== 0x2f) return null;
    const b = bytes[21]! | (bytes[22]! << 8) | (bytes[23]! << 16) | (bytes[24]! << 24);
    return { width: (b & 0x3fff) + 1, height: ((b >>> 14) & 0x3fff) + 1 };
  }
  if (tag === 'VP8 ') {
    // Frame start code 9d 01 2a sits at bytes 23-25; dimensions follow as 14-bit values.
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    return { width: u16(26) & 0x3fff, height: u16(28) & 0x3fff };
  }
  return null;
}
