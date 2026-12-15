// Malware scanning for uploaded images, uploaded PDFs and generated PDFs. Fail-closed: a file is stored only when a scanner
// has said it is clean. If the scanner is not configured, unreachable, or answers unexpectedly, nothing is stored.
//
// Contract the scanner must implement (for example a small HTTP wrapper around ClamAV's clamd):
//   POST SCANNER_URL
//   Authorization: Bearer <SCANNER_TOKEN>
//   Content-Type: the detected file MIME type (for example application/pdf or image/jpeg)          body: the raw file bytes
//   Response 200, JSON: {"status": "clean"}  or  {"status": "infected", "signature": "Eicar-Test-Signature"}
import type { Env } from '../types';

const TIMEOUT_MS = 20_000;

export type ScanResult =
  | { status: 'clean' }
  | { status: 'infected'; signature: string | null }
  | { status: 'unavailable'; reason: string };

export async function scanFile(
  env: Pick<Env, 'SCANNER_URL' | 'SCANNER_TOKEN'>,
  bytes: Uint8Array,
  name: string,
  contentType = 'application/pdf',
  fetchImpl: typeof fetch = fetch,
): Promise<ScanResult> {
  if (!env.SCANNER_URL || !env.SCANNER_TOKEN) return { status: 'unavailable', reason: 'not_configured' };
  let scannerUrl: URL;
  try {
    scannerUrl = new URL(env.SCANNER_URL);
    if (scannerUrl.protocol !== 'https:' || scannerUrl.username || scannerUrl.password || scannerUrl.hash) {
      return { status: 'unavailable', reason: 'invalid_scanner_url' };
    }
    const host = scannerUrl.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '[::1]' || host === '::1' || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.test')) {
      return { status: 'unavailable', reason: 'invalid_scanner_host' };
    }
    const ipv4 = host.split('.').map(Number);
    if (ipv4.length === 4 && ipv4.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)) {
      const [a = -1, b = -1] = ipv4;
      if (a === 0 || a === 10 || a === 127 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168) {
        return { status: 'unavailable', reason: 'invalid_scanner_host' };
      }
    }
  } catch {
    return { status: 'unavailable', reason: 'invalid_scanner_url' };
  }

  let res: Response;
  try {
    res = await fetchImpl(scannerUrl.toString(), {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${env.SCANNER_TOKEN}`,
        'Content-Type': contentType,
        'X-File-Name': encodeURIComponent(name).slice(0, 200),
      },
      body: bytes,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { status: 'unavailable', reason: 'connection_failed' };
  }
  if (!res.ok) return { status: 'unavailable', reason: `scanner_http_${res.status}` };

  const data = (await res.json().catch(() => null)) as { status?: unknown; signature?: unknown } | null;
  if (data?.status === 'clean') return { status: 'clean' };
  if (data?.status === 'infected') {
    return { status: 'infected', signature: typeof data.signature === 'string' ? data.signature.slice(0, 120) : null };
  }
  return { status: 'unavailable', reason: 'bad_scanner_response' };
}
