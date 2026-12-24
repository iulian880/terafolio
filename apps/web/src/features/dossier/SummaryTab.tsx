import { Link } from 'react-router';
import { addDaysIso, type ClientData, type DossierSection } from '@terafolio/shared';
import { useFound } from '../../lib/found';
import type { ClientRecord, SessionRecord } from '../../local/entities';
import { fmtDate, t } from '../../text/ro';
import { AutoGrowTextarea, Button, Icon } from '../../ui';
import { AgreementReminder } from '../agreement/Agreement';
import { CollectPayment, money, unpaidSessions } from '../financial/CollectPayment';
import { formatRomanianDayHeading } from '../calendar/calendar-utils';

/** `when` is a local "YYYY-MM-DD HH:MM", as in the practice index. */
export function nextLabel(when: string, today: string) {
  const [date = '', time = ''] = when.split(' ');
  const day =
    date === today
      ? 'Azi'
      : date === addDaysIso(today, 1)
        ? 'Mâine'
        : formatRomanianDayHeading(date, today);
  return day + ', ' + time;
}

/** What someone needs in the minutes before a session, without opening another section. */
export function SummaryTab({
  client,
  sessions,
  save,
  today,
  next,
  open,
}: {
  client: ClientRecord;
  sessions: readonly SessionRecord[];
  save: (patch: Partial<ClientData>) => void;
  today: string;
  next: string | undefined;
  open: (section: DossierSection) => void;
}) {
  const { data } = client;
  const { mark } = useFound();
  const ordered = [...sessions].sort(
    (a, b) => b.data.date.localeCompare(a.data.date) || b.data.sessionNo - a.data.sessionNo,
  );
  const last = ordered.find((s) => s.data.status === 'finalizata' && s.data.date <= today);
  const draft = ordered.find((s) => s.data.status === 'in_lucru');
  const owed = unpaidSessions(sessions, today);
  const recall = last?.data.q5.trim() || last?.data.q3.trim();
  const plan = [
    ['De urmărit', data.planFollowUp.trim()],
    ['Obiective', data.planGoals.trim() || data.reason.trim()],
  ].filter(([, value]) => value);
  return (
    <div className="dossier-summary">
      <div className="summary-list">
        {draft && (
          <Link className="summary-draft" to={'/protocoale/' + draft.id}>
            <Icon name="edit" />
            <span>
              <strong>Continuă ședința {draft.data.sessionNo}</strong>
              <small>Protocol neterminat din {fmtDate(draft.data.date)}</small>
            </span>
            <Icon name="chevronRight" />
          </Link>
        )}
        <section className="summary-next">
          <div>
            <h3>Următoarea ședință</h3>
            <p>{next ? nextLabel(next, today) : 'Nicio programare'}</p>
          </div>
          <Button size="sm" onPress={() => open('appointments')}>
            {next ? 'Vezi programările' : 'Programează'}
          </Button>
        </section>
        <AgreementReminder client={client} save={save} fresh={!last} />
        {owed.length > 0 && (
          <section className="summary-owed" aria-label={t.financial.collect.title}>
            {owed.slice(0, 3).map((s) => (
              <div key={s.id}>
                <span>
                  <h3>De încasat · Ședința {s.data.sessionNo}</h3>
                  <p>
                    {money(s.data.paymentAmount)} <small>din {fmtDate(s.data.date)}</small>
                  </p>
                </span>
                <CollectPayment session={s} label={'Ședința ' + s.data.sessionNo} />
              </div>
            ))}
            {owed.length > 3 && (
              <button type="button" className="summary-more" onClick={() => open('sessions')}>
                {t.financial.collect.rest(owed.length - 3)}
                <Icon name="chevronRight" />
              </button>
            )}
          </section>
        )}
        {last ? (
          <section>
            <h3>La ultima ședință</h3>
            {recall && <p className="summary-text">{recall}</p>}
            <Link to={'/protocoale/' + last.id}>Protocolul din {fmtDate(last.data.date)}</Link>
          </section>
        ) : (
          !plan.length && (
            <section>
              <p className="muted">
                După prima ședință găsești aici concluziile și obiectivele din plan.
              </p>
            </section>
          )
        )}
        {plan.length > 0 && (
          <section>
            {plan.map(([label, value]) => (
              <div key={label}>
                <h3>{label}</h3>
                <p className="summary-text">{value}</p>
              </div>
            ))}
          </section>
        )}
      </div>
      <AutoGrowTextarea
        label="Observații din dosar"
        value={data.notes}
        onChange={(notes) => save({ notes })}
        mark={mark('notes', data.notes)}
        maxLength={20000}
      />
    </div>
  );
}
