import { useCallback, useState, useEffect, useRef } from 'react';
import { TotpSetupResponse, TotpConfirmResponse } from '@terafolio/shared';
import { api } from '../../api/client';
import { t } from '../../text/ro';
import { CodeInput, Button, Banner, Spinner } from '../../ui';
import { advance, markPending } from '../auth/auth-state';
import { Entry, Form, useAction, explain, type Factor } from '../forms';
import { BackupCodesScreen } from './BackupCodesScreen';

export async function setupTotp(factor?: Factor | { authKey: string }) {
  const setup = await api.post('/auth/2fa/setup', factor ?? {}, TotpSetupResponse);
  const QRCode = await import('qrcode');
  return {
    reconfigure: !!factor,
    secret: setup.secret,
    qr: await QRCode.toDataURL(setup.otpauthUri, { margin: 4, width: 280 }),
  };
}
type TotpSetup = Awaited<ReturnType<typeof setupTotp>>;

/** Enrollment state: the secret and QR live only until the setup is confirmed. */
export function useTotpEnrollment() {
  const [setup, setSetup] = useState<TotpSetup>();
  const [codes, setCodes] = useState<string[]>();
  const confirmed = useCallback((backupCodes: string[]) => {
    setSetup(undefined);
    setCodes(backupCodes);
  }, []);
  return { setup, setSetup, codes, confirmed };
}

export function ConfirmTotp({
  setup,
  onDone,
}: {
  setup: Awaited<ReturnType<typeof setupTotp>>;
  onDone: (codes: string[]) => void;
}) {
  const action = useAction();
  const [totp, setTotp] = useState('');
  return (
    <Form
      action={action}
      submit={async () => {
        if (!setup.reconfigure) await markPending('backup', true);
        try {
          const result = await api.post('/auth/2fa/confirm', { totp }, TotpConfirmResponse);
          onDone(result.backupCodes);
        } catch (e) {
          if (!setup.reconfigure) await markPending('backup', false).catch(() => {});
          throw e;
        }
      }}
      disabled={totp.length !== 6}
    >
      <img src={setup.qr} alt={t.access.qr} width="190" height="190" className="qr" />
      <div>
        <p className="muted">{t.access.manual}</p>
        <code className="secret" data-testid="totp-secret">
          {setup.secret}
        </code>
      </div>
      <CodeInput length={6} label={t.auth.totpLabel} value={totp} onChange={setTotp} />
    </Form>
  );
}

async function finishBackup() {
  await markPending('backup', false);
  await advance();
}
export function ResumeBackup() {
  const [totp, setTotp] = useState('');
  const [codes, setCodes] = useState<string[]>();
  const action = useAction();
  return (
    <Entry step={2} optional title={t.access.backups}>
      {codes ? (
        <BackupCodesScreen codes={codes} onDone={finishBackup} />
      ) : (
        <Form
          action={action}
          submit={async () => {
            const result = await api.post(
              '/auth/2fa/backup-codes/regenerate',
              { totp },
              TotpConfirmResponse,
            );
            setCodes(result.backupCodes);
          }}
          disabled={totp.length !== 6}
        >
          <p>{t.access.secondHint}</p>
          <CodeInput length={6} label={t.auth.totpLabel} value={totp} onChange={setTotp} />
        </Form>
      )}
    </Entry>
  );
}
export function Setup2faScreen() {
  const { setup, setSetup, codes, confirmed } = useTotpEnrollment();
  const [error, setError] = useState('');
  const request = useRef<ReturnType<typeof setupTotp> | null>(null);
  useEffect(() => {
    request.current ??= setupTotp();
    void request.current.then(setSetup, (e) => setError(explain(e)));
  }, [setSetup]);
  if (codes)
    return (
      <Entry title={t.access.backups} step={2} optional>
        <BackupCodesScreen codes={codes} onDone={finishBackup} />
      </Entry>
    );
  return (
    <Entry
      title={t.onboarding.totpStepTitle}
      step={2}
      optional
      hint={t.onboarding.totpStepDescription}
    >
      {error ? (
        <>
          <Banner tone="danger">{error}</Banner>
          <Button onPress={() => window.location.reload()}>{t.common.retry}</Button>
        </>
      ) : setup ? (
        <ConfirmTotp
          setup={setup}
          onDone={(backupCodes) => {
            request.current = null;
            confirmed(backupCodes);
          }}
        />
      ) : (
        <Spinner label={t.common.loading} />
      )}
    </Entry>
  );
}
