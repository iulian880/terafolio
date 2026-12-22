import { useState } from 'react';
import { downloadBlob } from '../../lib/download';
import { Button } from '../../ui';
import { t, fmtDate } from '../../text/ro';
import { useAction, Form } from '../forms';
export function RecoveryKitScreen({
  email,
  display,
  emailed,
  onDone,
}: {
  email: string;
  display: string;
  emailed: boolean;
  onDone: () => void | Promise<void>;
}) {
  const [saved, setSaved] = useState(false),
    [downloaded, setDownloaded] = useState(false);
  const action = useAction();
  async function download() {
    const { buildRecoveryKitPdf } = await import('../../pdf/recovery-kit-pdf');
    const createdAt = new Date();
    const pdf = await buildRecoveryKitPdf({ email, display, createdAt });
    downloadBlob(
      pdf,
      'Kit-recuperare-Terafolio-' + fmtDate(createdAt).split('.').reverse().join('-') + '.pdf',
    );
    setDownloaded(true);
  }
  return (
    <Form action={action} submit={async () => onDone()} disabled={!saved || !downloaded}>
      <p>{emailed ? t.access.kitSent : t.access.kitNotSent}</p>
      <code className="secret">{display}</code>
      <p className="muted">{t.kit.warning}</p>
      <Button isDisabled={action.busy} onPress={() => void action.run(download)}>
        {t.access.getKit}
      </Button>
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        {t.access.savedKit}
      </label>
    </Form>
  );
}
