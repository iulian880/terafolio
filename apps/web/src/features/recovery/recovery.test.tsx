import 'fake-indexeddb/auto';
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import {
  aadWrap,
  b64u,
  DeviceResetCompleteBody,
  KDF_DEFAULT,
  LEGAL_VERSION,
  PasswordChangeBody,
  RecoveryCompleteBody,
  type MeResponse,
} from '@terafolio/shared';
import { newRecoveryBundle } from '../../crypto/account';
import * as dek from '../../crypto/dek';
import { parseRecoveryCode, recoveryKek } from '../../crypto/recovery';
import { wipeLocal, localDb } from '../../local/db';
import { vault } from '../../local/vault';
import { setPin, unlockWithPin } from '../../local/pin';
import { t } from '../../text/ro';
import * as authState from '../auth/auth-state';
import { checkpoint, useSession } from '../auth/auth-state';
import { GenerateKit } from '../onboarding/KitStep';
import { SecurityScreen } from '../settings/SecurityScreen';
import { ForgotPasswordScreen } from './ForgotPasswordScreen';
import { Lost2faScreen } from './Lost2faScreen';
import { PendingTotpResetBanner } from './PendingTotpResetBanner';

vi.mock('../../lib/download', () => ({ downloadBlob: vi.fn() }));
vi.mock('../../pdf/recovery-kit-pdf', () => ({ buildRecoveryKitPdf: async () => new Blob() }));
vi.mock('qrcode', () => ({ toDataURL: async () => 'data:image/png;base64,QQ==' }));

const me: MeResponse = {
  userId: crypto.randomUUID(),
  stage: 'full',
  email: 'a@example.org',
  emailVerified: true,
  totpEnabled: true,
  recoverySet: true,
  pendingTotpReset: null,
  termsVersion: LEGAL_VERSION,
  kdfSalt: b64u.encode(new Uint8Array(16)),
  kdfParams: KDF_DEFAULT,
};
const effectiveAt = '2026-12-20T08:30:00Z';
const backupCodes = Array.from({ length: 10 }, (_, i) => '12345-ABCD' + i);
const requests: { path: string; body: string }[] = [];
const bodies = (path: string) =>
  requests.filter((r) => r.path === '/api/auth/' + path).map((r) => r.body);
