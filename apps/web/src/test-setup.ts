import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// The monorepo runs every package's suite in parallel (Argon2, PDF, IndexedDB), so the default
// 1 s wait of findBy*/waitFor is too short under load and makes UI tests flaky.
configure({ asyncUtilTimeout: 3000 });

// Under jsdom the test realm's typed-array constructors differ from Node's intrinsics, while
// fake-indexeddb clones with Node's structuredClone. Dexie's deepClone (used by update())
// then fails to recognise those foreign typed arrays and persists them as plain objects.
// A browser has a single realm, so rebuild cloned binary data in the test realm.
const nativeClone = globalThis.structuredClone;
const realm = globalThis as unknown as Record<string, unknown>;
function toRealm(value: unknown, seen: WeakMap<object, unknown>): unknown {
  if (!value || typeof value !== 'object') return value;
  const known = seen.get(value);
  if (known) return known;
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
    const Ctor = realm[value.constructor.name] as
      (new (buffer: ArrayBuffer, offset: number, length: number) => unknown) | undefined;
    if (!Ctor || value instanceof (Ctor as unknown as typeof Uint8Array)) return value;
    const bytes = new Uint8Array(value.byteLength);
    bytes.set(new Uint8Array(value.buffer as ArrayBuffer, value.byteOffset, value.byteLength));
    const length = value.byteLength / (value as Uint8Array).BYTES_PER_ELEMENT;
    const copy = new Ctor(bytes.buffer, 0, length);
    seen.set(value, copy);
    return copy;
  }
  if (Array.isArray(value)) {
    seen.set(value, value);
    value.forEach((item, i) => (value[i] = toRealm(item, seen)));
    return value;
  }
  if (Object.getPrototypeOf(value) === Object.prototype) {
    seen.set(value, value);
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) record[key] = toRealm(record[key], seen);
  }
  return value;
}
globalThis.structuredClone = ((value: unknown, options?: StructuredSerializeOptions) =>
  toRealm(nativeClone(value, options), new WeakMap())) as typeof structuredClone;

afterEach(() => {
  cleanup();
});
