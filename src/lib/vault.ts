// AES-GCM encryption for secrets stored in D1 (for example, MFA secrets).
// The key is a 256-bit value held as a Worker secret, never in the database.
import { base64url, fromBase64url } from './crypto';

async function importKey(keyB64: string): Promise<CryptoKey> {
  const raw = fromBase64url(keyB64);
  if (raw.length !== 32) throw new Error('vault key must be 32 bytes');
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptSecret(keyB64: string, plaintext: Uint8Array): Promise<string> {
  const key = await importKey(keyB64);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext));
  const packed = new Uint8Array(iv.length + ct.length);
  packed.set(iv, 0);
  packed.set(ct, iv.length);
  return base64url(packed);
}

export async function decryptSecret(keyB64: string, packedB64: string): Promise<Uint8Array> {
  const key = await importKey(keyB64);
  const packed = fromBase64url(packedB64);
  const iv = packed.slice(0, 12);
  const ct = packed.slice(12);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct));
}
