import { afterEach, beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => vi.resetModules());
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

// What a browser saved before 2026-12-24, and the module that reads it on the first start after.
it.each([
  ['dc-a-avut-cont', 'terafolio-a-avut-cont', '1', () => import('./had-account')],
  [
    'dc.library.view',
    'terafolio.library.view',
    'lista',
    () => import('../features/library/library-utils'),
  ],
  [
    'dc.calendar.view',
    'terafolio.calendar.view',
    'luna',
    () => import('../features/calendar/calendar-utils'),
  ],
  ['dc.sidebar', 'terafolio.sidebar', 'true', () => import('../shell/AppShell')],
])('keeps the setting saved as %s', async (from, to, value, load) => {
  localStorage.setItem(from, value);
  await load();
  expect({ ...localStorage }).toEqual({ [to]: value });
});

it('keeps names hidden across the update', async () => {
  sessionStorage.setItem('dc.hide-names', 'yes');
  const { useNamesHidden } = await import('../shell/discretion');
  expect(useNamesHidden.getState()).toBe(true);
  expect({ ...sessionStorage }).toEqual({ 'terafolio.hide-names': 'yes' });
});

it('never replaces a newer choice, and works without storage', async () => {
  localStorage.setItem('dc.library.view', 'raft');
  localStorage.setItem('terafolio.library.view', 'lista');
  const { readStoredLibraryViewMode } = await import('../features/library/library-utils');
  expect(readStoredLibraryViewMode()).toBe('lista');
  expect(localStorage.getItem('dc.library.view')).toBeNull();

  vi.resetModules();
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  const { hadAccountHere } = await import('./had-account');
  expect(hadAccountHere()).toBe(false);
});