const firstBody = (path: string) => bodies(path)[0] ?? '';
const shownCode = async () => {
  await screen.findByText(t.access.getKit);
  return document.querySelector('code.secret')?.textContent ?? '';
};
let raw: Uint8Array;
let bundle: Awaited<ReturnType<typeof newRecoveryBundle>>;
let failures: number;
let completeRejections: number;
beforeEach(async () => {
  requests.length = 0;
  failures = 0;
  completeRejections = 0;
  raw = dek.generateDek();
  bundle = await newRecoveryBundle(me.userId, raw);
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    requests.push({ path, body: String(init.body) });
    switch (path) {
      case '/api/auth/recovery/start':
        return Response.json({
          userId: me.userId,
          recoverySalt: b64u.encode(bundle.recoverySalt),
          wrappedDekRecovery: bundle.wrappedDekRecovery,
        });
      case '/api/auth/recovery/complete':
        if (failures-- > 0) throw new TypeError();
        if (completeRejections-- > 0)
          return Response.json({ error: 'invalid_code' }, { status: 400 });
        return Response.json({ userId: me.userId, stage: 'full' });
      case '/api/auth/2fa/lost/confirm':
        return Response.json({ effectiveAt });
      case '/api/auth/2fa/setup':
        return Response.json({ secret: 'SECRET', otpauthUri: 'otpauth://totp/test' });
      case '/api/auth/2fa/confirm':
      case '/api/auth/2fa/backup-codes/regenerate':
        return Response.json({ backupCodes });
      case '/api/auth/me':
        return Response.json(me);
      default:
        return new Response(null, { status: 204 });
    }
  });
});
afterEach(async () => {
  cleanup();
  await vault.lock();
  await wipeLocal();
  useSession.setState({ me: null, route: '' });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
function field(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
function digits(label: string, value: string) {
  field(t.codeInput.digitAriaLabel(label, 1, value.length), value);
}
async function press(name: string | RegExp) {
  await userEvent.click(screen.getByRole('button', { name }));
}
/** Ledger rows announce label, hint and state; match on the leading label. */
const row = (label: string) => new RegExp('^' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
async function requestCode() {
  field(t.auth.emailLabel, 'A@EXAMPLE.ORG');
  await press(t.recovery.sendEmailCode);
  await screen.findByText(t.recovery.emailCodeLabel);
  digits(t.recovery.emailCodeLabel, '12345678');
}
async function start(code = bundle.display) {
  const view = render(
    <MemoryRouter>
      <ForgotPasswordScreen />
    </MemoryRouter>,
  );
  await requestCode();
  field(t.recovery.codeLabel, code);
  digits(t.auth.totpLabel, '123456');
  await press(t.common.continue);
  return view;
}
async function newPassword(label: string) {
  await screen.findByLabelText(t.auth.newPasswordLabel);
  field(t.auth.newPasswordLabel, 'test-password-123');
  field(t.auth.confirmPasswordLabel, 'test-password-123');
  await press(label);
}
async function settings(initialPin?: string) {
  await vault.unlock({ userId: me.userId, dekRaw: raw });
  if (initialPin) await setPin(initialPin);
  useSession.setState({ me });
  render(
    <MemoryRouter>
      <SecurityScreen />
    </MemoryRouter>,
  );
}
it('wrong recovery code never calls complete and can be corrected without consuming another TOTP', async () => {
  await start((await newRecoveryBundle(me.userId, raw)).display);
  expect(await screen.findByRole('alert')).toHaveTextContent('Cod de recuperare greșit.');
  expect(bodies('recovery/complete')).toHaveLength(0);
  field(t.recovery.codeLabel, bundle.display);
  await press(t.common.continue);
  await screen.findByLabelText(t.auth.newPasswordLabel);
  expect(bodies('recovery/start').map((s) => JSON.parse(s))).toEqual([
    { email: me.email, code: '12345678', totp: '123456' },
  ]);
});
it('retries complete with the same body, requestId and recovery key', async () => {
  failures = 1;
  await start();
  await newPassword(t.recovery.submit);
  await screen.findByText(t.access.getKit);
  const [first, second] = bodies('recovery/complete');
  expect(first).toBe(second);
  const body = RecoveryCompleteBody.parse(JSON.parse(first ?? ''));
  expect(body.dekProof).toBe(b64u.encode(await dek.dekProof(raw)));
  const kek = await recoveryKek(
    parseRecoveryCode(await shownCode()),
    b64u.decode(body.newRecoverySalt),
  );
  expect(
    await dek.unwrapDek(kek, body.newWrappedDekRecovery, aadWrap(me.userId, 'recovery')),
  ).toEqual(raw);
});
it('recovery keeps the new code away from the server unless the box is ticked', async () => {
  await start();
  await screen.findByLabelText(t.auth.newPasswordLabel);
  expect(screen.getByRole('checkbox', { name: t.access.emailCode })).not.toBeChecked();
  expect(screen.getByText(t.access.emailCodeRisk)).toBeVisible();
  await newPassword(t.recovery.submit);
  const code = await shownCode();
  expect(parseRecoveryCode(code)).toHaveLength(20);
  expect(screen.getByText(t.access.kitNotSent)).toBeVisible();
  expect(requests.map((r) => r.body).join('\n')).not.toContain(code);
  expect(JSON.parse(firstBody('recovery/complete'))).not.toHaveProperty('newRecoveryCode');
});
it('recovery sends the new code for the email when the box is ticked', async () => {
  await start();
  await userEvent.click(await screen.findByRole('checkbox', { name: t.access.emailCode }));
  await newPassword(t.recovery.submit);
  const code = await shownCode();
  expect(screen.getByText(t.access.kitSent)).toBeVisible();
  expect(JSON.parse(firstBody('recovery/complete'))).toMatchObject({ newRecoveryCode: code });
});
it.each([
  ['new kit', '/api/recovery-code/rotate'],
  ['recovery', '/api/auth/recovery/complete'],
])('the email choice cannot change while the code is being saved: %s', async (screenName, path) => {
  const answer = globalThis.fetch;
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url === path) await held;
    return answer(url, init);
  });
  // Derivation is slow on a phone, so the choice must lock before the request leaves.
  const derive = vi.spyOn(dek, 'dekProof');
  if (screenName === 'new kit') {
    await vault.unlock({ userId: me.userId, dekRaw: raw });
    render(<GenerateKit email={me.email} onDone={vi.fn()} />);
    await press(t.access.newKit);
  } else {
    derive.mockImplementationOnce(async () => {
      await held;
      return new Uint8Array(32);
    });
    await start();
    await newPassword(t.recovery.submit);
  }
  const box = screen.getByRole('checkbox', { name: t.access.emailCode });
  expect(box).toBeDisabled();
  await userEvent.click(box);
  release();
  await shownCode();
  expect(screen.getByText(t.access.kitNotSent)).toBeVisible();
});
it.each([false, true])('a new kit is emailed only on request (%s)', async (ticked) => {
  await vault.unlock({ userId: me.userId, dekRaw: raw });
  render(<GenerateKit email={me.email} onDone={vi.fn()} />);
  const box = screen.getByRole('checkbox', { name: t.access.emailCode });
  expect(box).not.toBeChecked();
  expect(screen.getByText(t.access.emailCodeRisk)).toBeVisible();
  if (ticked) await userEvent.click(box);
  await press(t.access.newKit);
  const code = await shownCode();
  const [body] = requests.filter((r) => r.path === '/api/recovery-code/rotate');
  expect(body?.body.includes(code)).toBe(ticked);
  expect('recoveryCode' in JSON.parse(body?.body ?? '{}')).toBe(ticked);
  expect(screen.getByText(ticked ? t.access.kitSent : t.access.kitNotSent)).toBeVisible();
});
it('caps automatic retries at three and manual retry reuses the pending body', async () => {
  failures = 4;
  await start();
  await newPassword(t.recovery.submit);
  await screen.findByText(t.errors.network);
  expect(bodies('recovery/complete')).toHaveLength(4);
  await press(t.common.retry);
  await screen.findByText(t.access.getKit);
  expect(new Set(bodies('recovery/complete')).size).toBe(1);
});
it('a permanent 4xx from complete drops the pending body so the next attempt is a fresh request', async () => {
  completeRejections = 1;
  await start();
  await newPassword(t.recovery.submit);
  await screen.findByText(t.errors.invalid_code);
  expect(screen.queryByText(t.security.retryHint)).toBeNull();
  await newPassword(t.recovery.submit);
  await screen.findByText(t.access.getKit);
  const [first, second] = bodies('recovery/complete').map((b) =>
    RecoveryCompleteBody.parse(JSON.parse(b)),
  );
  expect(first?.requestId).not.toBe(second?.requestId);
});
it('requires kit download and checkbox before unlocking the recovered account and requesting a PIN', async () => {
  await start();
  await newPassword(t.recovery.submit);
  await screen.findByText(t.access.getKit);
  const go = screen.getByRole('button', { name: t.common.continue });
  expect(go).toBeDisabled();
  await userEvent.click(screen.getByRole('checkbox'));
  expect(go).toBeDisabled();
  expect(vault.isUnlocked()).toBe(false);
  // The session is already this account's, also if the person leaves now.
  await waitFor(async () =>
    expect((await localDb.meta.get('sessionUserId'))?.value).toBe(me.userId),
  );
  await press(t.access.getKit);
  await waitFor(() => expect(go).toBeEnabled());
  await press(t.common.continue);
  await waitFor(() => expect(useSession.getState().route).toBe('/inregistrare/pin'));
  expect(await vault.dekProof()).toEqual(await dek.dekProof(raw));
});
it('retrying the kit step after a failed vault open still unlocks with the real DEK', async () => {
  const real = authState.openVault;
  vi.spyOn(authState, 'openVault').mockImplementationOnce(async (_u, _e, dekRaw) => {
    dekRaw.fill(0);
    throw Error('expired');
  });
  await start();
  await newPassword(t.recovery.submit);
  await screen.findByText(t.access.getKit);
  await userEvent.click(screen.getByRole('checkbox'));
  await press(t.access.getKit);
  const go = screen.getByRole('button', { name: t.common.continue });
  await waitFor(() => expect(go).toBeEnabled());
  await press(t.common.continue);
  await screen.findByRole('alert');
  expect(vault.isUnlocked()).toBe(false);
  vi.mocked(authState.openVault).mockImplementation(real);
  await press(t.common.continue);
  await waitFor(() => expect(useSession.getState().route).toBe('/inregistrare/pin'));
  expect(await vault.dekProof()).toEqual(await dek.dekProof(raw));
});
it('a lock during recovery clears the secrets and restarts the flow with an explanation', async () => {
  await start();
  await newPassword(t.recovery.submit);
  const code = await shownCode();
  expect(code).not.toBe('');
  await act(() => vault.lock());
  expect(await screen.findByText(t.security.interrupted)).toBeVisible();
  expect(screen.getByLabelText(t.auth.emailLabel)).toBeVisible();
  expect(screen.queryByText(code)).toBeNull();
});
it.each(['unmount', 'lock'])('clears the pending DEK on %s', async (action) => {
  const spy = vi.spyOn(dek, 'unwrapDek');
  const view = await start();
  await screen.findByLabelText(t.auth.newPasswordLabel);
  const pending = await spy.mock.results[0]?.value;
  expect(pending).toEqual(raw);
  if (action === 'lock') await act(() => vault.lock());
  else view.unmount();
  expect(pending).toEqual(new Uint8Array(32));
});
it('device reset never asks for the old password and proves ownership without R', async () => {
  await settings();
  await press(row(t.security.resetDevice));
  expect(screen.queryByLabelText('Parolă curentă')).toBeNull();
  await press(t.recovery.sendEmailCode);
  expect(bodies('device-reset/request')).toHaveLength(1);
  digits(t.recovery.emailCodeLabel, '12345678');
  await press(t.common.continue);
  expect(screen.queryByLabelText('Parolă curentă')).toBeNull();
  await newPassword(t.recovery.submit);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const body = DeviceResetCompleteBody.strict().parse(
    JSON.parse(firstBody('device-reset/complete')),
  );
  expect(body.code).toBe('12345678');
  expect(body.dekProof).toBe(b64u.encode(await dek.dekProof(raw)));
});
it('changes password with the current authentication key and a proof', async () => {
  await settings();
  await press(row(t.settings.changePassword));
  field('Parolă curentă', 'other-password-456');
  await newPassword(t.common.save);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3000 });
  const body = PasswordChangeBody.parse(JSON.parse(firstBody('password/change')));
  expect(body.currentAuthKey).not.toBe(body.newAuthKey);
  expect(body.dekProof).toBe(b64u.encode(await dek.dekProof(raw)));
});
it('verifies the old PIN locally before replacing it without locking the vault', async () => {
  await settings('9999');
  await unlockWithPin('9999', Date.now(), me.userId, true);
  await press(row(t.settings.changePin));
  field('PIN curent', '1111');
  field(t.lock.pinLabel, '2222');
  field(t.access.pinAgain, '2222');
  await press(t.common.save);
  await screen.findByRole('alert');
  field('PIN curent', '9999');
  await press(t.common.save);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(await unlockWithPin('2222', Date.now(), me.userId, true)).toEqual({ status: 'ok' });
  // Only the Security screen's own reads (sessions, audit) may reach the server; the PIN change never does.
  const panelReads = new Set(['/api/auth/sessions', '/api/audit']);
  expect(requests.filter((r) => !panelReads.has(r.path))).toEqual([]);
  expect(vault.isUnlocked()).toBe(true);
});
it('confirms lost 2FA with email code and displays the effective time in Bucharest', async () => {
  render(
    <MemoryRouter>
      <Lost2faScreen />
    </MemoryRouter>,
  );
  await requestCode();
  await press(t.common.confirm);
  expect(await screen.findByText(/20\.12\.2026, 10:30/)).toBeVisible();
  expect(screen.getByText(/7 zile/)).toBeVisible();
  expect(bodies('2fa/lost/request')).toHaveLength(1);
  expect(JSON.parse(firstBody('2fa/lost/confirm'))).toEqual({ email: me.email, code: '12345678' });
});
it('pending TOTP reset banner cancels via API and refreshes the session', async () => {
  useSession.setState({ me: { ...me, pendingTotpReset: { effectiveAt } } });
  render(<PendingTotpResetBanner />);
  expect(screen.getByText(/20\.12\.2026, 10:30/)).toBeVisible();
  await press('Anulează');
  await waitFor(() => expect(screen.queryByText('Anulează')).toBeNull());
  expect(bodies('2fa/lost/cancel')).toHaveLength(1);
  expect(useSession.getState().me?.pendingTotpReset).toBeNull();
});
it('reconfigures 2FA using a backup code and confirms the new secret before showing codes', async () => {
  await settings();
  await press(row(t.settings.resetTotp));
  await press(t.access.backup);
  field(t.access.backupLabel, '12345-67890');
  await press(t.common.continue);
  await screen.findByText('SECRET');
  expect(JSON.parse(firstBody('2fa/setup'))).toEqual({ backupCode: '12345-67890' });
  digits(t.auth.totpLabel, '123456');
  await press(t.common.continue);
  await screen.findByText(backupCodes[0] ?? '');
  expect(bodies('2fa/confirm')).toHaveLength(1);
});
it('regenerates backup codes with a TOTP', async () => {
  await settings();
  await press(row(t.security.backups));
  digits(t.auth.totpLabel, '123456');
  await press(t.common.continue);
  await screen.findByText(backupCodes[0] ?? '');
  expect(bodies('2fa/backup-codes/regenerate')).toHaveLength(1);
});
it('handles recovery/complete returning stage onboarding (after 7-day 2FA reset) and routes to 2FA setup', async () => {
  const onboardingMe: MeResponse = { ...me, stage: 'onboarding', totpEnabled: false };
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    requests.push({ path, body: String(init.body) });
    switch (path) {
      case '/api/auth/recovery/start':
        return Response.json({
          userId: me.userId,
          recoverySalt: b64u.encode(bundle.recoverySalt),
          wrappedDekRecovery: bundle.wrappedDekRecovery,
        });
      case '/api/auth/recovery/complete':
        return Response.json({ userId: me.userId, stage: 'onboarding' });
      case '/api/auth/me':
        return Response.json(onboardingMe);
      default:
        return new Response(null, { status: 204 });
    }
  });
  await start();
  await newPassword(t.recovery.submit);
  await screen.findByText(t.access.getKit);
  await userEvent.click(screen.getByRole('checkbox'));
  await press(t.access.getKit);
  const go = screen.getByRole('button', { name: t.common.continue });
  await waitFor(() => expect(go).toBeEnabled());
  await press(t.common.continue);
  await waitFor(() => expect(useSession.getState().route).toBe('/inregistrare/2fa'));
  expect(vault.isUnlocked()).toBe(true);
});
it('rolls back kit-pending checkpoint when recovery-code/rotate fails', async () => {
  await vault.unlock({ userId: me.userId, dekRaw: raw });
  vi.stubGlobal(
    'fetch',
    async () => new Response(JSON.stringify({ error: 'internal' }), { status: 500 }),
  );
  render(<GenerateKit email={me.email} onDone={vi.fn()} />);
  await press(t.access.newKit);
  await screen.findByRole('alert');
  expect(await localDb.meta.get(checkpoint('kit', me.userId))).toBeUndefined();
});
it('locks SecurityScreen sheet dismissal while newly generated backup codes or recovery kit await confirmation', async () => {
  const user = userEvent.setup();
  await settings();

  // 1. RegenerateBackupCodesSheet
  await press(row(t.security.backups));
  expect(screen.getByRole('button', { name: t.common.close })).toBeVisible();
  digits(t.auth.totpLabel, '123456');
  await press(t.common.continue);
  await screen.findByText(backupCodes[0] ?? '');
  // The sheet locks from an effect after the codes render; wait for that commit.
  await waitFor(() => expect(screen.queryByRole('button', { name: t.common.close })).toBeNull());
  await user.keyboard('{Escape}');
  await user.click(document.body);
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  await press(t.access.backupFile);
  await user.click(screen.getByRole('checkbox'));
  await press(t.common.continue);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  // 2. RegenerateRecoveryCodeSheet
  await press(row(t.security.rotate));
  expect(screen.getByRole('button', { name: t.common.close })).toBeVisible();
  await press(t.access.newKit);
  await screen.findByText(t.access.getKit);
  // The sheet locks from an effect after the codes render; wait for that commit.
  await waitFor(() => expect(screen.queryByRole('button', { name: t.common.close })).toBeNull());
  await user.keyboard('{Escape}');
  await user.click(document.body);
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  await press(t.access.getKit);
  await user.click(screen.getByRole('checkbox'));
  await press(t.common.continue);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
