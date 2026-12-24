import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { AdminAccess } from '@terafolio/shared';
import { ApiError } from '../../api/client';
import { Button, Icon, Spinner } from '../../ui';
import { t } from '../../text/ro';
import { FactorField, Form, FormError, useAction, type Factor } from '../forms';
import { getAdminAccess, verifyAdminAccess } from '../settings/account-api';
import './admin-gate.css';

type Access = 'verify' | 'enroll' | 'failed' | number;
// Subtract network latency conservatively, without assuming matching client/server clocks.
const nextAccess = (access: AdminAccess, started: number): Access =>
  access.status === 'granted'
    ? started + access.validForMs > Date.now()
      ? started + access.validForMs
      : 'verify'
    : access.status;

export function AdminGate({ required, children }: { required: boolean; children: ReactNode }) {
  return required ? <Challenge>{children}</Challenge> : children;
}

function Challenge({ children }: { children: ReactNode }) {
  const [access, setAccess] = useState<Access>();
  const [reload, setReload] = useState(0);
  const [factor, setFactor] = useState<Factor>({ totp: '' });
  const action = useAction();
  useEffect(() => {
    let active = true;
    const started = Date.now();
    getAdminAccess()
      .then((value) => {
        if (active) setAccess(nextAccess(value, started));
      })
      .catch(() => {
        if (active) setAccess('failed');
      });
    return () => {
      active = false;
    };
  }, [reload]);
  useEffect(() => {
    if (typeof access !== 'number') return;
    const expire = () => setAccess('verify');
    const check = () => {
      if (Date.now() >= access) expire();
    };
    const timer = window.setTimeout(expire, Math.max(0, access - Date.now()));
    window.addEventListener('pageshow', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pageshow', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [access]);
  async function submit() {
    const started = Date.now();
    try {
      const result = await verifyAdminAccess(factor);
      setFactor({ totp: '' });
      setAccess(nextAccess(result, started));
    } catch (error) {
      setFactor('totp' in factor ? { totp: '' } : { backupCode: '' });
      if (error instanceof ApiError && error.code === 'invalid_credentials')
        throw new FormError(t.access.invalidFactor);
      throw error;
    }
  }
  if (typeof access === 'number') return children;
  if (access === undefined) return <Spinner label="Se verifică accesul" />;
  return (
    <section className="admin-gate">
      <Link to="/setari/profil">
        <Icon name="chevronLeft" />
        Profil
      </Link>
      <h1>Acces la statistici</h1>
      {access === 'failed' ? (
        <>
          <p role="status">Nu am putut verifica accesul la statistici.</p>
          <Button
            onPress={() => {
              setAccess(undefined);
              setReload((n) => n + 1);
            }}
          >
            Reîncearcă
          </Button>
        </>
      ) : access === 'enroll' ? (
        <>
          <p>
            Activează autentificarea în doi pași pentru contul de administrator. Vei putea deschide
            statisticile după configurare.
          </p>
          <Link to="/setari/securitate">
            Setări · Securitate <Icon name="chevronRight" />
          </Link>
        </>
      ) : (
        <>
          <p>
            Confirmă accesul pentru următoarele 15 minute cu un cod din aplicația de autentificare
            sau un cod de rezervă.
          </p>
          <Form
            action={action}
            submit={submit}
            label="Deschide statisticile"
            disabled={'totp' in factor ? factor.totp.length !== 6 : !factor.backupCode.trim()}
          >
            <FactorField value={factor} onChange={setFactor} />
          </Form>
        </>
      )}
    </section>
  );
}
