import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readBoundedResponse } from '../.test-build/readBoundedResponse.mjs';

test('valid media bytes arrive intact at the boundary', async () => {
  assert.equal((await readBoundedResponse(new Response('abcd'), 4)).toString(), 'abcd');
});
test('oversized declared content is cancelled before consumption', async () => {
  let cancelled = false;
  const stream = new ReadableStream({ cancel() { cancelled = true; } });
  await assert.rejects(readBoundedResponse(new Response(stream, { headers: { 'content-length': '100' } }), 4), /exceeds/);
  assert.equal(cancelled, true);
});
test('chunked or dishonest responses are stopped at the byte limit', async () => {
  for (const length of [undefined, '1']) {
    let cancelled = false;
    const stream = new ReadableStream({ start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3]));
      controller.enqueue(new Uint8Array([4, 5, 6]));
    }, cancel() { cancelled = true; } });
    const response = new Response(stream, { headers: length ? { 'content-length': length } : {} });
    await assert.rejects(readBoundedResponse(response, 4), /exceeds/);
    assert.equal(cancelled, true);
  }
});
test('empty bodies and stream failures are handled without silent truncation', async () => {
  assert.equal((await readBoundedResponse(new Response(null), 4)).length, 0);
  const broken = new ReadableStream({ start(controller) { controller.error(new Error('connection lost')); } });
  await assert.rejects(readBoundedResponse(new Response(broken), 4), /connection lost/);
});
