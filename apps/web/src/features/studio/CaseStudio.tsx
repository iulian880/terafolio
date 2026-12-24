import { useState } from 'react';
import { Link } from 'react-router';
import type { ClientData } from '@terafolio/shared';
import {
  type ClientRecord,
  type SessionRecord,
  selectScalesForClient,
  useEntities,
} from '../../local/entities';
import { fmtDate } from '../../text/ro';
import { Icon, Sheet } from '../../ui';
import { SCALE_SHORT_LABELS } from '../scales/labels';
import { Agreement, AGREEMENT_TOOL } from '../agreement/Agreement';
import { Family } from './Family';
import { Materials } from './Materials';
import { useWaitingReplies } from '../portal/inbox';
import { PortalManager } from '../portal/PortalManager';
import './case-studio.css';

export type ClientProps = { client: ClientRecord; save: (patch: Partial<ClientData>) => void };
const tools = ['Parcurs', 'Genogramă', 'Fișe de lucru', 'Portal pacient', AGREEMENT_TOOL] as const;
const paths = [
  'M5 5h14M5 12h14M5 19h14M9 3v4m6 3v4m-5 3v4',
  'M9 2h6v5H9zM3 16h6v6H3zm12 0h6v6h-6zM12 7v5m-6 4v-4h12v4',
  'M5 2h10l4 4v16H5zM9 11h6m-6 4h4M14 2v5h5',
  'M4 21V5l12-3v19M2 21h20M16 5h4v16M12 12v1',
  'M5 2h10l4 4v16H5zM14 2v5h5M8.5 14.5l2.5 2.5 4.5-5',
];
type Props = ClientProps & { sessions: readonly SessionRecord[] };
export function CaseStudio({ client, sessions, save }: Props) {
  const [active, setActive] = useState<(typeof tools)[number]>();
  const answered = useWaitingReplies().some((reply) => reply.recordId === client.id);
  const { agreement } = client.data;
  const status = (tool: (typeof tools)[number]) => {
    if (tool === 'Portal pacient' && answered) return 'răspuns nou';
    if (tool === AGREEMENT_TOOL && agreement) return agreement.signedOn ? 'semnat' : 'de semnat';
    return undefined;
  };
  return (
    <>
      <div className="more-list" role="group" aria-label="Instrumente de lucru">
        {tools.map((label, i) => (
          <button type="button" onClick={() => setActive(label)} key={label}>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              width="20"
              height="20"
              aria-hidden="true"
              className="tf-icon"
            >
              <path d={paths[i]} />
            </svg>
            <span>{label}</span>
            {status(label) && (
              <>
                {' '}
                <small>{status(label)}</small>
              </>
            )}
            <Icon name="chevronRight" />
          </button>
        ))}
      </div>
      {active && (
        <Sheet
          title={active}
          isOpen
          onOpenChange={(v) => {
            if (!v) setActive(undefined);
          }}
        >
          {active === 'Portal pacient' ? (
            <PortalManager key={client.id} client={client} />
          ) : active === AGREEMENT_TOOL ? (
            <Agreement client={client} save={save} />
          ) : active === 'Genogramă' ? (
            <Family client={client} save={save} />
          ) : active === 'Fișe de lucru' ? (
            <Materials client={client} save={save} />
          ) : (
            <Journey client={client} sessions={sessions} />
          )}
        </Sheet>
      )}
    </>
  );
}
function Journey({ client, sessions }: Pick<Props, 'client' | 'sessions'>) {
  const all = selectScalesForClient(useEntities.getState(), client.id);
  const [marked, setMarked] = useState(false);
  const { data } = client;
  const ordered = sessions
    .filter((s) => !marked || s.data.supervision)
    .sort((a, b) => b.data.date.localeCompare(a.data.date) || b.data.sessionNo - a.data.sessionNo);
  const flagged = sessions.filter((s) => s.data.supervision).length;
  const scales = all.map((s) => ({
    id: s.id,
    date: s.data.date,
    title: SCALE_SHORT_LABELS[s.data.scale] + ' · ' + s.data.score,
    body: '',
    path: '',
  }));
  const timeline = [
    ...ordered.map(({ data: s, id }) => ({
      id,
      date: s.date,
      title:
        'Ședința ' +
        s.sessionNo +
        (s.status === 'in_lucru' ? ' · în lucru' : '') +
        (s.supervision ? ' · supervizare' : ''),
      body: s.q5.trim() || s.q2.trim(),
      path: '/protocoale/' + id,
    })),
    ...(!marked ? scales : []),
  ].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <div className="case-flow">
      <div className="case-feature">
        <small>Din {fmtDate(data.startDate)}</small>
        <h3>
          {sessions.length} ședințe · {all.length} evaluări
        </h3>
      </div>
      <label className="case-check">
        <input type="checkbox" checked={marked} onChange={(e) => setMarked(e.target.checked)} />
        Pregătire pentru supervizare ({flagged})
      </label>
      {marked && (
        <>
          <h3>Obiective și repere</h3>
          <p>{data.planGoals.trim() || 'Încă nu ai notat obiective.'}</p>
          <strong>De urmărit</strong>
          <p>
            {data.planFollowUp.trim() ||
              ordered[0]?.data.q5.trim() ||
              'Adaugă repere în planul terapeutic.'}
          </p>
        </>
      )}
      {!timeline.length && (
        <p>
          {marked
            ? 'Folosește stegulețul din protocol pentru a include o ședință aici.'
            : 'Ședințele și evaluările vor apărea aici în ordine cronologică.'}
        </p>
      )}
      <ol className="case-journey">
        {timeline.map((item) => (
          <li key={item.id} data-scale={!item.path}>
            <time>{fmtDate(item.date)}</time>
            {item.path ? (
              <Link to={item.path}>
                {item.title}
                <Icon name="chevronRight" />
              </Link>
            ) : (
              <strong>{item.title}</strong>
            )}
            {item.body && (
              <details open={marked}>
                <summary>Repere din ședință</summary>
                <p>{item.body}</p>
              </details>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
