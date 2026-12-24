import { useState } from 'react';
import { Link } from 'react-router';
import { selectClient, useEntities, type ClientRecord } from '../../local/entities';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { Button, Icon, SelectField, Sheet } from '../../ui';
import { AppointmentClient } from './AppointmentCard';
import { formatAppointmentClient } from './calendar-utils';

export function WaitingList({
  clients,
  close,
  schedule,
}: {
  clients: readonly ClientRecord[];
  close: () => void;
  schedule: (id: string) => void;
}) {
  const [selected, setSelected] = useState('');
  const options = clients
    .filter((c) => !c.data.waiting)
    .map((c) => ({ value: c.id, label: formatAppointmentClient(c) }));
  const waiting = clients.filter((c) => c.data.waiting);
  const canAdd = options.some((o) => o.value === selected);
  function change(id: string, waiting: boolean) {
    if (!vault.isUnlocked()) return;
    const state = useEntities.getState();
    const client = selectClient(state, id);
    if (client?.deletedHlc !== null || client.data.status === 'incheiat') return;
    state.put('client', id, { waiting });
    setSelected('');
  }
  return (
    <Sheet
      isOpen
      title="Lista de așteptare"
      onOpenChange={close}
      footer={<Button onPress={close}>{t.common.close}</Button>}
    >
      <div className="tf-schedule">
        {!clients.length ? (
          <Link to="/biblioteca" onClick={close}>
            {t.calendar.goToLibrary}
          </Link>
        ) : (
          options.length > 0 && (
            <div className="tf-waiting-add">
              <SelectField
                label="Adaugă pe listă"
                value={canAdd ? selected : ''}
                onChange={setSelected}
                options={options}
                placeholder={t.calendar.selectClientPlaceholder}
              />
              <Button
                isDisabled={!canAdd}
                onPress={() => change(selected, true)}
                aria-label="Adaugă pe lista de așteptare"
              >
                <Icon name="plus" />
              </Button>
            </div>
          )
        )}
        {!waiting.length && (
          <p className="muted">
            Lista este goală. Adaugă aici persoanele care așteaptă să se elibereze un loc.
          </p>
        )}
        {waiting.length > 0 && (
          <ul className="tf-waiting-list">
            {waiting.map((client) => (
              <li key={client.id}>
                <AppointmentClient client={client} />
                <Button
                  size="sm"
                  variant="primary"
                  onPress={() => schedule(client.id)}
                  aria-label={'Programează ' + formatAppointmentClient(client)}
                >
                  Programează
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => change(client.id, false)}
                  aria-label={'Scoate de pe listă ' + formatAppointmentClient(client)}
                >
                  Scoate
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  );
}
