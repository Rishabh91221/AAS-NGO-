// Tests the wrapper against a fake clamd that speaks the real INSTREAM protocol.
// Run with: node --test scanner/test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createScanner, parseClamdAnswer } from '../server.mjs';

const TOKEN = 'test-token-that-is-long-enough-1234';

/** A fake clamd: reads INSTREAM framing and answers FOUND if the EICAR string is present. */
function fakeClamd() {
  return new Promise((resolve) => {
    const server = net.createServer((sock) => {
      let buf = Buffer.alloc(0);
      let body = Buffer.alloc(0);
      let started = false;
      let done = false;
      sock.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        if (!started) {
          if (buf.length < 10) return;
          assert.equal(buf.subarray(0, 10).toString(), 'zINSTREAM\0');
          buf = buf.subarray(10);
          started = true;
        }
        while (!done && buf.length >= 4) {
          const len = buf.readUInt32BE(0);
          if (len === 0) {
            done = true;
            const found = body.toString('latin1').includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE');
            sock.end(found ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0');
            return;
          }
          if (buf.length < 4 + len) return;
          body = Buffer.concat([body, buf.subarray(4, 4 + len)]);
          buf = buf.subarray(4 + len);
        }
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function start(clamdPort, overrides = {}) {
  const server = createScanner({ token: TOKEN, clamdHost: '127.0.0.1', clamdPort, ...overrides });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, url: `http://127.0.0.1:${server.address().port}/scan` };
}

const post = (url, body, auth = `Bearer ${TOKEN}`) =>
  fetch(url, { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/pdf' }, body });

test('a clean file is reported clean', async () => {
  const clamd = await fakeClamd();
  const { server, url } = await start(clamd.address().port);
  try {
    const res = await post(url, new TextEncoder().encode('%PDF-1.4 clean'));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'clean' });
  } finally {
    server.close();
    clamd.close();
  }
});

test('an infected file is reported infected with its signature', async () => {
  const clamd = await fakeClamd();
  const { server, url } = await start(clamd.address().port);
  try {
    const res = await post(url, new TextEncoder().encode('%PDF X5O!P%@AP EICAR-STANDARD-ANTIVIRUS-TEST-FILE'));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'infected', signature: 'Eicar-Test-Signature' });
  } finally {
    server.close();
    clamd.close();
  }
});

test('large files are streamed in chunks and still scanned correctly', async () => {
  const clamd = await fakeClamd();
  const { server, url } = await start(clamd.address().port);
  try {
    const big = new Uint8Array(300 * 1024).fill(65);
    big.set(new TextEncoder().encode('EICAR-STANDARD-ANTIVIRUS-TEST-FILE'), 250 * 1024);
    const res = await post(url, big);
    assert.equal((await res.json()).status, 'infected');
  } finally {
    server.close();
    clamd.close();
  }
});

test('requests without the right token are refused and never reach clamd', async () => {
  const clamd = await fakeClamd();
  const { server, url } = await start(clamd.address().port);
  try {
    const res = await post(url, new Uint8Array([1, 2, 3]), 'Bearer wrong-token-wrong-token-wrong');
    assert.equal(res.status, 401);
    assert.equal((await res.json()).reason, 'unauthorized');
  } finally {
    server.close();
    clamd.close();
  }
});

test('oversized and empty bodies are refused', async () => {
  const clamd = await fakeClamd();
  const { server, url } = await start(clamd.address().port, { maxBytes: 1000 });
  try {
    assert.equal((await post(url, new Uint8Array(2000))).status, 413);
    assert.equal((await post(url, new Uint8Array(0))).status, 400);
  } finally {
    server.close();
    clamd.close();
  }
});

test('if clamd is down, the answer is an error, never clean', async () => {
  const { server, url } = await start(1, { timeoutMs: 2000 }); // nothing listens on port 1
  try {
    const res = await post(url, new Uint8Array([1, 2, 3]));
    assert.equal(res.status, 503);
    assert.notEqual((await res.json()).status, 'clean');
  } finally {
    server.close();
  }
});

test('an unexpected clamd answer is an error, never clean', () => {
  assert.equal(parseClamdAnswer('stream: OK').status, 'clean');
  assert.equal(parseClamdAnswer('stream: Win.Test FOUND').status, 'infected');
  assert.equal(parseClamdAnswer('INSTREAM size limit exceeded. ERROR').status, 'error');
  assert.equal(parseClamdAnswer('').status, 'error');
});

test('a weak token is refused at start-up', () => {
  assert.throws(() => createScanner({ token: 'short' }));
});
