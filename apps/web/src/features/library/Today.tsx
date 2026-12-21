import { TodayDesk } from './TodayDesk';
import { useState, useMemo } from 'react';
import { Link } from 'react-router';
import type { ClientRecord, SessionRecord } from '../../local/entities';
import { Icon } from '../../ui';
import type { practiceIndex } from './library-utils';
import { computeMonthlySummary } from '../../lib/financial';

const shortDate = new Intl.DateTimeFormat('ro-RO', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const dateFormat = new Intl.DateTimeFormat('ro-RO', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

export function Today({
  clients,
  sessions,
  index,
  today,
  drafts,
  hidden,
}: {
  clients: ClientRecord[];
  sessions: SessionRecord[];
  index: ReturnType<typeof practiceIndex>;
  today: string;
  drafts: () => void;
  hidden: boolean;
}) {
  const [open, setOpen] = useState(false);
  const byId = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const unpaid = useMemo(
    () => computeMonthlySummary(sessions, byId, today.slice(0, 7)).unpaidTotal,
    [byId, sessions, today],
  );
  const slots = index.day.filter((a) => byId.has(a.id));
  const next = slots[0];
  const client = next && byId.get(next.id);
  const headline =
    next && client
      ? next.start + ' · ' + (client.data.displayName?.trim() || client.data.code)
      : 'Agenda e liberă';
  return (
    <section
      className="today"
      data-quiet={!slots.length && !index.drafts.size && !unpaid}
      aria-label="Astăzi în cabinet"
    >
      <button
        type="button"
        className="today-scene"
        onClick={() => setOpen(true)}
        aria-label="Deschide agenda de astăzi"
      >
        <svg viewBox="0 0 220 102" aria-hidden="true" fill="none">
          <circle cx="142" cy="50" r="20" fill="currentColor" />
          {Array.from({ length: 12 }, (_, i) => (
            <path
              key={i}
              d={`M-8 ${63 + i * 4} C48 ${24 + 6 * i} 82 ${110 + 3 * i} 160 ${61 + 3 * i} S206 ${39 + 5 * i} 240 ${48 + 3 * i}`}
              stroke="currentColor"
              opacity={0.75 - i * 0.04}
              strokeWidth=".85"
            />
          ))}
          <path
            d="M56 31q5-2 9 2 2-6 7-6M74 18q3-1 6 2 1-4 5-5"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.5"
          />
        </svg>
        <span>Astăzi ↗</span>
        <strong className="long-date">{dateFormat.format(new Date(today + 'T12:00Z'))}</strong>
        <strong className="short-date">{shortDate.format(new Date(today + 'T12:00Z'))}</strong>
      </button>
      {open && (
        <TodayDesk
          close={() => setOpen(false)}
          today={today}
          clients={byId}
          sessions={sessions}
          next={next}
          hidden={hidden}
          unpaid={unpaid}
        />
      )}
      <Link
        className="today-next"
        to={next ? '/biblioteca/' + next.id : '/calendar'}
        title={headline}
      >
        <span>{next ? 'În program' : 'Deschide calendarul'}</span>
        <strong>{headline}</strong>
        <Icon name="chevronRight" />
      </Link>
      <Link className="today-count" to="/calendar">
        <strong>{slots.length}</strong>
        <span>Rămase azi</span>
      </Link>
      <button className="today-count" type="button" disabled={!index.drafts.size} onClick={drafts}>
        <strong>{index.drafts.size}</strong>
        <span>Dosare în lucru</span>
      </button>
      <Link className="today-count" to="/rapoarte/financiar">
        <strong>{hidden ? '•••' : unpaid.toLocaleString('ro-RO') + ' lei'}</strong>
        <span>
          De încasat<small> · luna curentă</small>
        </span>
      </Link>
    </section>
  );
}

export function StartHere({ start }: { start: () => void }) {
  return (
    <div className="start-here">
      <button type="button" onClick={start}>
        <Icon name="plus" />
        Adaugă primul dosar
        <Icon name="chevronRight" />
      </button>
      <Link to="/setari/profil">
        <Icon name="user" />
        Completează profilul
        <Icon name="chevronRight" />
      </Link>
      <a href="/ghid/demo" target="_blank" rel="noopener noreferrer">
        <Icon name="library" />
        Vezi un exemplu
        <Icon name="externalLink" />
      </a>
    </div>
  );
}
