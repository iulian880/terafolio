import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { api } from '../../../api/client';
import { Button, Icon, Sheet } from '../../../ui';
import { vault } from '../../../local/vault';
import { selectAppointment, selectClient, useEntities } from '../../../local/entities';
import { availableGoogleClient, beginGoogle } from './oauth';
import { problem, providers, runBridge, useBridge, type Provider } from './service';
import type { Suggestion } from './engine';
import type { BusyWindow } from '../external-calendar';
import './bridge.css';
const names = { google: 'Google Calendar', apple: 'Apple Calendar' };
const stamp = (time: number) =>
  new Date(time).toLocaleString('ro-RO', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
const day = (time: string) => time.slice(8, 10) + '.' + time.slice(5, 7);
const interval = (b: BusyWindow) =>
  day(b.start) +
  ' · ' +
  b.start.slice(11, 16) +
  '–' +
  (day(b.start) !== day(b.end) ? day(b.end) + ' · ' : '') +
  b.end.slice(11, 16);
function Difference({ item, p }: { item: Suggestion; p: Provider }) {
  const code = useEntities((s) => {
    const a = selectAppointment(s, item.appointmentId);
    return a && selectClient(s, a.data.clientId)?.data.code;
  });
  const working = useBridge((s) => s[p].working);
  return (
    <article className="bridge-review">
      <strong>
        Ședință · {code} {item.conflict ? '· schimbări în ambele calendare' : ''}
      </strong>
      <p>În Terafolio · {interval(item.local)}</p>
      <p>
        {item.remote
          ? 'Propunere · ' + interval(item.remote)
          : 'Evenimentul lipsește din intervalul sincronizat. Poate fi șters sau mutat în afara lui.'}
      </p>
      {item.blocked && <p>Verifică manual ora, suprapunerile și starea ședinței.</p>}
      <div className="bridge-actions">
        {!item.blocked && (
          <Button
            size="sm"
            isDisabled={working}
            variant={item.kind === 'cancel' ? 'danger' : 'primary'}
            onPress={() =>
              void runBridge(p, { type: 'resolve', suggestion: item, choice: 'remote' })
            }
          >
            {item.kind === 'cancel' ? 'Anulează în Terafolio' : 'Aplică ora propusă'}
          </Button>
        )}
        <Button
          size="sm"
          isDisabled={working}
          onPress={() => void runBridge(p, { type: 'resolve', suggestion: item, choice: 'local' })}
        >
          Păstrează ora locală
        </Button>
      </div>
    </article>
  );
}
function ConnectionPanel({ p }: { p: Provider }) {
  const state = useBridge((s) => s[p]);
  const [confirm, setConfirm] = useState(false);
  const [client, setClient] = useState<string | null>();
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [limit, setLimit] = useState(4);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    let active = true;
    if (p === 'google' && !state.connected && vault.userId) {
      void api
        .get('/calendar/config', z.object({ clientId: z.string().nullish() }), {
          'X-DC-User': vault.userId,
        })
        .then((r) => {
          if (active) setClient(availableGoogleClient(r.clientId) ? r.clientId : null);
        })
        .catch(() => {
          if (active) setMessage('Verifică internetul și redeschide panoul.');
        });
    }
    return () => {
      active = false;
      controller.current?.abort();
    };
  }, [p, state.connected]);
  async function google() {
    if (!client || waiting) return;
    setMessage('');
    setWaiting(true);
    const abort = new AbortController();
    controller.current = abort;
    const epoch = vault.epoch;
    try {
      const command = await beginGoogle(client, abort.signal);
      if (!abort.signal.aborted && vault.epoch === epoch)
        await runBridge(p, { type: 'connect', command });
    } catch (e) {
      if (!abort.signal.aborted) setMessage(problem(e));
    } finally {
      if (controller.current === abort) setWaiting(false);
    }
  }
  const normalized = password.trim().toLowerCase().replace(/\s+/g, '-');
  const valid =
    z.string().email().max(254).safeParse(email.trim()).success &&
    /^[a-z]{4}(-[a-z]{4}){3}$/.test(normalized);
  return (
    <section className="bridge-detail" aria-label={names[p]}>
      <div className="bridge-name">
        <strong>{names[p]}</strong>
        <span>
          {state.working
            ? 'Se actualizează…'
            : state.suspended
              ? 'Acces suspendat'
              : state.connected
                ? 'Conectat'
                : 'Neconectat'}
        </span>
      </div>
      {state.error || message ? (
        <p className="bridge-error" role="alert">
          {message || state.error}
        </p>
      ) : null}
      {state.connected ? (
        <>
          {!state.suspended && (
            <p role="status">
              {state.syncedAt
                ? 'Ultima sincronizare · ' + stamp(state.syncedAt)
                : 'Prima sincronizare va începe după salvarea programărilor.'}
            </p>
          )}
          {state.result?.more && <p>Mai sunt programări de trimis. Continuă sincronizarea.</p>}
          {!!state.result?.conflicts && (
            <p>Verifică în calendar programările cu ore incompatibile sau schimbări simultane.</p>
          )}
          {state.result?.suggestions.slice(0, limit).map((item) => (
            <Difference item={item} p={p} key={item.key} />
          ))}
          {state.result && state.result.suggestions.length > limit && (
            <Button size="sm" onPress={() => setLimit((n) => n + 4)}>
              Alte propuneri ({state.result.suggestions.length - limit})
            </Button>
          )}
          {confirm ? (
            <>
              <p>
                Evenimentele existente rămân în calendar.{' '}
                {p === 'apple'
                  ? 'Parola va fi ștearsă de aici. Păstrăm local legăturile criptate pentru a evita dublurile la reconectare. Revocă parola și din contul Apple.'
                  : 'Păstrăm local legăturile criptate pentru reconectare. Revocarea accesului Google poate deconecta Terafolio și pe celelalte dispozitive.'}
              </p>
              <div className="bridge-actions">
                <Button isDisabled={state.working} onPress={() => setConfirm(false)}>
                  Renunță
                </Button>
                <Button
                  variant="danger"
                  isDisabled={state.working}
                  onPress={() => {
                    setConfirm(false);
                    void runBridge(p, { type: 'disconnect' });
                  }}
                >
                  Confirmă deconectarea
                </Button>
              </div>
            </>
          ) : (
            <div className="bridge-actions">
              {!state.suspended && (
                <Button
                  variant="primary"
                  isDisabled={state.working}
                  onPress={() => void runBridge(p)}
                >
                  Sincronizează acum
                </Button>
              )}
              <Button variant="ghost" isDisabled={state.working} onPress={() => setConfirm(true)}>
                Deconectează
              </Button>
            </div>
          )}
        </>
      ) : p === 'google' ? (
        <>
          {client === null ? (
            <p>
              Conectarea Google va fi disponibilă după configurarea aplicației de către
              administrator.
            </p>
          ) : client ? (
            <>
              <p>
                La reconectare, dacă Google nu poate confirma că vechiul calendar îți aparține, se
                creează unul nou. Evenimentele din cel vechi rămân acolo.
              </p>
              {waiting ? (
                <Button
                  onPress={() => {
                    controller.current?.abort();
                    setWaiting(false);
                  }}
                >
                  Renunță la conectare
                </Button>
              ) : (
                <Button variant="primary" isDisabled={state.working} onPress={() => void google()}>
                  Continuă cu Google
                </Button>
              )}
            </>
          ) : !message ? (
            <p role="status">Se verifică disponibilitatea…</p>
          ) : null}
        </>
      ) : (
        <form
          className="bridge-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid || state.working) return;
            setPassword('');
            void runBridge('apple', {
              type: 'connect',
              command: {
                provider: 'apple',
                op: 'connect',
                email: email.trim(),
                password: normalized,
              },
            });
          }}
        >
          <p>
            Folosește iCloud Calendar și o{' '}
            <a href="https://account.apple.com/" target="_blank" rel="noopener noreferrer">
              parolă specifică aplicației
            </a>
            , creată în contul Apple la „Autentificare și securitate”. Nu introduce parola
            principală.
          </p>
          <label>
            Adresa contului Apple
            <input
              className="dc-input"
              type="email"
              maxLength={254}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            Parolă specifică aplicației
            <input
              className="dc-input"
              autoComplete="new-password"
              type="password"
              maxLength={32}
              spellCheck={false}
              autoCapitalize="none"
              placeholder="xxxx-xxxx-xxxx-xxxx"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <Button type="submit" variant="primary" loading={state.working} isDisabled={!valid}>
            Conectează iCloud
          </Button>
        </form>
      )}
    </section>
  );
}
export function BridgeControl() {
  const [open, setOpen] = useState(false);
  const [selected, select] = useState<Provider>('google');
  const state = useBridge();
  const count = (p: Provider) => state[p].result?.suggestions.length ?? 0;
  const total = count('google') + count('apple');
  useEffect(
    () =>
      vault.onLock(() => {
        setOpen(false);
        select('google');
      }),
    [],
  );
  const issue = providers.some((p) => state[p].connected && state[p].error);
  return (
    <>
      <button
        type="button"
        aria-label="Sincronizare Google și Apple Calendar"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          select(
            count('apple') || (!state.google.connected && state.apple.connected)
              ? 'apple'
              : 'google',
          );
          setOpen(true);
        }}
      >
        <Icon name="refresh" className="dc-icon-sm" /> Sincronizare{' '}
        {total || issue ? <span>{total || '!'}</span> : null}
      </button>
      {open && (
        <Sheet title="Sincronizare calendare" isOpen onOpenChange={setOpen}>
          <div className="bridge-view">
            {!state[selected].connected && (
              <div className="bridge-intro">
                <strong>„Ședință · AX7”</strong>
                <p>
                  Exemplu de eveniment în calendarul „Terafolio”. Apar ora, durata și codul
                  pacientului. Numele și notițele rămân în dosar.
                </p>
              </div>
            )}
            <div className="bridge-tabs" role="group" aria-label="Furnizor de calendar">
              {providers.map((p) => (
                <button
                  type="button"
                  key={p}
                  aria-pressed={p === selected}
                  onClick={() => select(p)}
                >
                  {p === 'apple' ? 'Apple' : 'Google'}
                  {state[p].suspended ? ' !' : state[p].connected ? ' ✓' : ''}
                  {count(p) ? ' (' + count(p) + ')' : ''}
                </button>
              ))}
            </div>
            <ConnectionPanel key={selected + ':' + state[selected].connected} p={selected} />
            <details>
              <summary>Cum se sincronizează?</summary>
              <p>
                Astăzi și următoarele 60 de zile se actualizează cât timp aplicația este vizibilă și
                deblocată pe acest dispozitiv. Terafolio trimite schimbările locale, inclusiv
                anulările. Verifică și acceptă aici orice mutare sau anulare venită din exterior.
              </p>
              <p>
                Evenimentele adăugate direct în calendarul dedicat ocupă orele libere. Celelalte
                calendare rămân separate.
              </p>
              <p>
                Datele de conectare sunt păstrate criptat pe dispozitiv. La sincronizare, serverul
                transmite cererile către furnizor, inclusiv datele de acces, ora și codul, fără să
                le salveze. Folosește un cod discret și un singur dispozitiv pentru fiecare
                conexiune.
              </p>
            </details>
          </div>
        </Sheet>
      )}
    </>
  );
}
