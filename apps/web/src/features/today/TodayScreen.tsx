import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { computeMonthlySummary } from '../../lib/financial';
import { WorkspaceShell } from '../../shell/WorkspaceShell';
import { t } from '../../text/ro';
import { Button, Icon } from '../../ui';
import { NewClientSheet } from '../library/NewClientSheet';
import { usePractice } from '../library/usePractice';
import { DayPlan } from './DayPlan';
import { dayPart, DayScene } from './DayScene';
import { StartHere } from './StartHere';
import './today.css';

export function TodayScreen() {
  const { clients, sessions, today, at, index, hidden } = usePractice();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const byId = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const unpaid = useMemo(
    () => computeMonthlySummary(sessions, byId, today.slice(0, 7)).unpaidTotal,
    [byId, sessions, today],
  );
  const next = index.day.find((slot) => byId.has(slot.id));
  return (
    <WorkspaceShell>
      <section className="day-page" aria-label={t.nav.astazi}>
        {clients.length ? (
          <DayPlan
            today={today}
            at={at}
            clients={byId}
            sessions={sessions}
            next={next}
            hidden={hidden}
            unpaid={unpaid}
          />
        ) : (
          <>
            <DayScene part={dayPart(at)}>
              <h1>{t.library.emptyTitle}</h1>
              <p>{t.library.emptyDescription}</p>
              <Button
                className="day-start"
                aria-label={t.library.newClient}
                onPress={() => setCreating(true)}
              >
                <Icon name="plus" /> {t.library.newClientTitle}
              </Button>
            </DayScene>
            <StartHere />
          </>
        )}
      </section>
      <NewClientSheet
        isOpen={creating}
        onOpenChange={setCreating}
        onCreated={(id) => {
          void navigate(`/biblioteca/${id}`);
        }}
      />
    </WorkspaceShell>
  );
}
