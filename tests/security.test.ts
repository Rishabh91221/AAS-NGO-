import { describe, expect, it } from 'vitest';
import { escapeHtml, isValidSlug } from '../src/lib/escape';
import { hashPassword, timingSafeEqual, verifyPassword } from '../src/lib/crypto';
import { hasPermission } from '../src/security/rbac';
import { layout } from '../src/site/layout';
import { isValidEmail, isValidName, isValidPhone, isValidDate } from '../src/lib/validate';
import { detectImageMime } from '../src/lib/images';

describe('escapeHtml', () => {
  it('escapes markup characters', () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  });
});

describe('isValidSlug', () => {
  it('accepts simple slugs and rejects traversal or uppercase', () => {
    expect(isValidSlug('our-work')).toBe(true);
    expect(isValidSlug('../etc')).toBe(false);
    expect(isValidSlug('Our Work')).toBe(false);
    expect(isValidSlug('a--b')).toBe(false);
  });
});

describe('password hashing', () => {
  it('verifies the right password and rejects the wrong one', async () => {
    const stored = await hashPassword('correct horse battery');
    expect(await verifyPassword('correct horse battery', stored)).toBe(true);
    expect(await verifyPassword('wrong', stored)).toBe(false);
  });

  it('rejects malformed stored values', async () => {
    expect(await verifyPassword('x', 'not-a-hash')).toBe(false);
    expect(await verifyPassword('x', 'pbkdf2$999999999$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')).toBe(false);
    expect(await verifyPassword('x', 'pbkdf2$100000$invalid$invalid')).toBe(false);
  });
});

describe('timingSafeEqual', () => {
  it('compares strings of equal and unequal length', () => {
    expect(timingSafeEqual('abc', 'abc')).toBe(true);
    expect(timingSafeEqual('abc', 'abd')).toBe(false);
    expect(timingSafeEqual('abc', 'ab')).toBe(false);
  });
});

describe('RBAC', () => {
  it('limits editors from publishing and finance from editing content', () => {
    expect(hasPermission(['editor'], 'cms.write')).toBe(true);
    expect(hasPermission(['editor'], 'cms.publish')).toBe(false);
    expect(hasPermission(['finance'], 'cms.write')).toBe(false);
    expect(hasPermission(['finance'], 'donations.read')).toBe(true);
  });

  it('keeps user management to admins only', () => {
    expect(hasPermission(['admin'], 'users.manage')).toBe(true);
    expect(hasPermission(['editor'], 'users.manage')).toBe(false);
    expect(hasPermission(['finance'], 'users.manage')).toBe(false);
  });

  it('lets only finance and admin approve expenses', () => {
    expect(hasPermission(['finance'], 'expenses.approve')).toBe(true);
    expect(hasPermission(['viewer'], 'expenses.approve')).toBe(false);
  });
});

describe('site layout', () => {
  const env = {
    DB: { prepare: () => ({ first: async () => null }) },
    ORG_NAME: 'AAS',
    ORG_REG_NUMBER: 'X-1',
    PUBLIC_BASE_URL: 'https://x.org',
  } as never;
  it('escapes the title and tells the browser the language', async () => {
    const html = await layout({
      env,
      lang: 'hi',
      title: '<img src=x onerror=alert(1)>',
      path: '/events',
      body: '<p>ok</p>',
    });
    expect(html).toContain('<html lang="hi"');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
  });
});

describe('validation', () => {
  it('checks email, names in any script, phone and dates', () => {
    expect(isValidEmail('a@b.org')).toBe(true);
    expect(isValidEmail('not an email')).toBe(false);
    expect(isValidName('राम कुमार')).toBe(true);
    expect(isValidName('<script>')).toBe(false);
    expect(isValidPhone('+91 98765 43210')).toBe(true);
    expect(isValidPhone('abc')).toBe(false);
    expect(isValidDate('2026-02-30')).toBe(false);
    expect(isValidDate('2026-12-13')).toBe(true);
  });
});

describe('image type detection', () => {
  it('recognises jpeg, png and webp by their bytes, and refuses everything else', () => {
    expect(detectImageMime(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe('image/jpeg');
    expect(detectImageMime(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    const webp = new Uint8Array(12);
    webp.set([0x52, 0x49, 0x46, 0x46], 0);
    webp.set([0x57, 0x45, 0x42, 0x50], 8);
    expect(detectImageMime(webp)).toBe('image/webp');
    // A script renamed to .jpg is still refused.
    expect(detectImageMime(new TextEncoder().encode('<script>alert(1)</script>'))).toBeNull();
    // A PDF is not an allowed image type here.
    expect(detectImageMime(new TextEncoder().encode('%PDF-1.7 ...'))).toBeNull();
  });
});
