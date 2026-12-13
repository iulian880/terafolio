import 'fake-indexeddb/auto';
import { it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { decideRoute, unlockPassword } from './auth-state';
import { vault } from '../../local/vault';
import { api } from '../../api/client';
import { createAccountKeys } from '../../crypto/account';
import { b64u } from '@dc/shared';
import { localDb, wipeLocal } from '../../local/db';
const full = { stage: 'full', userId: 'u1' } as const;
it.each([
  ['unauthorized', true, 'u1', '/autentificare'],
  [full, true, 'u1', '/deblocare'],
  [full, false, undefined, '/deblocare?mod=parola'],
  [full, true, 'u2', '/deblocare?mod=parola'],
  ['offline', true, 'u1', '/deblocare'],
  ['offline', false, undefined, '/offline-prima-autentificare'],
] as const)('decides route for %o, pin %s', (me, hasPin, userId, route) => {
  expect(decideRoute({ online: me !== 'offline', me, local: { userId, hasPin } })).toBe(route);
});
it('password after eviction uses unlock without TOTP and restores access, lock clears sensitive DOM', async () => {
  const keys = await createAccountKeys('test-password-1234');
  const me = {
    ...keys,
    kdfSalt: b64u.encode(keys.kdfSalt),
    email: 'a@example.org',
    stage: 'full' as const,
    emailVerified: true,
    totpEnabled: true,
    recoverySet: true,
    pendingTotpReset: null,
  };
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValue({ userId: keys.userId, wrappedDekPassword: keys.wrappedDekPassword });
  await unlockPassword(me, 'test-password-1234');
  expect(post.mock.calls.map((c) => c[0])).toEqual(['/auth/unlock']);
  expect(await localDb.meta.get('lastSeq')).toBeUndefined();
  function Private() {
    const open = useSyncExternalStore(
      (cb) => vault.onLock(cb),
      () => vault.isUnlocked(),
    );
    return open ? <p>Ioana Pop</p> : null;
  }
  render(<Private />);
  expect(screen.getByText('Ioana Pop')).toBeVisible();
  await act(() => vault.lock());
  expect(screen.queryByText('Ioana Pop')).toBeNull();
  await wipeLocal();
  post.mockRestore();
});
