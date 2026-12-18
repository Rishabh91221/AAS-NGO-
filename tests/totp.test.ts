import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, hotp, otpauthUri, verifyTotp, generateSecret } from '../src/security/totp';

// RFC 4226 Appendix D test vectors: secret "12345678901234567890", HOTP 6 digits.
const RFC_SECRET = new TextEncoder().encode('12345678901234567890');
const RFC_CODES = ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489'];

describe('HOTP (RFC 4226)', () => {
  it('matches the published test vectors', async () => {
    for (let i = 0; i < RFC_CODES.length; i++) {
      expect(await hotp(RFC_SECRET, i)).toBe(RFC_CODES[i]);
    }
  });
});

describe('TOTP verification', () => {
  it('accepts the current step and one step either side, and rejects others', async () => {
    const now = 1_700_000_000_000;
    const step = Math.floor(now / 1000 / 30);
    const current = await hotp(RFC_SECRET, step);
    expect(await verifyTotp(RFC_SECRET, current, now)).toBe(step);
    expect(await verifyTotp(RFC_SECRET, await hotp(RFC_SECRET, step - 1), now)).toBe(step - 1);
    expect(await verifyTotp(RFC_SECRET, await hotp(RFC_SECRET, step + 1), now)).toBe(step + 1);
    expect(await verifyTotp(RFC_SECRET, await hotp(RFC_SECRET, step + 5), now)).toBeNull();
  });

  it('rejects malformed codes', async () => {
    expect(await verifyTotp(RFC_SECRET, '12345', 0)).toBeNull();
    expect(await verifyTotp(RFC_SECRET, 'abcdef', 0)).toBeNull();
  });
});

describe('base32 and otpauth', () => {
  it('round-trips secrets', () => {
    const secret = generateSecret();
    expect(base32Decode(base32Encode(secret))).toEqual(secret);
  });

  it('builds an otpauth URI that authenticator apps accept', () => {
    const uri = otpauthUri('AAS', 'user@aas.org', RFC_SECRET);
    expect(uri.startsWith('otpauth://totp/AAS%3Auser%40aas.org?')).toBe(true);
    expect(uri).toContain(`secret=${base32Encode(RFC_SECRET)}`);
    expect(uri).toContain('digits=6');
    expect(uri).toContain('period=30');
  });
});
