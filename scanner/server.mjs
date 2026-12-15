// Malware scanner for the AAS platform: a small HTTP wrapper around ClamAV (clamd, free and open source).
// It accepts a file and answers clean or infected, in the contract the platform expects (src/security/scan.ts):
//   POST /scan   Authorization: Bearer <token>   body: raw file bytes
//   200 {"status":"clean"}  or  200 {"status":"infected","signature":"..."}
//   Any other outcome is an error, and the platform then refuses the file.
import http from 'node:http';
import net from 'node:net';
import { pathToFileURL } from 'node:url';
import crypto from 'node:crypto';

const CHUNK = 64 * 1024;

/** Sends bytes to clamd using its INSTREAM protocol and returns clamd's one-line answer. */
export function scanWithClamd(bytes, { host, port, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(port, host);
    let answer = '';
    sock.setTimeout(timeoutMs, () => sock.destroy(new Error('clamd timeout')));
    sock.on('connect', () => {
      sock.write('zINSTREAM\0');
      for (let i = 0; i < bytes.length; i += CHUNK) {
        const chunk = bytes.subarray(i, i + CHUNK);
        const len = Buffer.alloc(4);
        len.writeUInt32BE(chunk.length);
        sock.write(len);
        sock.write(chunk);
      }
      sock.write(Buffer.alloc(4)); // a zero-length chunk ends the stream
    });
    sock.on('data', (d) => (answer += d.toString('utf8')));
    sock.on('end', () => resolve(answer.replace(/\0/g, '').trim()));
    sock.on('error', reject);
  });
}

/** "stream: OK" -> clean; "stream: <name> FOUND" -> infected; anything else is an error. */
export function parseClamdAnswer(answer) {
  if (/^stream:\s*OK$/.test(answer)) return { status: 'clean' };
  const found = /^stream:\s*(.+)\s+FOUND$/.exec(answer);
  if (found) return { status: 'infected', signature: found[1].slice(0, 120) };
  return { status: 'error', reason: 'unexpected_clamd_answer' };
}

function tokenOk(header, token) {
  const expected = Buffer.from(`Bearer ${token}`);
  const given = Buffer.from(header ?? '');
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

/** Reads the whole body, but refuses (413) if it is larger than maxBytes. The rest is drained so the reply can be sent. */
function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let total = 0;
    let tooLarge = false;
    req.on('data', (c) => {
      total += c.length;
      if (total > maxBytes) {
        tooLarge = true; // keep draining; do not store
        return;
      }
      parts.push(c);
    });
    req.on('end', () => {
      if (tooLarge) reject(Object.assign(new Error('too_large'), { code: 413 }));
      else resolve(Buffer.concat(parts));
    });
    req.on('error', reject);
  });
}

export function createScanner({ token, clamdHost = '127.0.0.1', clamdPort = 3310, maxBytes = 10 * 1024 * 1024, timeoutMs = 20000 }) {
  if (!token || token.length < 24) throw new Error('SCANNER_TOKEN must be at least 24 characters');
  const json = (res, code, body) => {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  return http.createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health') return json(res, 200, { ok: true });
    if (req.method !== 'POST' || req.url !== '/scan') return json(res, 404, { status: 'error', reason: 'not_found' });
    if (!tokenOk(req.headers.authorization, token)) return json(res, 401, { status: 'error', reason: 'unauthorized' });
    const contentType = String(req.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase();
    if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
      return json(res, 415, { status: 'error', reason: 'unsupported_content_type' });
    }

    let bytes;
    try {
      bytes = await readBody(req, maxBytes);
    } catch (err) {
      return json(res, err.code === 413 ? 413 : 400, { status: 'error', reason: err.message });
    }
    if (bytes.length === 0) return json(res, 400, { status: 'error', reason: 'empty_body' });

    try {
      const answer = await scanWithClamd(bytes, { host: clamdHost, port: clamdPort, timeoutMs });
      const result = parseClamdAnswer(answer);
      return json(res, result.status === 'error' ? 503 : 200, result);
    } catch {
      // clamd down or slow: the platform treats any non-200 as "could not scan" and refuses the file.
      return json(res, 503, { status: 'error', reason: 'scanner_unreachable' });
    }
  });
}

// Run as a service when started directly (the container does this).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const token = process.env.SCANNER_TOKEN ?? '';
  const server = createScanner({
    token,
    clamdHost: process.env.CLAMD_HOST ?? '127.0.0.1',
    clamdPort: Number(process.env.CLAMD_PORT ?? 3310),
  });
  server.listen(Number(process.env.PORT ?? 8080), () => console.log('scanner listening'));
}
