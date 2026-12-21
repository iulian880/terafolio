import { useState } from 'react';
import { Navigate } from 'react-router';
import { skipPin } from '../../local/shortcut';
import { setPin } from '../../local/pin';
import { Button } from '../../ui';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { Entry, Form, NewPin, useAction } from '../forms';
import { enter, useSession } from '../auth/auth-state';
export function SetPinScreen() {
  const [pin, setValue] = useState('');
  const action = useAction();
  const me = useSession((s) => s.me);
  if (!vault.isUnlocked()) return <Navigate to="/deblocare?mod=parola" replace />;
  return (
    <Entry
      step={me?.totpEnabled ? 6 : 4}
      total={me?.totpEnabled ? 6 : 4}
      title={t.onboarding.pinStepTitle}
      hint={t.onboarding.pinStepDescription}
    >
      <Form
        action={action}
        disabled={pin.length < 4}
        label={t.onboarding.completeAction}
        submit={async () => {
          await setPin(pin);
          await enter();
        }}
      >
        <NewPin value={pin} onChange={setValue} />
      </Form>
      <div className="entry-links">
        <Button
          variant="ghost"
          isDisabled={action.busy}
          onPress={() =>
            void action.run(async () => {
              await skipPin();
              await enter();
            })
          }
        >
          Continuă fără PIN
        </Button>
        <small className="muted">
          Fără PIN, oricine folosește acest browser poate deschide seiful cât timp sesiunea este
          activă.{' '}
          {me?.rememberDevice === 'always'
            ? 'Cu „Mereu”, seiful se deschide automat.'
            : 'Îl deschizi cu o apăsare.'}{' '}
          Ai nevoie de internet.
        </small>
      </div>
    </Entry>
  );
}
