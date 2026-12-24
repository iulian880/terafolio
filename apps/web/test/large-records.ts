import { NOTE_HISTORY_LIMIT, type NoteSnapshot, uuid7 } from '@terafolio/shared';

const prose = 'Ședință de probă. Scopuri, întrebări și observații. '.repeat(400);

export function fullHistory(): NoteSnapshot[] {
  return Array.from({ length: NOTE_HISTORY_LIMIT }, (_, index) => ({
    id: uuid7(),
    savedAt: NOTE_HISTORY_LIMIT - index,
    text: (index + ' ' + prose).slice(0, 20_000),
    source: 'manual',
  }));
}

export function fullMaterials() {
  return Array.from({ length: 25 }, (_, index) => ({
    id: uuid7(),
    title: 'Fișă ' + index,
    body: (index + ' ' + prose).slice(0, 8_000),
  }));
}
