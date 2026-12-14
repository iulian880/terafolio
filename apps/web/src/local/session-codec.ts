// The marker and gzip stream are both inside the authenticated ciphertext.
// Unmarked records remain the original UTF-8 JSON.
const marker = new TextEncoder().encode('DCG1');
const maxBytes = 8 * 1024 * 1024;

function streamBytes(bytes: Uint8Array) {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(bytes));
      controller.close();
    },
  });
}

export async function compressSession(bytes: Uint8Array) {
  if (bytes.length > maxBytes || !globalThis.CompressionStream || !globalThis.DecompressionStream)
    return null;
  try {
    const stream = streamBytes(bytes).pipeThrough(new CompressionStream('gzip'));
    const data = new Uint8Array(await new Response(stream).arrayBuffer());
    const encoded = new Uint8Array(marker.length + data.length);
    encoded.set(marker);
    encoded.set(data, marker.length);
    data.fill(0);
    return encoded;
  } catch {
    // Lack of browser support must never prevent an ordinary local save.
    return null;
  }
}

export async function decodeRecord(bytes: Uint8Array) {
  if (!marker.every((v, i) => bytes[i] === v)) return new TextDecoder().decode(bytes);
  const reader = streamBytes(bytes.subarray(marker.length))
    .pipeThrough(new DecompressionStream('gzip'))
    .getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let json = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return json + decoder.decode();
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw Error('record too large');
    }
    json += decoder.decode(value, { stream: true });
  }
}
