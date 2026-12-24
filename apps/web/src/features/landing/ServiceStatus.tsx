import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { PUBLIC_PAGES } from '@terafolio/shared';
import { Icon } from '../../ui';

export function ServiceStatus() {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ ok: boolean; at: Date } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timeout = setTimeout(() => controller.abort(), 8000);
    async function check() {
      let ok = false;
      try {
        const response = await fetch('/api/healthz', {
          cache: 'no-store',
          mode: 'same-origin',
          credentials: 'omit',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
          signal: controller.signal,
        });
        ok = response.ok && (await response.json())?.ok === true;
      } catch {
        // Network errors, offline responses and timeouts cannot confirm availability.
      } finally {
        clearTimeout(timeout);
        if (active) setResult({ ok, at: new Date() });
      }
    }
    void check();
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [attempt]);

  return (
    <section className="lp-service">
      <div role="status">
        <h2>
          <Icon name={!result ? 'clock' : result.ok ? 'checkCircle' : 'wifiOff'} />
          {!result
            ? 'Verificăm conexiunea…'
            : result.ok
              ? 'Serverul răspunde'
              : 'Nu am putut contacta serverul'}
        </h2>
        {result && (
          <p>
            Ultima verificare la{' '}
            <time dateTime={result.at.toISOString()}>{result.at.toLocaleTimeString('ro-RO')}</time>{' '}
            pe acest dispozitiv.
          </p>
        )}
        {result && !result.ok && (
          <p>
            Verifică accesul la internet și încearcă din nou. Dacă lucrezi offline, păstrează datele
            aplicației în browser până la sincronizare.
          </p>
        )}
      </div>
      <button
        type="button"
        className="tf-btn tf-btn-secondary tf-btn-md"
        disabled={!result}
        onClick={() => {
          setResult(null);
          setAttempt((n) => n + 1);
        }}
      >
        <Icon name="refresh" /> Verifică din nou
      </button>
      <p>
        Testul verifică legătura cu serverul. Pentru starea salvării și a sincronizării dosarelor,
        consultă indicatorul din aplicație.
      </p>
      <Link to={PUBLIC_PAGES.offline} className="lp-link">
        Cum lucrezi fără internet
      </Link>
    </section>
  );
}
