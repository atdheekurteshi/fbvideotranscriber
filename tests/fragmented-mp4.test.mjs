import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {mediaMetadata,prepareMediaFile,validateMediaBytes} from '../src/lib/mediaIntake.ts';

for (const brand of ['iso5','iso6']) {
 test(`fragmented MP4 with a ${brand} major brand keeps the original bytes`, async () => {
  const name = `fragmented-${brand}.mp4`;
  const bytes = await readFile(new URL(`./fixtures/${name}`, import.meta.url));
  assert.equal(bytes.toString('ascii', 4, 8), 'ftyp');
  assert.equal(bytes.toString('ascii', 8, 12), brand);
  const blob = new Blob([bytes]);
  for (const mime of ['video/mp4', 'application/octet-stream', '']) {
   const file = new File([blob], name, {type:mime});
   const prepared = await prepareMediaFile(file);
   assert.equal(prepared.filename, name);
   assert.equal(prepared.mimeType, 'video/mp4');
   assert.deepEqual(Buffer.from(prepared.fileBytes, 'base64'), bytes);
   validateMediaBytes(mediaMetadata(name, prepared.mimeType, bytes.length), bytes);
  }
 });
}

test('unrelated and incomplete inputs still fail the MP4 type and header checks', async () => {
 const raw = await readFile(new URL('./fixtures/fragmented-iso6.mp4', import.meta.url));
 for (const candidate of [
  new File([raw], 'clip.mp4', {type:'image/png'}),
  new File([raw.subarray(0, 11)], 'clip.mp4', {type:'video/mp4'}),
  new File(['This is plain text.'], 'clip.mp4', {type:'video/mp4'}),
 ]) await assert.rejects(prepareMediaFile(candidate));
});
