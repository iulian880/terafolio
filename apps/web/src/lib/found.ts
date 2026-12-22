import { useLocation } from 'react-router';

/**
 * Where a search result sits in a long text. It travels in the history of the browser, which may
 * write it to disk, so it says where to look and never what was searched or found.
 */
export interface Found {
  field: string;
  start: number;
  end: number;
  /** Length of the text when it was found. After an edit the place no longer holds. */
  length: number;
}

const isPlace = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0;

function parse(state: unknown): Found | undefined {
  const find = (state as { find?: Partial<Found> | null } | null)?.find;
  return find &&
    typeof find.field === 'string' &&
    [find.start, find.end, find.length].every(isPlace)
    ? (find as Found)
    : undefined;
}

export function useFound() {
  const { state, key } = useLocation();
  const found = parse(state);
  return {
    found,
    /** Changes with every opened result, also when the same screen stays on. */
    key,
    mark: (field: string, value: string) =>
      found?.field === field && found.length === value.length ? found : undefined,
  };
}
