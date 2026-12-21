import { useState } from 'react';
import { Link } from 'react-router';
import type { ClientData } from '@dc/shared';
import type { ClientRecord, SessionRecord } from '../../local/entities';
import { AutoGrowTextarea, Icon } from '../../ui';

export function Briefing({
  client,
  sessions,
  save,
  today,
}: {
  client: ClientRecord;
  sessions: readonly SessionRecord[];
  save: (patch: Partial<ClientData>) => void;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const data = client.data;
  const ordered = open
    ? [...sessions].sort(
        (a, b) => b.data.date.localeCompare(a.data.date) || b.data.sessionNo - a.data.sessionNo,
      )
    : [];
  const last = ordered.find((s) => s.data.status === 'finalizata' && s.data.date <= today);
  const draft = ordered.find((s) => s.data.status === 'in_lucru');
  const parts = [
    ['La ultima ședință', last?.data.q5.trim() || last?.data.q3.trim()],
    ['De urmărit', data.planFollowUp.trim()],
    ['Obiective', data.planGoals.trim() || data.reason.trim()],
  ];
  return (
    <details className="session-brief" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <Icon name="bookmark" />
        Pregătirea ședinței
        <Icon name="chevronRight" />
      </summary>
      {open && (
        <div>
          {draft && (
            <Link to={'/protocoale/' + draft.id}>Continuă ședința {draft.data.sessionNo}</Link>
          )}
          {parts.map(([label, value]) =>
            value ? (
              <div key={label}>
                <strong>{label}</strong>
                <p>{value}</p>
              </div>
            ) : null,
          )}
          {last && (
            <Link to={'/protocoale/' + last.id}>
              Protocolul din {last.data.date.split('-').reverse().join('.')}
            </Link>
          )}
          {!last && !data.planGoals && !data.reason && !data.planFollowUp && (
            <p>După prima ședință vei găsi aici concluziile și obiectivele din plan.</p>
          )}
          <AutoGrowTextarea
            label="Observații din dosar"
            value={data.notes}
            onChange={(notes) => save({ notes })}
            maxLength={20000}
          />
        </div>
      )}
    </details>
  );
}
