import { afterEach, expect, it, vi } from 'vitest';
import { HAD_ACCOUNT_KEY, forgetHadAccount, hadAccountHere, markHadAccount } from './had-account';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it('remembers that this device had an account until it is forgotten', () => {
  expect(hadAccountHere()).toBe(false);
  markHadAccount();
  expect(localStorage.getItem(HAD_ACCOUNT_KEY)).toBe('1');
  expect(hadAccountHere()).toBe(true);
  forgetHadAccount();
  expect(hadAccountHere()).toBe(false);
});

it('treats unusable storage as a device that never had an account', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  expect(hadAccountHere()).toBe(false);
  expect(() => markHadAccount()).not.toThrow();
  expect(() => forgetHadAccount()).not.toThrow();
});
