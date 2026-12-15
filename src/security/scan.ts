// Malware scanning for uploaded images, uploaded PDFs and generated PDFs. Fail-closed: a file is stored only when a scanner
// has said it is clean. If the scanner is not configured, unreachable, or answers unexpectedly, nothing is stored.
//
// Backend: VirusTotal public API v3 (free tier: 4 requests/minute, 500/day, 32 MB max).
//   Upload:  POST https://www.virustotal.com/api/v3/files   (multipart form, field "file"), header x-apikey
//   Poll:    GET  https://www.virustotal.com/api/v3/analyses/{id}, header x-apikey
// A file is only "clean" once the analysis reports completed with zero malicious/suspicious engines.
import type { Env } from '../types';

const TIMEOUT_MS = 20_000;
const MAX_BYTES = 32 * 1024 * 1024; // VirusTotal free upload limit
const VT_BASE = 'https://www.virustotal.com/api/v3';
const POLL_ATTEMPTS = 6;
const POLL_DELAY_MS = 4_000;

export type ScanResult =
  | { status: 'clean' }
  | { status: 'infected'; signature: string | null }
  | { status: 'unavailable'; reason: string };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function vtJson(fetchImpl: typeof fetch, url: string, apiKey: string, init: RequestInit): Promise<{ res: Response; body: any }> {
  const res = await fetchImpl(url, {
    ...init,
    redirect: 'error',
    headers: { ...(init.headers ?? {}), 'x-apikey': apiKey },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await res.json().catch(() => null);
  return { res, body };
}

export async function scanFile(
  env: Pick<Env, 'VIRUSTOTAL_API_KEY' | 'SCANNER_URL' | 'SCANNER_TOKEN'>,
  bytes: Uint8Array,
  name: string,
  contentType = 'application/pdf',
  fetchImpl: typeof fetch = fetch,
): Promise<ScanResult> {
  const apiKey = env.VIRUSTOTAL_API_KEY;
  if (bytes.byteLength === 0) return { status: 'unavailable', reason: 'empty_file' };
  if (bytes.byteLength > MAX_BYTES) return { status: 'unavailable', reason: 'file_too_large' };

  if (!apiKey) {
    if (!env.SCANNER_URL) return { status: 'unavailable', reason: 'not_configured' };
    let scannerUrl: URL;
    try {
      scannerUrl = new URL(env.SCANNER_URL);
      if (scannerUrl.protocol !== 'https:' || scannerUrl.username || scannerUrl.password) {
        return { status: 'unavailable', reason: 'unsafe_scanner_url' };
      }
      if (['localhost', '127.0.0.1', '::1'].includes(scannerUrl.hostname) || scannerUrl.hostname.endsWith('.local')) {
        return { status: 'unavailable', reason: 'unsafe_scanner_url' };
      }
    } catch {
      return { status: 'unavailable', reason: 'unsafe_scanner_url' };
    }
    try {
      const headers = new Headers({
        'Content-Type': contentType,
        'X-Scanner-Name': name.slice(0, 120),
      });
      if (env.SCANNER_TOKEN) headers.set('Authorization', `Bearer ${env.SCANNER_TOKEN}`);
      const res = await fetchImpl(scannerUrl.toString(), {
        method: 'POST',
        headers,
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

  let analysisId: string | null = null;
  try {
    const form = new FormData();
    const blob = new Blob([bytes], { type: contentType || 'application/octet-stream' });
    form.append('file', blob, name || 'upload.bin');
    const { res, body } = await vtJson(fetchImpl, `${VT_BASE}/files`, apiKey, { method: 'POST', body: form });
    if (res.status === 429) return { status: 'unavailable', reason: 'rate_limited' };
    if (res.ok) {
      analysisId = body?.data?.id ?? null;
    } else if (res.status === 409 && body?.error?.code === 'AlreadyExistsError') {
      // Same bytes already known to VT; the response carries the existing analysis id.
      analysisId = body?.data?.id ?? body?.error?.analysis_id ?? null;
    } else if (res.status === 401 || res.status === 403) {
      return { status: 'unavailable', reason: 'invalid_api_key' };
    } else {
      return { status: 'unavailable', reason: `vt_http_${res.status}` };
    }
  } catch {
    return { status: 'unavailable', reason: 'connection_failed' };
  }

  if (!analysisId) return { status: 'unavailable', reason: 'bad_vt_response' };

  // Poll for the analysis to complete. Bounded so a slow analysis never hangs the upload.
  for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt++) {
    if (attempt > 0) await sleep(POLL_DELAY_MS);
    try {
      const { res, body } = await vtJson(fetchImpl, `${VT_BASE}/analyses/${encodeURIComponent(analysisId)}`, apiKey, { method: 'GET' });
      if (res.status === 429) return { status: 'unavailable', reason: 'rate_limited' };
      if (!res.ok) return { status: 'unavailable', reason: `vt_http_${res.status}` };
      const status = body?.data?.attributes?.status;
      const stats = body?.data?.attributes?.stats ?? {};
      if (status === 'completed') {
        const malicious = Number(stats.malicious ?? 0);
        const suspicious = Number(stats.suspicious ?? 0);
        if (malicious > 0 || suspicious > 0) {
          const results = body?.data?.attributes?.results ?? {};
          let signature: string | null = null;
          for (const [engine, detail] of Object.entries<any>(results)) {
            if (detail?.category === 'malicious' || detail?.category === 'suspicious') {
              signature = `${engine}: ${detail?.result ?? 'detected'}`.slice(0, 120);
              break;
            }
          }
          return { status: 'infected', signature };
        }
        return { status: 'clean' };
      }
    } catch {
      return { status: 'unavailable', reason: 'connection_failed' };
    }
  }
  return { status: 'unavailable', reason: 'scan_timeout' };
}
