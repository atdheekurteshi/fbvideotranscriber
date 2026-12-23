import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { readBoundedResponse } from '../server/readBoundedResponse.ts';

// Node 24 strips the helper's TypeScript annotations. No dependency install,
// app boot, external media download or transcription provider is required.
async function fixture(handler, check) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await check(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}

test('real HTTP bytes at the exact cap remain intact', { timeout: 3000 }, async () => {
  await fixture((_req, res) => res.end(Buffer.from([0, 128, 254, 255])), async url => {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
    assert.deepEqual(await readBoundedResponse(response, 4), Buffer.from([0, 128, 254, 255]));
  });
});

test('declared oversized HTTP body is cancelled before it finishes', { timeout: 3000 }, async () => {
  let closed;
  const disconnected = new Promise(resolve => { closed = resolve; });
  await fixture((_req, res) => {
    res.on('close', closed);
    res.writeHead(200, { 'Content-Length': '100' });
    res.write('a'); // Keep the rest pending: cancellation must disconnect it.
  }, async url => {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
    await assert.rejects(readBoundedResponse(response, 4), /exceeds the processing limit/);
    await disconnected;
  });
});

test('chunked HTTP body over the cap rejects and disconnects the stream', { timeout: 3000 }, async () => {
  let closed;
  const disconnected = new Promise(resolve => { closed = resolve; });
  await fixture((_req, res) => {
    res.on('close', closed);
    res.writeHead(200, { 'Transfer-Encoding': 'chunked' });
    res.write('abcde'); // No EOF: rejection must not await the full body.
  }, async url => {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
    assert.equal(response.headers.get('content-length'), null);
    await assert.rejects(readBoundedResponse(response, 4), /exceeds the processing limit/);
    await disconnected;
  });
});

test('fetch timeout also aborts a stalled body after headers arrive', { timeout: 3000 }, async () => {
  await fixture((_req, res) => {
    res.writeHead(200);
    res.write('a');
  }, async url => {
    const response = await fetch(url, { signal: AbortSignal.timeout(200) });
    await assert.rejects(readBoundedResponse(response, 4), error =>
      error.name === 'AbortError' || error.name === 'TimeoutError');
  });
});
