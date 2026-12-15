import { expect, it } from 'vitest';
import { backupPasswordStrength } from './backup-password';

it('grades the backup password by length and character variety', () => {
  expect(backupPasswordStrength('')).toBe('slaba');
  expect(backupPasswordStrength('scurta')).toBe('slaba');
  expect(backupPasswordStrength('parolacuzece')).toBe('acceptabila');
  expect(backupPasswordStrength('Parolacuzece')).toBe('acceptabila');
  expect(backupPasswordStrength('Parola-cu-7')).toBe('buna');
  expect(backupPasswordStrength('Cal-Verde-Pe-Deal-7')).toBe('buna');
  expect(backupPasswordStrength('aaaaaaaaaaaaaaaa')).toBe('buna');
});
