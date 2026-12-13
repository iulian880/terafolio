export type DiffPart = { kind: 'same' | 'added' | 'removed'; text: string };
const limit = 600;
const words = (s: string) => s.match(/[\p{L}\p{M}\p{N}]+|\s+|[^\s\p{L}\p{M}\p{N}]+/gu) ?? [];
const lines = (s: string) => s.match(/[^\n]*\n|[^\n]+$/g) ?? [];

export function diffText(before: string, after: string): DiffPart[] {
  if (before === after) return before ? [{ kind: 'same', text: before }] : [];
  let a = words(before),
    b = words(after);
  if (Math.max(a.length, b.length) > limit) {
    a = lines(before);
    b = lines(after);
  }
  const parts: DiffPart[] = [];
  function append(kind: DiffPart['kind'], text: string) {
    if (!text) return;
    const prev = parts.at(-1);
    if (prev?.kind === kind) prev.text += text;
    else parts.push({ kind, text });
  }
  // Even the line diff must stay bounded for thousands of short lines.
  if (Math.max(a.length, b.length) > limit) {
    let start = 0,
      end = 0;
    const length = Math.min(a.length, b.length);
    while (start < length && a[start] === b[start]) start++;
    while (end < length - start && a.at(-1 - end) === b.at(-1 - end)) end++;
    append('same', a.slice(0, start).join(''));
    append('removed', a.slice(start, a.length - end).join(''));
    append('added', b.slice(start, b.length - end).join(''));
    append('same', a.slice(a.length - end).join(''));
    return parts;
  }
  // Longest common subsequence of suffixes, including whitespace tokens.
  const width = b.length + 1;
  const lengths = new Uint16Array((a.length + 1) * width);
  const at = (i: number, j: number) => lengths[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lengths[i * width + j] =
        a[i] === b[j] ? 1 + at(i + 1, j + 1) : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  let i = 0,
    j = 0;
  while (i < a.length || j < b.length) {
    if (a[i] === b[j]) {
      append('same', a[i++] ?? '');
      j++;
    } else if (j === b.length || (i < a.length && at(i + 1, j) >= at(i, j + 1))) {
      append('removed', a[i++] ?? '');
    } else append('added', b[j++] ?? '');
  }
  return parts;
}
