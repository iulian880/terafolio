import { expect, it } from 'vitest';
import { NOTE_HISTORY_LIMIT, type NoteSnapshot } from '@terafolio/shared';
import { mergeNoteHistory, snapshot, startsNoteEdit } from './note-history';

it('keeps bounded, deduplicated and deterministic history across devices', () => {
  let history: NoteSnapshot[] = [];
  for (let i = 0; i < 20; i++) history = snapshot(history, 'Note ' + i, 'auto');
  expect(history).toHaveLength(NOTE_HISTORY_LIMIT);
  expect(history[0]?.text).toBe('Note 19');
  const second = snapshot(history.slice(2), 'Note 18', 'manual');
  const combined = mergeNoteHistory(history, second);
  expect(combined).toEqual(mergeNoteHistory(second, history));
  expect(combined.filter((item) => item.text === 'Note 18')).toHaveLength(1);
  let large: NoteSnapshot[] = [];
  for (let i = 0; i < 12; i++)
    large = snapshot(large, 'ă'.repeat(19998) + String(i).padStart(2, '0'), 'manual');
  expect(large).toHaveLength(NOTE_HISTORY_LIMIT);
  expect(mergeNoteHistory(large, large)).toEqual(large);
  expect(large[0]?.text.endsWith('11')).toBe(true);
});

it('skips incremental typing and captures wholesale replacements, deletion or a long pause', () => {
  expect(startsNoteEdit('detaliu', 'detaliul', 500)).toBe(false);
  expect(startsNoteEdit('detaliu', 'înlocuit', 500)).toBe(true);
  expect(startsNoteEdit('detaliu', '', 500)).toBe(true);
  expect(startsNoteEdit('detaliu', 'detaliul', 60000)).toBe(true);
});
