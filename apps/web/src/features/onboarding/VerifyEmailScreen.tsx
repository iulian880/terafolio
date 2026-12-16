import { useState, useEffect } from 'react';
import { z } from 'zod';
import { api, submit } from '../../api/client';
import { t } from '../../text/ro';
import { Button } from '../../ui';
import { advance, useSession } from '../auth/auth-state';
import { Entry, Form, EmailCode, useAction, useCountdown } from '../forms';
export function VerifyEmailScreen() {
  const me = useSession((s) => s.me);
  const [code, setCode] = useState('');
  const [enableTotp, setEnableTotp] = useState(false);
  const action = useAction(),
    timer = useCountdown();
  const [started] = useState(() => Date.now());
  const start = timer.start;
  useEffect(() => {
    start(60000 + started - Date.now());
  }, [start, started]);
  return (
    <Entry step={2} title={t.access.verify} hint={t.access.sent(me?.email ?? '')}>
      <Form
        action={action}
        disabled={code.length !== 8}
        submit={async () => {
          await api.post(
            '/auth/verify-email',
            { code, skipTotp: !enableTotp },
            z.object({ ok: z.literal(true) }),
          );
          await advance();
        }}
      >
        <EmailCode value={code} onChange={setCode} />
        <div>
          <label className="check">
            <input
              type="checkbox"
              checked={enableTotp}
              onChange={(e) => setEnableTotp(e.target.checked)}
            />
            Activează autentificarea în doi pași
          </label>
          <p className="muted">
            Recomandată pentru datele pacienților. O poți activa și din Setări → Securitate.
          </p>
        </div>
        <Button
          isDisabled={timer.seconds > 0 || action.busy}
          variant="ghost"
          onPress={() =>
            void action.run(async () => {
              await submit('/auth/verify-email/resend');
              timer.start(60000);
              setCode('');
            })
          }
        >
          {timer.seconds ? t.access.resendIn(timer.seconds) : t.access.resend}
        </Button>
      </Form>
    </Entry>
  );
}
