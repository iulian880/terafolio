import { useState } from 'react';
import { Link } from 'react-router';
import { TotpLostConfirmResponse } from '@terafolio/shared';
import { api } from '../../api/client';
import { fmtDateTime, t } from '../../text/ro';
import { EmailCode, Entry, Form, useAction } from '../forms';
import { RequestCode } from './RequestCode';

export function Lost2faScreen() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [effective, setEffective] = useState('');
  const action = useAction();
  async function confirmLost() {
    const result = await api.post(
      '/auth/2fa/lost/confirm',
      { email, code },
      TotpLostConfirmResponse,
    );
    setEffective(fmtDateTime(result.effectiveAt));
    setCode('');
  }
  return (
    <Entry title={t.recovery.lostTotpTitle}>
      {effective ? (
        <div className="stack" role="status">
          <p>{t.security.lostDate(effective)}</p>
          <p>{t.security.waiting}</p>
        </div>
      ) : email ? (
        <Form
          action={action}
          submit={confirmLost}
          disabled={code.length !== 8}
          label={t.common.confirm}
        >
          <p>{t.access.sent(email)}</p>
          <EmailCode value={code} onChange={setCode} />
        </Form>
      ) : (
        <>
          <p className="intro">{t.security.lostHint}</p>
          <RequestCode path="/auth/2fa/lost/request" onSent={setEmail} />
        </>
      )}
      <div className="entry-links">
        <Link to="/autentificare">{t.access.login}</Link>
      </div>
    </Entry>
  );
}
