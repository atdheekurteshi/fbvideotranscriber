import assert from 'node:assert/strict';
import { test, mock, before, after } from 'node:test';
import https from 'node:https';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fetchPublicUrl, requestPublicUrl, resolvePublicAddress } from '../server/fetchPublicUrl.ts';
import { readBoundedResponse } from '../server/readBoundedResponse.ts';

let directory, key, cert;
before(() => {
  directory = mkdtempSync(join(tmpdir(), 'transcriber-tls-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-keyout', join(directory, 'key.pem'), '-out', join(directory, 'cert.pem'),
    '-subj', '/CN=media.example.com', '-addext', 'subjectAltName=DNS:media.example.com'], { stdio:'ignore' });
  key = readFileSync(join(directory, 'key.pem'));
  cert = readFileSync(join(directory, 'cert.pem'));
});
after(() => { if (directory) rmSync(directory, { recursive:true, force:true }); });

// Test-only network routing: the production lookup validates/pins a simulated
// public DNS answer. This shim maps that answer to a local TLS listener. The
// original URL hostname, SNI and TLS verification stay intact; no external DNS
// or TCP connections occur. Test certificates are never trusted globally.
async function fixture(handler, run, resolver = async () => [{ address:'8.8.8.8', family:4 }]) {
  const server = https.createServer({key, cert}, handler);
  const sockets = new Set();
  server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  server.on('tlsClientError', () => {}); // Expected certificate failure cases.
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const pinned = [], requestedHosts = [];
  const originalRequest = https.request;
  const stub = mock.method(https, 'request', (url, options, callback) => {
    assert.equal(options.agent, false);
    assert.equal(options.autoSelectFamily, false);
    assert.equal(options.rejectUnauthorized, undefined);
    requestedHosts.push(url.hostname);
    return originalRequest(url, {
      ...options, port:server.address().port, ca:cert,
      headers:{...options.headers, Host:url.host},
      lookup(host, opts, cb) {
        options.lookup(host, opts, (error, address, family) => {
          if (error) return cb(error, '', 4);
          pinned.push({ host, address, family });
          assert.equal(address, '8.8.8.8');
          cb(null, '127.0.0.1', 4);
        });
      },
    }, callback);
  });
  const transport = (url, options) => requestPublicUrl(url, options,
    host => resolvePublicAddress(host, resolver));
  try { await run({transport, pinned, requestedHosts}); }

  finally {
    stub.mock.restore();
    for (const socket of sockets) socket.destroy();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}

const options = () => ({ signal:AbortSignal.timeout(2000) });

test('real TLS bytes survive a redirect with a new validated lookup per connection', {timeout:5000}, async () => {
  await fixture((req, res) => {
    assert.equal(req.headers.host, 'media.example.com');
    assert.equal(req.socket.servername, 'media.example.com');
    if (req.url === '/start') { res.writeHead(302, {location:'/media'}); res.end(); }
    else res.end(Buffer.from([0,128,254,255]));
  }, async ({transport, pinned}) => {
    const response = await fetchPublicUrl('https://media.example.com/start', options(), transport);
    assert.deepEqual(await readBoundedResponse(response, 4), Buffer.from([0,128,254,255]));
    assert.deepEqual(pinned, Array(2).fill({host:'media.example.com',address:'8.8.8.8',family:4}));
  });
});

test('real TLS rejects a trusted certificate with the wrong hostname', {timeout:5000}, async () => {
  let requests = 0;
  await fixture((_req, res) => { requests++; res.end('must not arrive'); }, async ({transport}) => {
    await assert.rejects(fetchPublicUrl('https://wrong.example.com/', options(), transport),
      error => error.code === 'ERR_TLS_CERT_ALTNAME_INVALID');
    assert.equal(requests, 0);
  });
});

test('mixed public/private DNS answers reject before opening a TLS connection', {timeout:5000}, async () => {
  let requests = 0;
  await fixture((_req, res) => { requests++; res.end(); }, async ({transport, pinned}) => {
    await assert.rejects(fetchPublicUrl('https://media.example.com/', options(), transport), /non-public/);
    assert.equal(pinned.length, 0);
    assert.equal(requests, 0);
  }, async () => [{address:'8.8.8.8',family:4},{address:'127.0.0.1',family:4}]);
});

test('DNS rebinding to private on the redirect hop is rejected before second connection', {timeout:5000}, async () => {
  let lookups = 0, requests = 0;
  await fixture((_req, res) => { requests++; res.writeHead(302,{location:'/next'}); res.end(); }, async ({transport, pinned}) => {
    await assert.rejects(fetchPublicUrl('https://media.example.com/', options(), transport), /non-public/);
    assert.equal(requests, 1);
    assert.equal(pinned.length, 1);
    assert.equal(lookups, 2);
  }, async () => [{address:++lookups === 1 ? '8.8.8.8' : '10.0.0.1',family:4}]);
});

test('abort before TLS response headers disconnects the pending request', {timeout:5000}, async () => {
  const controller = new AbortController();
  let closed;
  const disconnected = new Promise(resolve => { closed = resolve; });
  await fixture((_req, res) => {
    res.on('close', closed);
    controller.abort();
  }, async ({transport}) => {
    await assert.rejects(fetchPublicUrl('https://media.example.com/', {signal:controller.signal}, transport),
      error => error.code === 'ABORT_ERR');
    await disconnected;
  });
});

test('abort after TLS headers propagates through the bounded body reader', {timeout:5000}, async () => {
  const controller = new AbortController();
  let closed;
  const disconnected = new Promise(resolve => { closed = resolve; });
  await fixture((_req, res) => {
    res.on('close', closed);
    res.writeHead(200); res.write('a');
  }, async ({transport}) => {
    const response = await fetchPublicUrl('https://media.example.com/', {signal:controller.signal}, transport);
    const pending = readBoundedResponse(response, 4);
    controller.abort();
    await assert.rejects(pending, error => error.code === 'ABORT_ERR' || error.code === 'ECONNRESET');
    await disconnected;
  });
});
