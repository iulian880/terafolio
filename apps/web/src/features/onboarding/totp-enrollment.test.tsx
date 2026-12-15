import { expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useTotpEnrollment } from './Setup2faScreen';

it('drops the TOTP secret and QR from state as soon as the setup is confirmed', () => {
  const { result } = renderHook(() => useTotpEnrollment());
  act(() => result.current.setSetup({ reconfigure: false, secret: 'SECRET', qr: 'data:x' }));
  expect(result.current.setup?.secret).toBe('SECRET');
  act(() => result.current.confirmed(['AAAAA-BBBBB']));
  expect(result.current.setup).toBeUndefined();
  expect(result.current.codes).toEqual(['AAAAA-BBBBB']);
});
