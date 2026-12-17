import { useState } from 'react';
import type { SessionData } from '@dc/shared';
import { fmtDate, fmtDateTime, t } from '../../text/ro';
import { Sheet } from '../../ui';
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

export function RevisionsSheet({ data, onClose }: { data: SessionData; onClose: () => void }) {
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
        <div className="dc-diff">
          <label>
            {t.revisions.previousVersion}
            <select value={current.id} onChange={(event) => setSelected(event.target.value)}>
              {revisions.map((r) => (
                <option key={r.id} value={r.id}>
                  {t.revisions.savedAt(fmtDateTime(r.savedAt))} · {r.deviceId}
                </option>
              ))}
            </select>
          </label>
          <p>Dispozitiv · {current.deviceId}</p>
          {changes.length === 0 ? (
            <p>{t.revisions.unchanged}</p>
          ) : (
            <p>Diferențe față de versiunea curentă</p>
          )}
          {changes.map((key) => {
            const format = (s: string) => (key === 'date' ? fmtDate(s) : s);
            return (
              <section key={key}>
                <h3>{labels[key]}</h3>
                <p className="dc-diff-text">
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
