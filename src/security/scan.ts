// Uploaded and generated files are scanned by the organisation-controlled ClamAV service.
// The scanner is fail-closed: a file is stored only after an authenticated clean response.
import type { Env } from '../types';

const TIMEOUT_MS = 20_000;
const MAX_BYTES = 32 * 1024 * 1024;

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
  if (bytes.byteLength === 0) return { status: 'unavailable', reason: 'empty_file' };
  if (bytes.byteLength > MAX_BYTES) return { status: 'unavailable', reason: 'file_too_large' };
  if (!env.SCANNER_URL || !env.SCANNER_TOKEN) return { status: 'unavailable', reason: 'not_configured' };

  let scannerUrl: URL;
  try {
    scannerUrl = new URL(env.SCANNER_URL);
    if (
      scannerUrl.protocol !== 'https:' ||
      scannerUrl.username ||
      scannerUrl.password ||
      ['localhost', '127.0.0.1', '::1', '[::1]'].includes(scannerUrl.hostname) ||
      scannerUrl.hostname.endsWith('.local')
    ) {
      return { status: 'unavailable', reason: 'unsafe_scanner_url' };
    }
  } catch {
    return { status: 'unavailable', reason: 'unsafe_scanner_url' };
  }

  try {
    const res = await fetchImpl(scannerUrl.toString(), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.SCANNER_TOKEN}`,
        'Content-Type': contentType,
        'X-Scanner-Name': name.slice(0, 120),
      },
      body: bytes,
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = await res.json().catch(() => null) as { status?: string; signature?: string } | null;
    if (!res.ok || !body) return { status: 'unavailable', reason: `scanner_http_${res.status}` };
    if (body.status === 'infected') return { status: 'infected', signature: body.signature?.slice(0, 120) ?? null };
    if (body.status === 'clean') return { status: 'clean' };
    return { status: 'unavailable', reason: 'unexpected_scanner_response' };
  } catch {
    return { status: 'unavailable', reason: 'connection_failed' };
  }
}
