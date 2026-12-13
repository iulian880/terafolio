import { useState } from 'react';
import { downloadBlob } from '../../lib/download';
import { Button, toast } from '../../ui';
import { t } from '../../text/ro';
import { useAction, Form } from '../forms';
export function BackupCodesScreen({
  codes,
  onDone,
}: {
  codes: string[];
  onDone: () => void | Promise<void>;
}) {
  const [exported, setExported] = useState(false);
  const [saved, setSaved] = useState(false);
  const action = useAction();
  const text = codes.join('\n');
  return (
    <Form action={action} submit={async () => onDone()} disabled={!saved || !exported}>
      <p>{t.access.backupsHint}</p>
      <div className="codes">
        {codes.map((code) => (
          <code key={code}>{code}</code>
        ))}
      </div>
      <div className="actions">
        <Button
          onPress={() => {
            downloadBlob(
              new Blob(
                [
                  t.app.name +
                    ' — ' +
                    t.access.backups +
                    '\n' +
                    t.access.backupsHint +
                    '\n\n' +
                    text,
                ],
                { type: 'text/plain;charset=utf-8' },
              ),
              'Coduri-rezerva-2FA-Dosare-clienti.txt',
            );
            setExported(true);
          }}
        >
          {t.access.backupFile}
        </Button>
        <Button
          onPress={() =>
            void action.run(async () => {
              await navigator.clipboard.writeText(text);
              setExported(true);
              toast(t.common.copied);
            })
          }
        >
          {t.common.copy}
        </Button>
      </div>
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        {t.access.saved}
      </label>
    </Form>
  );
}
