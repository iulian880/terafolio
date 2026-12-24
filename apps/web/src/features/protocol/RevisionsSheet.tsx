import { useState } from 'react';
import type { SessionData } from '@terafolio/shared';
import { vault } from '../../local/vault';
import { fmtDate, fmtDateTime, t } from '../../text/ro';
import { Sheet, Button } from '../../ui';
import { diffText } from './text-diff';
import { formLabels } from './accpi';

const labels = {
  protocolLabel: t.protocol.numberLabel,
  date: t.protocol.meta.date,
  formClientId: t.protocol.meta.clientId,
  sessionLabel: t.protocol.meta.sessionNo,
  ...t.protocol.questions,
};
const fields = Object.keys(labels) as (keyof typeof labels)[];

export function RevisionsSheet({
  data,
  onClose,
  onRestore,
}: {
  data: SessionData;
  onClose: () => void;
  onRestore?: (previous: SessionData['revisions'][number]) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const revisions = data.revisions.toSorted((a, b) => b.savedAt - a.savedAt);
  const [selected, setSelected] = useState(revisions[0]?.id);
  const current = revisions.find((r) => r.id === selected) ?? revisions[0];
  const live = { ...data, ...formLabels(data) };
  const changes = current
    ? fields.filter((key) => current[key] !== undefined && current[key] !== live[key])
    : [];
  return (
    <Sheet
      isOpen
      title={t.revisions.title}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {current ? (
        <div className="tf-diff">
          <label>
            {t.revisions.previousVersion}
            <select
              value={current.id}
              onChange={(event) => {
                setConfirm(false);
                setSelected(event.target.value);
              }}
            >
              {revisions.map((r) => (
                <option key={r.id} value={r.id}>
                  {fmtDateTime(r.savedAt)}
                  {r.deviceId === vault.deviceId
                    ? ' · de pe acest dispozitiv'
                    : ' · de pe alt dispozitiv'}
                </option>
              ))}
            </select>
          </label>
          {changes.length === 0 ? (
            <p>{t.revisions.unchanged}</p>
          ) : (
            <p>Diferențe față de versiunea curentă</p>
          )}
          {onRestore &&
            changes.some((key) => /^q[1-5]$/.test(key)) &&
            (confirm ? (
              <>
                <p>
                  Înlocuiești cele cinci răspunsuri din protocol. Versiunea curentă va rămâne în
                  istoric.
                </p>
                <Button variant="primary" onPress={() => onRestore(current)}>
                  Confirmă restaurarea
                </Button>
              </>
            ) : (
              <Button onPress={() => setConfirm(true)}>Restaurează răspunsurile</Button>
            ))}
          {changes.map((key) => {
            const format = (s: string) => (key === 'date' ? fmtDate(s) : s);
            return (
              <section key={key}>
                <h3>{labels[key]}</h3>
                <p className="tf-diff-text">
                  {diffText(format(current[key] ?? ''), format(live[key])).map(
                    ({ kind, text }, i) =>
                      kind === 'same' ? (
                        text
                      ) : kind === 'added' ? (
                        <ins key={i}>{text}</ins>
                      ) : (
                        <del key={i}>{text}</del>
                      ),
                  )}
                </p>
              </section>
            );
          })}
        </div>
      ) : (
        t.revisions.empty
      )}
    </Sheet>
  );
}
