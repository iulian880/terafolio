import { NOTE_HISTORY_LIMIT, uuid7, type NoteSnapshot } from '@terafolio/shared';

// The transport handles oversized records. Never discard an existing version
// merely because the uncompressed text is large or contains multibyte letters.
export function mergeNoteHistory(
  a: readonly NoteSnapshot[],
  b: readonly NoteSnapshot[],
): NoteSnapshot[] {
  const versions = [...a, ...b].sort(
    (x, y) => y.savedAt - x.savedAt || (x.id === y.id ? 0 : x.id > y.id ? -1 : 1),
  );
  const result: NoteSnapshot[] = [];
  for (const entry of versions) {
    if (result.some((item) => item.id === entry.id || item.text === entry.text)) continue;
    result.push(entry);
    if (result.length === NOTE_HISTORY_LIMIT) break;
  }
  return result;
}

export function snapshot(
  history: readonly NoteSnapshot[] | undefined,
  text: string,
  source: NoteSnapshot['source'],
) {
  const previous = history ?? [];
  if (!text.trim() || previous[0]?.text === text) return [...previous];
  const savedAt = Math.max(Date.now(), (previous[0]?.savedAt ?? 0) + 1);
  return mergeNoteHistory([{ id: uuid7(), text, source, savedAt }], previous);
}

// Save the previous version at an edit boundary, never each keystroke. A full
// replacement or a large deletion (e.g. cut) warrants an immediate checkpoint.
export function startsNoteEdit(before: string, after: string, elapsed: number) {
  if (!before.trim() || before === after) return false;
  return (
    elapsed >= 60000 ||
    (before.length >= 4 &&
      after.length > 1 &&
      before[0] !== after[0] &&
      before.at(-1) !== after.at(-1) &&
      !after.includes(before)) ||
    (before.length >= 12 &&
      (after.length < before.length / 2 ||
        (Math.abs(after.length - before.length) > 24 && !after.includes(before)))) ||
    (!after.trim() && before.trim().length > 1)
  );
}
