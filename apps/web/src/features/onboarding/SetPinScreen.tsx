import { useState } from 'react';
import { setPin } from '../../local/pin';
import { t } from '../../text/ro';
import { Entry, Form, NewPin, useAction } from '../forms';
import { enter } from '../auth/auth-state';
export function SetPinScreen() {
  const [pin, setValue] = useState('');
  const action = useAction();
  return (
    <Entry step={6} title={t.onboarding.pinStepTitle} hint={t.onboarding.pinStepDescription}>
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
    </Entry>
  );
}
