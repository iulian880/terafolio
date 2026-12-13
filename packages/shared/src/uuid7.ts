const MAX_UNIX_TS_MS = 0xffffffffffff;
const MAX_COUNTER_12BIT = 0x0fff;

let lastMs = -1;
let lastCounter = 0;

function toHexByte(byte: number): string {
  return byte.toString(16).padStart(2, '0');
}

/**
 * Generates an RFC 9562 Section 5.7 UUID v7 string with a monotonic 12-bit
 * sub-millisecond counter (Section 6.2 Method 1) so repeated calls within the
 * same millisecond (or on clock regression) remain strictly lexicographically increasing.
 */
export function uuid7(nowMs?: number): string {
  const ms = nowMs === undefined ? Date.now() : Math.trunc(nowMs);
  if (!Number.isFinite(ms) || ms < 0 || ms > MAX_UNIX_TS_MS) {
    throw new RangeError('Timestamp-ul UUID v7 trebuie să fie un întreg valid pe 48 de biți');
  }

  const randBytes = new Uint8Array(10);
  crypto.getRandomValues(randBytes);

  if (ms > lastMs) {
    lastMs = ms;
    // RFC 9562 Section 6.2 Method 1: clear MSB of the 12-bit counter on new ms
    // to guarantee at least 2048 monotonic increments before timestamp carry.
    lastCounter = (((randBytes[0] ?? 0) & 0x07) << 8) | (randBytes[1] ?? 0);
  } else {
    lastCounter += 1;
    if (lastCounter > MAX_COUNTER_12BIT) {
      lastCounter = 0;
      lastMs += 1;
      if (lastMs > MAX_UNIX_TS_MS) {
        throw new RangeError('Depășire de timestamp pe 48 de biți pentru UUID v7');
      }
    }
  }

  const bytes = new Uint8Array(16);
  const ts = BigInt(lastMs);
  bytes[0] = Number((ts >> 40n) & 0xffn);
  bytes[1] = Number((ts >> 32n) & 0xffn);
  bytes[2] = Number((ts >> 24n) & 0xffn);
  bytes[3] = Number((ts >> 16n) & 0xffn);
  bytes[4] = Number((ts >> 8n) & 0xffn);
  bytes[5] = Number(ts & 0xffn);

  // Version 7 (0111) + 12-bit monotonic counter (rand_a)
  bytes[6] = 0x70 | ((lastCounter >> 8) & 0x0f);
  bytes[7] = lastCounter & 0xff;

  // RFC 9562 variant (10xx) + 62 random bits (rand_b)
  bytes[8] = 0x80 | ((randBytes[2] ?? 0) & 0x3f);
  bytes[9] = randBytes[3] ?? 0;
  bytes[10] = randBytes[4] ?? 0;
  bytes[11] = randBytes[5] ?? 0;
  bytes[12] = randBytes[6] ?? 0;
  bytes[13] = randBytes[7] ?? 0;
  bytes[14] = randBytes[8] ?? 0;
  bytes[15] = randBytes[9] ?? 0;

  let hex = '';
  for (const byte of bytes) {
    hex += toHexByte(byte);
  }

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
