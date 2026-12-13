import { expect, it } from 'vitest';
import type { RecordPayload } from '@dc/shared';
import { merge3 } from './merge';

function record(note: string, stamp: string): RecordPayload<{ note: string }> {
  return {
    kind: 'profile',
    id: 'id',
    data: { note },
    fields: { note: stamp },
    conflicts: [],
    deletedHlc: null,
    createdAt: 1,
    updatedAt: 2,
  };
}
const base = record('A', '1');

it.each([
  ['remote only', 'A', 'B', '3', '2', 'B', 0],
  ['local only', 'B', 'A', '2', '3', 'B', 0],
  ['both the same', 'B', 'B', '2', '3', 'B', 0],
  ['short text', 'L', 'R', '2', '3', 'R', 0],
  ['remote newer', 'L', 'R', '2', '3', 'R', 1],
  ['local newer', 'L', 'R', '3', '2', 'L', 1],
] as const)('%s', (name, left, right, l, r, value, count) => {
  const result = merge3(
    base,
    record(left, l),
    record(right, r),
    name === 'short text' ? [] : ['note'],
    10,
  );
  expect(result.data.note).toBe(value);
  expect(result.fields.note).toBe('3');
  expect(result.conflicts).toHaveLength(count);
  if (count)
    expect(result.conflicts[0]).toEqual({
      field: 'note',
      value: l > r ? right : left,
      hlc: '2',
      detectedAt: 10,
    });
});

it('treats independent creations as concurrent and unions conflicts by field and HLC', () => {
  const a = record('A', '2');
  const b = record('B', '3');
  b.conflicts.push({ field: 'old', value: 'earlier', hlc: '1', detectedAt: 3 });
  const first = merge3(null, a, b, ['note'], 7);
  const second = merge3(null, first, a, ['note'], 8);
  expect(first.conflicts).toHaveLength(2);
  expect(second.conflicts).toEqual(first.conflicts);
});

it('only a deletion newer than the edits on the other side wins', () => {
  const deleted = { ...base, deletedHlc: '3' };
  expect(merge3(base, deleted, record('new', '4'), [], 5).deletedHlc).toBeNull();
  expect(merge3(base, record('new', '3'), deleted, [], 5).deletedHlc).toBeNull();
  expect(merge3(base, deleted, record('old', '2'), [], 5).deletedHlc).toBe('3');
});
