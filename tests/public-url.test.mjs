import assert from 'node:assert/strict';
import { test, mock } from 'node:test';
import https from 'node:https';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { fetchPublicUrl, validatePublicUrl, isPublicAddress, resolvePublicAddress, requestPublicUrl } from '../server/fetchPublicUrl.ts';
import { readBoundedResponse } from '../server/readBoundedResponse.ts';

const options = () => ({ signal: AbortSignal.timeout(2000) });

test('blocks malformed, credential, non-HTTPS, private and alternate-port destinations', () => {
  for (const url of ['oops', 'http://example.com', 'file:///tmp/x', 'https://a:b@example.com',
    'https://example.com:8443', 'https://localhost', 'https://db.local', 'https://internal',
    'https://example.com.', 'https://127.1', 'https://2130706433', 'https://0x7f000001',
    'https://169.254.169.254/latest/meta-data', 'https://[::1]', 'https://[::ffff:127.0.0.1]']) {
    assert.throws(() => validatePublicUrl(url), undefined, url);
  }
  assert.equal(validatePublicUrl('https://example.com/a?q=1#x').href, 'https://example.com/a?q=1');
});

test('rejects private, reserved and transition addresses, permits public unicast', () => {
  for (const ip of ['0.0.0.0','10.0.0.1','100.64.0.1','127.0.0.1','169.254.1.1','172.31.0.1',
    '192.168.1.1','192.0.0.8','192.0.2.1','198.18.0.1','198.51.100.1','203.0.113.1','224.0.0.1',
    '255.255.255.255','::','::1','fc00::1','fe80::1','ff02::1','::ffff:8.8.8.8','64:ff9b::808:808',
    '2001::1','2001:db8::1','2002:808:808::1','3fff::1','invalid']) assert.equal(isPublicAddress(ip), false, ip);
  for (const ip of ['8.8.8.8','1.1.1.1','2606:4700:4700::1111','2001:4860:4860::8888']) assert.equal(isPublicAddress(ip), true, ip);
});

test('DNS fails closed on empty, private, mixed and failed resolutions', async () => {
  for (const answer of [[], [{address:'10.0.0.1',family:4}],
    [{address:'8.8.8.8',family:4},{address:'::1',family:6}]]) {
    await assert.rejects(resolvePublicAddress('example.com', async () => answer), /non-public/);
  }
  await assert.rejects(resolvePublicAddress('example.com', async () => { throw new Error('DNS failed'); }), /DNS failed/);
  assert.deepEqual(await resolvePublicAddress('example.com', async (_host, opts) => {
    assert.deepEqual(opts, { all:true, verbatim:true });
    return [{address:'8.8.8.8',family:4}];
  }), {address:'8.8.8.8',family:4});
});

test('relative and cross-host redirects are checked and bodies cancelled', async () => {
  const urls = []; let cancelled = 0;
  const response = await fetchPublicUrl('https://example.com/start', options(), async url => {
    urls.push(url.href);
    if (urls.length === 3) return new Response('done');
    return new Response(new ReadableStream({ cancel() { cancelled++; } }), {
      status:302, headers:{location:urls.length === 1 ? '/next' : 'https://cdn.example.com/media'} });
  });
  assert.equal(await response.text(), 'done');
  assert.deepEqual(urls, ['https://example.com/start','https://example.com/next','https://cdn.example.com/media']);
  assert.equal(cancelled, 2);
});

test('redirect to a private URL or downgrade is rejected before the next request', async () => {
  for (const location of ['https://127.0.0.1/','https://[::1]/','http://example.com/','https://u:p@example.com/']) {
    let calls = 0;
    await assert.rejects(fetchPublicUrl('https://example.com/', options(), async () => {
      calls++; return new Response(null,{status:307,headers:{location}});
    }));
    assert.equal(calls, 1);
  }
});

test('redirect loops, missing locations and already-aborted requests fail closed', async () => {
  let calls = 0;
  await assert.rejects(fetchPublicUrl('https://example.com', options(), async () => {
    calls++; return new Response(null,{status:308,headers:{location:'/loop'}});
  }), /Too many redirects/);
  assert.equal(calls, 6);
  await assert.rejects(fetchPublicUrl('https://example.com', options(), async () => new Response(null,{status:301})), /missing/);
  await assert.rejects(fetchPublicUrl('https://example.com', {signal:AbortSignal.abort()}, async () => assert.fail('must not connect')));
});

test('HTTPS transport disables socket reuse and family auto-selection, preserving bounded bytes', async () => {
  const stub = mock.method(https, 'request', (url, opts, callback) => {
    assert.equal(url.hostname, 'example.com');
    assert.equal(opts.agent, false);
    assert.equal(opts.autoSelectFamily, false);
    assert.equal(typeof opts.lookup, 'function');
    assert.equal(opts.rejectUnauthorized, undefined); // Node TLS verification stays enabled.
    assert.equal(opts.headers['Accept-Encoding'], 'identity');
    const req = new EventEmitter();
    req.end = () => opts.lookup(url.hostname, {}, (error, address, family) => {
      assert.equal(error, null);
      assert.equal(address, '8.8.8.8');
      assert.equal(family, 4);
      const res = new PassThrough(); res.statusCode = 200; res.headers = {};
      callback(res); res.end(Buffer.from([0,128,255]));
    });
    return req;
  });
  try {
    const res = await requestPublicUrl(validatePublicUrl('https://example.com'), options(), async host => {
      assert.equal(host, 'example.com');
      return {address:'8.8.8.8',family:4};
    });
    assert.deepEqual(await readBoundedResponse(res, 3), Buffer.from([0,128,255]));
  } finally { stub.mock.restore(); }
});
