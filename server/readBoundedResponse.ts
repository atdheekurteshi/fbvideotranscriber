/** Limit buffering while a download arrives, rather than after allocation. */
export async function readBoundedResponse(response: Response, limitBytes: number): Promise<Buffer> {
  if (!Number.isSafeInteger(limitBytes) || limitBytes <= 0) throw new TypeError('Invalid download limit');
  const declaredLength = response.headers.get('content-length');
  if (declaredLength && /^\d+$/.test(declaredLength) && Number(declaredLength) > limitBytes) {
    await response.body?.cancel();
    throw new Error('Download exceeds the processing limit');
  }
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limitBytes) {
        await reader.cancel();
        throw new Error('Download exceeds the processing limit');
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, total);
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}
