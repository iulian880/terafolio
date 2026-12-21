import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { DEFAULT_APPOINTMENT_TZ, type ExpandedOccurrence } from '@dc/shared';
import { selectAppointment, useEntities, type ClientRecord } from '../../local/entities';
import { vault } from '../../local/vault';
import { updateAppointmentOccurrence } from '../../local/appointments';
import { saveQueue } from '../../local/save-queue';
import { AutoGrowTextarea, Button, Icon, toast } from '../../ui';
import { CopyAction } from '../calendar/CopyAction';
import { formatRomanianDayHeading } from '../calendar/calendar-utils';
import type { PublishedPage } from './model';
import {
  getPortal,
  managerProblem,
  publishedVisit,
  publishPage,
  revokePortal,
  upcoming,
  visitId,
  type OwnerInfo,
} from './owner';
import './manager.css';

const label = (date: string, time: string) => formatRomanianDayHeading(date) + ' · ' + time;
const stamp = (time: string) =>
  new Date(time).toLocaleString('ro-RO', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: DEFAULT_APPOINTMENT_TZ,
    hour: '2-digit',
    minute: '2-digit',
  });
const names = {
  confirmed: 'Confirmare',
  reschedule: 'Cerere de reprogramare',
  cancel: 'Cerere de anulare',
};

function AccessPanel({ owner }: { owner: OwnerInfo }) {
  const [shown, setShown] = useState(false);
  const access = owner.access;
  if (!access) return null;
  const link = location.origin + '/portal#v1.' + access.invite.secret;
  return (
    <section className="portal-delivery">
      <strong>Trimite invitația în doi pași</strong>
      <p>Trimite linkul pacientului. Comunică-i separat codul, de exemplu la telefon.</p>
      <CopyAction label="Copiază linkul" text={link} />
      {shown ? (
        <>
          <output aria-label="Codul pacientului">{access.invite.code}</output>
          <div className="case-actions">
            <CopyAction label="Copiază codul" text={access.invite.code} />
            <Button variant="ghost" onPress={() => setShown(false)}>
              Ascunde
            </Button>
          </div>
        </>
      ) : (
        <Button onPress={() => setShown(true)}>Arată codul de acces</Button>
      )}
    </section>
  );
}

