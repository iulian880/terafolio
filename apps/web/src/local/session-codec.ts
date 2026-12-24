import { Gunzip, gzipSync } from 'fflate';

// The marker and gzip stream are both inside the authenticated ciphertext.
// Unmarked records remain the original UTF-8 JSON. Saved records start with this marker, so it keeps
// its old letters (docs/redenumire-terafolio.md).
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

async function compress(bytes: Uint8Array) {
  try {
    const stream = streamBytes(bytes).pipeThrough(new CompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    // Older Safari and WebViews may lack the constructor or the gzip format.
    return gzipSync(bytes, { mtime: 0 });
  }
}

export async function compressSession(bytes: Uint8Array) {
  if (bytes.length > maxBytes) return null;
  try {
    const data = await compress(bytes);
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
  const compressed = bytes.subarray(marker.length);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let json = '';
  const append = (value: Uint8Array) => {
    size += value.byteLength;
    if (size > maxBytes) throw Error('record too large');
    json += decoder.decode(value, { stream: true });
  };

  let gzip: DecompressionStream | undefined;
  try {
    gzip = new DecompressionStream('gzip');
  } catch {
    // Older browsers may lack the constructor or the gzip format.
  }
  if (gzip) {
    const reader = streamBytes(compressed).pipeThrough(gzip).getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        append(value);
      }
    } finally {
      await reader.cancel();
    }
  } else {
    // Gunzip emits output synchronously after each push. Limit each input
    // chunk so even a highly compressible record cannot expand all at once.
    if (compressed.length < 18) throw Error('invalid gzip');
    const gunzip = new Gunzip(append);
    const step = 512;
    for (let offset = 0; offset < compressed.length; offset += step) {
      const end = Math.min(offset + step, compressed.length);
      gunzip.push(compressed.subarray(offset, end), end === compressed.length);
    }
    // DCG1 always contains a single gzip member. Check its original size.
    const trailer = new DataView(
      compressed.buffer,
      compressed.byteOffset + compressed.length - 4,
      4,
    );
    if (size !== trailer.getUint32(0, true)) throw Error('invalid gzip size');
  }
  return json + decoder.decode();
}