export function PortalManager({ client }: { client: ClientRecord }) {
  const [info, setInfo] = useState<OwnerInfo | null>();
  const [fault, setFault] = useState('');
  const [working, setWorking] = useState(false);
  const [revoke, setRevoke] = useState(false);
  const [edit, setEdit] = useState(false);
  const [message, setMessage] = useState('');
  const [share, setShare] = useState<PublishedPage['worksheet']>(null);
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [choices, setChoices] = useState<string[]>([]);
  const [links, setLinks] = useState(new Map<string, string>());
  const [pendingVisit, setPendingVisit] = useState('');
  const [epoch] = useState(vault.epoch);
  const live = useRef(false);
  const operation = useRef(0);
  const navigate = useNavigate();
  const state = useEntities((s) => s.records);
  const matches = upcoming({ records: state }, client.id);
  const records = matches.slice(0, 100);
  const checked = matches.filter((o) => choices.includes(visitId(o)));
  const { worksheetTitle: title, worksheet: body } = client.data;
  const material = !!(title?.trim() && body?.trim());
  const access = info?.access;
  const session = access?.session;
  const reply = session?.reply;
  const page = session?.page;
  const current = () => live.current && epoch === vault.epoch && vault.isUnlocked();
  // Sync may replace a worksheet while its checkbox is already selected.
  const changedSheet = !!share && (share.title !== title || share.body !== body);
  const changedVisits = checked.length !== choices.length;
  const stale = changedVisits || changedSheet;
  const valid = !working && !stale && (!!checked.length || !!message.trim() || !!share);
  function prepare(previous: OwnerInfo | null, ids: Map<string, string>) {
    const old = previous?.access?.session.page;
    setMessage(old?.message ?? '');
    setChoices(
      old?.visits.flatMap((v) => {
        const id = ids.get(v.key);
        return id ? [id] : [];
      }) ?? [],
    );
    setShare(
      old?.worksheet && old.worksheet.body === body && old.worksheet.title === title
        ? old.worksheet
        : null,
    );
    setPendingVisit('');
    setRevoke(false);
  }
  async function run(kind: 'read' | 'publish' | 'revoke') {
    if (!current()) return;
    const op = ++operation.current;
    const active = () => current() && operation.current === op;
    setWorking(true);
    setFault('');
    try {
      let next: OwnerInfo | null;
      if (kind === 'read') next = await getPortal(client.id, active);
      else if (kind === 'revoke' && info) next = await revokePortal(info.wire, active);
      else if (kind === 'publish' && valid) {
        const data: PublishedPage = {
          message: message.trim(),
          visits: await Promise.all(checked.map(publishedVisit)),
          worksheet: share,
          publishedAt: new Date().toISOString(),
        };
        next = await publishPage(client.id, info ?? null, data, days, active);
      } else return;
      if (!active()) return;
      const ids = new Map(
        await Promise.all(
          upcoming(useEntities.getState(), client.id).map(
            async (o) => [(await publishedVisit(o)).key, visitId(o)] as const,
          ),
        ),
      );
      if (!active()) return;
      setLinks(ids);
      setInfo(next);
      prepare(next, ids);
      setEdit(!next);
      if (kind === 'publish')
        toast(info ? 'Portalul a fost actualizat.' : 'Invitația este pregătită.', {
          tone: 'success',
        });
      if (kind === 'revoke') toast('Accesul a fost retras.', { tone: 'success' });
    } catch (e) {
      if (active()) setFault(managerProblem(e));
    } finally {
      if (active()) setWorking(false);
    }
  }
  useEffect(() => {
    live.current = true;
    let active = true;
    queueMicrotask(() => {
      if (active) void run('read');
    });
    return () => {
      active = false;
      live.current = false;
    };
    // This sheet owns one invitation until the dossier changes or the vault locks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const expiry = info?.wire.expiresAt;
  useEffect(() => {
    if (!expiry) return;
    let timer: number;
    const check = () => {
      window.clearTimeout(timer);
      const remaining = Date.parse(expiry) - Date.now();
      if (remaining > 0) {
        timer = window.setTimeout(check, Math.min(remaining, 86_400_000));
        return;
      }
      operation.current++;
      setWorking(false);
      setEdit(false);
      setInfo(undefined);
      setRevoke(false);
      setShare(null);
      setMessage('');
      setFault('Invitația a expirat. Reîncarcă portalul pentru a crea una nouă.');
    };
    timer = window.setTimeout(
      check,
      Math.max(0, Math.min(Date.parse(expiry) - Date.now(), 86_400_000)),
    );
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [expiry]);
  async function apply(o: ExpandedOccurrence, key: string, status: 'confirmed' | 'cancel') {
    if (!info || !current() || working) return;
    setWorking(true);
    setFault('');
    try {
      const latest = await getPortal(client.id, current);
      const store = useEntities.getState();
      const found = upcoming(store, client.id).find((x) => visitId(x) === visitId(o));
      if (
        !current() ||
        !found ||
        latest?.wire.revision !== info.wire.revision ||
        latest.wire.locator !== info.wire.locator ||
        latest.access?.session.reply?.publishedAt !== page?.publishedAt ||
        !latest.access?.session.reply?.answers.some((a) => a.key === key && a.status === status) ||
        found.sessionId ||
        !selectAppointment(store, found.appointmentId)
      )
        throw Error('stale');
      updateAppointmentOccurrence(found.appointmentId, found.originalDate, {
        status: status === 'confirmed' ? 'confirmata' : 'anulata',
      });
      await saveQueue.flush();
      if (saveQueue.has(found.appointmentId)) throw Error('stale');
      if (current()) {
        toast('Calendar actualizat. Publică modificările și în portal.', { tone: 'success' });
        setPendingVisit('');
      }
    } catch (e) {
      if (current()) setFault(managerProblem(e));
    } finally {
      if (current()) setWorking(false);
    }
  }
  return (
    <div className="case-flow portal-manager">
      <div className="case-feature">
        <small>Dosar · {client.data.code}</small>
        <h3>
          {info
            ? 'Acces până pe ' + stamp(info.wire.expiresAt)
            : info === undefined
              ? 'Portalul pacientului'
              : 'Alege ce vede pacientul'}
        </h3>
      </div>
      {working && <p role="status">Se verifică portalul…</p>}
      {fault && (
        <div role="alert">
          <p>{fault}</p>
          <Button size="sm" isDisabled={working} onPress={() => void run('read')}>
            Reîncarcă portalul
          </Button>
        </div>
      )}
      {info && !edit && (
        <>
          {access && page ? (
            <>
              <AccessPanel key={info.wire.locator} owner={info} />
              <div className="portal-row">
                <strong>Răspunsul pacientului</strong>
                <Button
                  size="sm"
                  variant="ghost"
                  isDisabled={working}
                  onPress={() => void run('read')}
                >
                  <Icon name="refresh" className="dc-icon-sm" /> Reîncarcă
                </Button>
              </div>
              {access.invalidReply ? (
                <p role="alert">Răspunsul nu a putut fi deschis.</p>
              ) : reply ? (
                <div className="portal-response">
                  <small>{stamp(reply.sentAt)}</small>
                  {reply.publishedAt !== page.publishedAt && (
                    <p>Răspunsul se referă la o versiune anterioară.</p>
                  )}
                  {reply.answers.map((a, i) => {
                    const v = page.visits.find((x) => x.key === a.key);
                    const visit = matches.find((x) => visitId(x) === links.get(a.key));
                    const canApply =
                      visit && !visit.sessionId && v && reply.publishedAt === page.publishedAt;
                    return (
                      <div key={a.key + i}>
                        <strong>{names[a.status]}</strong>
                        <p>{v ? label(v.date, v.time) : 'Programare din versiunea anterioară'}</p>
                        {canApply && a.status === 'confirmed' && visit.status !== 'confirmata' && (
                          <Button
                            size="sm"
                            isDisabled={working}
                            onPress={() => void apply(visit, a.key, 'confirmed')}
                          >
                            Confirmă în calendar
                          </Button>
                        )}
                        {canApply && a.status === 'reschedule' && (
                          <Button
                            size="sm"
                            onPress={() =>
                              void navigate('/calendar', {
                                state: {
                                  date: visit.effectiveDate,
                                  appointmentId: visit.appointmentId,
                                },
                              })
                            }
                          >
                            Deschide programarea
                          </Button>
                        )}
                        {canApply && a.status === 'cancel' && (
                          <Button
                            size="sm"
                            isDisabled={working}
                            variant={pendingVisit === a.key ? 'danger' : 'secondary'}
                            onPress={() =>
                              pendingVisit === a.key
                                ? void apply(visit, a.key, 'cancel')
                                : setPendingVisit(a.key)
                            }
                          >
                            {pendingVisit === a.key ? 'Confirmă anularea' : 'Anulează în calendar'}
                          </Button>
                        )}
                      </div>
                    );
                  })}
                  {reply.note && <p>{reply.note}</p>}
                  {reply.work && (
                    <div>
                      <strong>Răspuns la fișă</strong>
                      <p>{reply.work}</p>
                    </div>
                  )}
                </div>
              ) : (
                <p className="muted">Încă nu ai primit un răspuns.</p>
              )}
              <details>
                <summary>Conținut publicat · {stamp(page.publishedAt)}</summary>
                {page.visits.map((v) => (
                  <p key={v.key}>{label(v.date, v.time)}</p>
                ))}
                {page.message && <p>{page.message}</p>}
                {page.worksheet && (
                  <div>
                    <strong>{page.worksheet.title}</strong>
                    <p>{page.worksheet.body}</p>
                  </div>
                )}
              </details>
              <p className="muted">
                Modificările dosarului și ale programărilor devin vizibile aici doar când le publici
                din nou.
              </p>
              <Button
                isDisabled={working}
                onPress={() => {
                  prepare(info, links);
                  setEdit(true);
                }}
              >
                Actualizează conținutul
              </Button>
            </>
          ) : (
            <p role="alert">Invitația nu poate fi deschisă. Îi poți retrage accesul.</p>
          )}
          {!revoke ? (
            <Button isDisabled={working} variant="ghost" onPress={() => setRevoke(true)}>
              Retrage accesul
            </Button>
          ) : (
            <>
              <p>
                Linkul va fi dezactivat, iar conținutul portalului și răspunsul vor fi șterse.
                Dosarul rămâne intact.
              </p>
              <div className="case-actions">
                <Button isDisabled={working} onPress={() => setRevoke(false)}>
                  Renunță
                </Button>
                <Button isDisabled={working} variant="danger" onPress={() => void run('revoke')}>
                  Confirmă retragerea
                </Button>
              </div>
            </>
          )}
        </>
      )}
      {edit && (
        <>
          <p>Prin link și cod, pacientul vede doar ce alegi mai jos. Dosarul rămâne privat.</p>
          <div className="portal-row">
            <strong>Programări</strong>
            <span>{checked.length} din 12</span>
          </div>
          {records.length ? (
            <div className="portal-choices">
              {records.map((o) => {
                const id = visitId(o);
                const on = choices.includes(id);
                return (
                  <label key={id} className="case-check">
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={working || (!on && choices.length >= 12)}
                      onChange={() =>
                        setChoices(on ? choices.filter((x) => x !== id) : [...choices, id])
                      }
                    />
                    {label(o.effectiveDate, o.startTime)} · {o.durationMin} min
                  </label>
                );
              })}
            </div>
          ) : (
            <p className="muted">Nu sunt programări viitoare în următoarele 90 de zile.</p>
          )}
          {material && (
            <>
              <label className="case-check">
                <input
                  type="checkbox"
                  disabled={working}
                  checked={!!share && !changedSheet}
                  onChange={(e) =>
                    setShare(e.target.checked && title && body ? { title, body } : null)
                  }
                />
                Include fișa „{title}”
              </label>
              {share && (
                <details>
                  <summary>Verifică fișa</summary>
                  <p>{body}</p>
                </details>
              )}
            </>
          )}
          <AutoGrowTextarea
            label="Mesaj pentru pacient"
            rows={2}
            value={message}
            onChange={setMessage}
            maxLength={1200}
            readOnly={working}
          />
          {!info && (
            <label className="portal-duration">
              Valabilitatea invitației
              <select
                className="dc-input"
                disabled={working}
                value={days}
                onChange={(e) => setDays(Number(e.target.value) as 7 | 30 | 90)}
              >
                {[7, 30, 90].map((d) => (
                  <option key={d} value={d}>
                    {d} zile
                  </option>
                ))}
              </select>
            </label>
          )}
          {stale && (
            <p role="alert">
              {changedSheet &&
                'Fișa s-a modificat. Verifică noua versiune și selecteaz-o din nou dacă vrei să o publici. '}
              {changedVisits && 'Verifică programările modificate între timp. '}
              <Button
                onPress={() => {
                  if (changedVisits) setChoices(checked.map(visitId));
                  if (changedSheet) setShare(null);
                }}
              >
                {changedSheet && !changedVisits
                  ? 'Continuă fără fișă'
                  : 'Elimină selecțiile modificate'}
              </Button>
            </p>
          )}
          {info && (
            <p>
              Noua selecție înlocuiește tot conținutul publicat. Pacientul va folosi același link și
              cod.
            </p>
          )}
          {!valid && !working && !stale && (
            <small>Selectează o programare, adaugă o fișă sau scrie un mesaj.</small>
          )}
          <div className="case-actions">
            {info && (
              <Button isDisabled={working} onPress={() => setEdit(false)}>
                Renunță
              </Button>
            )}
            <Button variant="primary" isDisabled={!valid} onPress={() => void run('publish')}>
              {info ? 'Publică modificările' : 'Creează invitația'}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
