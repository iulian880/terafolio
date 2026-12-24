import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { hasRiskSignal, SCALE_FORMS, type ExpandedOccurrence } from '@terafolio/shared';
import {
  selectAppointment,
  selectProfile,
  useEntities,
  type ClientRecord,
} from '../../local/entities';
import { vault } from '../../local/vault';
import { updateAppointmentOccurrence } from '../../local/appointments';
import { saveQueue } from '../../local/save-queue';
import { listed, t } from '../../text/ro';
import { AutoGrowTextarea, Button, Icon, toast } from '../../ui';
import { dismiss } from '../../ui/motion';
import { CopyAction } from '../calendar/CopyAction';
import { displayIsoDate } from '../scales/labels';
import { markRead, putAway, remember } from './inbox';
import { stamp, visitLabel } from './labels';
import {
  PORTAL_SCALES,
  sameTime,
  type PatientReply,
  type PortalScale,
  type PublishedPage,
} from './model';
import { OfferTimes, type Offer } from './OfferTimes';
import {
  bookedAt,
  bookRequest,
  getPortal,
  isFree,
  managerProblem,
  publishedVisit,
  publishPage,
  revokePortal,
  upcoming,
  visitId,
  type OwnerInfo,
} from './owner';
import { isAhead, ReplyView, undecided } from './ReplyView';
import { addToDossier, dateOf, inDossier } from './results';
import './manager.css';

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

/** Which published visit is which booked one. A moved visit gets another key, so it matches none. */
async function visitKeys(clientId: string) {
  return new Map(
    await Promise.all(
      upcoming(useEntities.getState(), clientId).map(
        async (o) => [(await publishedVisit(o)).key, visitId(o)] as const,
      ),
    ),
  );
}

export function PortalManager({
  client,
  opened,
}: {
  client: ClientRecord;
  /** From the first screen: only the reply, shown at once when this device already opened it. */
  opened?: { info: OwnerInfo | undefined; close: () => void };
}) {
  const [brief, setBrief] = useState(!!opened);
  const [info, setInfo] = useState<OwnerInfo | null | undefined>(opened?.info);
  const [fault, setFault] = useState('');
  const [working, setWorking] = useState(false);
  const [revoke, setRevoke] = useState(false);
  const [edit, setEdit] = useState(false);
  const [message, setMessage] = useState('');
  const [share, setShare] = useState<PublishedPage['worksheet']>(null);
  const [scales, setScales] = useState<PortalScale[]>([]);
  const [offer, setOffer] = useState<Offer>();
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [choices, setChoices] = useState<string[]>([]);
  const [links, setLinks] = useState(new Map<string, string>());
  const [epoch] = useState(vault.epoch);
  const live = useRef(false);
  const operation = useRef(0);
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
  const iv = info?.wire.reply?.iv;
  const unread = !!iv && client.data.seenReply !== iv;
  const received = reply?.scales ?? [];
  const unsaved = received.filter((item) => !inDossier({ records: state }, client.id, item));
  const risky = PORTAL_SCALES.filter(
    (scale) => scales.includes(scale) && SCALE_FORMS[scale].risk,
  ).map((scale) => SCALE_FORMS[scale].name);
  const current = () => live.current && epoch === vault.epoch && vault.isUnlocked();
  // Sync may replace a worksheet while its checkbox is already selected.
  const changedSheet = !!share && (share.title !== title || share.body !== body);
  const changedVisits = checked.length !== choices.length;
  const taken = useMemo(
    () =>
      offer?.slots.filter((slot) => !isFree({ records: state }, slot, Number(offer.duration))) ??
      [],
    [offer, state],
  );
  const stale = changedVisits || changedSheet || taken.length > 0;
  const valid =
    !working &&
    !stale &&
    (!offer || offer.slots.length > 0) &&
    (!!checked.length || !!message.trim() || !!share || !!scales.length || !!offer);
  function prepare(previous: OwnerInfo | null, ids: Map<string, string>) {
    const old = previous?.access?.session.page;
    setMessage(old?.message ?? '');
    const store = useEntities.getState();
    // A request that was accepted since then goes out together with the rest.
    const asked = previous?.access?.session.reply?.request;
    const booked = bookedAt(upcoming(store, client.id), asked);
    const kept =
      old?.visits.flatMap((v) => {
        const id = ids.get(v.key);
        return id ? [id] : [];
      }) ?? [];
    setChoices([...new Set([...kept, ...(booked ? [visitId(booked)] : [])])].slice(0, 12));
    const times = asked ? undefined : old?.times;
    const free = times?.slots.filter((slot) => isFree(store, slot, times.duration)) ?? [];
    setOffer(times && free.length ? { duration: String(times.duration), slots: free } : undefined);
    setShare(
      old?.worksheet && old.worksheet.body === body && old.worksheet.title === title
        ? old.worksheet
        : null,
    );
    // Asked again only on purpose: the patient would have to start it over.
    const answered = previous?.access?.session.reply?.scales ?? [];
    setScales(old?.scales?.filter((scale) => !answered.some((a) => a.scale === scale)) ?? []);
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
          ...(scales.length > 0 && {
            scales: PORTAL_SCALES.filter((scale) => scales.includes(scale)),
          }),
          ...(offer && { times: { duration: Number(offer.duration), slots: offer.slots } }),
        };
        next = await publishPage(client.id, info ?? null, data, days, active);
      } else return;
      if (!active()) return;
      const ids = await visitKeys(client.id);
      if (!active()) return;
      setLinks(ids);
      setInfo(next);
      remember(client.id, next);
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
      if (!active) return;
      if (!opened?.info) void run('read');
      else
        void visitKeys(client.id).then((ids) => {
          if (active && current()) setLinks(ids);
        });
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
      setScales([]);
      setOffer(undefined);
      setMessage('');
      remember(client.id, null);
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
  }, [expiry, client.id]);
  /** Takes a reply off the first screen once nothing in it is left to read, keep or decide. */
  function settle({
    answers,
    note,
    work,
    publishedAt,
    request,
    scales: filled = [],
  }: PatientReply) {
    const store = useEntities.getState();
    const visits = upcoming(store, client.id);
    const open =
      publishedAt === page?.publishedAt &&
      ((request && isAhead(request) && !bookedAt(visits, request)) ||
        answers.some((a) =>
          undecided(
            a,
            visits.find((x) => visitId(x) === links.get(a.key)),
          ),
        ));
    if (!iv || open || note || work) return;
    if (filled.every((f) => !hasRiskSignal(f) && inDossier(store, client.id, f)))
      markRead(client.id, iv);
  }
  async function keep() {
    try {
      for (const filled of unsaved) await addToDossier(client.id, filled);
    } catch {
      if (current()) setFault('Rezultatul nu a putut fi adăugat în dosar. Încearcă din nou.');
    }
  }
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
      if (!current()) return;
      toast('Calendar actualizat. Publică modificările și în portal.', { tone: 'success' });
      settle(latest.access.session.reply);
    } catch (e) {
      if (current()) setFault(managerProblem(e));
    } finally {
      if (current()) setWorking(false);
    }
  }
  async function book(moved?: ExpandedOccurrence) {
    const asked = reply?.request;
    if (!info || !asked || !page?.times || !current() || working) return;
    setWorking(true);
    setFault('');
    try {
      const latest = await getPortal(client.id, current);
      const store = useEntities.getState();
      const answer = latest?.access?.session.reply;
      const target =
        moved && upcoming(store, client.id).find((visit) => visitId(visit) === visitId(moved));
      if (
        !current() ||
        !answer ||
        latest.wire.revision !== info.wire.revision ||
        latest.wire.locator !== info.wire.locator ||
        answer.publishedAt !== page.publishedAt ||
        !sameTime(answer.request, asked) ||
        (moved && (!target || target.sessionId))
      )
        throw Error('stale');
      await bookRequest(client.id, asked, page.times.duration, target);
      if (!current()) return;
      toast('Programarea este în calendar. Publică portalul din nou, ca pacientul să o vadă.', {
        tone: 'success',
      });
      settle(answer);
    } catch (e) {
      if (current()) setFault(managerProblem(e));
    } finally {
      if (current()) setWorking(false);
    }
  }
  const booked = bookedAt(matches, reply?.request);
  const visitFor = (key: string) => matches.find((o) => visitId(o) === links.get(key));
  const replyView = page && reply && (
    <ReplyView
      key={info?.wire.revision}
      clientId={client.id}
      page={page}
      reply={reply}
      visitFor={visitFor}
      working={working}
      apply={(visit, key, status) => void apply(visit, key, status)}
      booked={!!booked}
      book={(moved) => void book(moved)}
      onAdded={() => settle(reply)}
    />
  );
  const problem = fault && (
    <div role="alert">
      <p>{fault}</p>
      <Button size="sm" isDisabled={working} onPress={() => void run('read')}>
        Reîncarcă portalul
      </Button>
    </div>
  );
  if (brief && opened) {
    const decide =
      !!unsaved.length ||
      (reply?.publishedAt === page?.publishedAt &&
        ((reply?.request && !booked && isAhead(reply.request)) ||
          reply?.answers.some((answer) => undecided(answer, visitFor(answer.key)))));
    return (
      <div className="case-flow portal-manager">
        {info === undefined && working && <p role="status">Se deschide răspunsul…</p>}
        {problem}
        {replyView ||
          (info !== undefined && (
            <p role="alert">
              {info ? 'Răspunsul nu a putut fi deschis.' : 'Accesul a expirat sau a fost retras.'}
            </p>
          ))}
        <div className="portal-brief">
          <Button
            className="portal-brief-main"
            variant={decide ? 'secondary' : 'primary'}
            onPress={() => {
              if (unread) putAway(client.id, iv);
              dismiss(opened.close);
            }}
          >
            {unread ? 'Am citit' : 'Gata'}
          </Button>
          <Button
            variant="ghost"
            onPress={() => {
              setBrief(false);
              void run('read');
            }}
          >
            Tot portalul
          </Button>
          <Link className="tf-btn tf-btn-ghost" to={'/biblioteca/' + client.id}>
            Vezi dosarul
          </Link>
        </div>
      </div>
    );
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
      {problem}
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
                  <Icon name="refresh" className="tf-icon-sm" /> Reîncarcă
                </Button>
              </div>
              {access.invalidReply ? (
                <p role="alert">Răspunsul nu a putut fi deschis.</p>
              ) : (
                replyView || <p className="muted">Încă nu ai primit un răspuns.</p>
              )}
              {unread && <Button onPress={() => putAway(client.id, iv)}>Am citit</Button>}
              <details className="disclosure">
                <summary>
                  Conținut publicat · {stamp(page.publishedAt)}
                  <Icon name="chevronRight" />
                </summary>
                {page.visits.map((v) => (
                  <p key={v.key}>{visitLabel(v.date, v.time)}</p>
                ))}
                {page.scales && (
                  <p>{'Chestionare: ' + page.scales.map((s) => SCALE_FORMS[s].name).join(', ')}</p>
                )}
                {page.times && (
                  <p>
                    Ore propuse:{' '}
                    {page.times.slots.map((s) => visitLabel(s.date, s.time)).join('; ')}
                  </p>
                )}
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
                    {visitLabel(o.effectiveDate, o.startTime)} · {o.durationMin} min
                  </label>
                );
              })}
            </div>
          ) : (
            <p className="muted">Nu sunt programări viitoare în următoarele 90 de zile.</p>
          )}
          <label className="case-check">
            <input
              type="checkbox"
              disabled={working}
              checked={!!offer}
              onChange={(e) =>
                setOffer(
                  e.target.checked
                    ? {
                        duration: String(selectProfile({ records: state }).defaultDurationMin),
                        slots: [],
                      }
                    : undefined,
                )
              }
            />
            Pacientul poate cere o programare
          </label>
          {offer && <OfferTimes offer={offer} disabled={working} onChange={setOffer} />}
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
                <details className="disclosure">
                  <summary>
                    Verifică fișa
                    <Icon name="chevronRight" />
                  </summary>
                  <p>{body}</p>
                </details>
              )}
            </>
          )}
          <fieldset className="portal-scales">
            <legend>Chestionare</legend>
            <p className="muted">Alege doar ce se potrivește cazului.</p>
            {PORTAL_SCALES.map((scale) => {
              const on = scales.includes(scale);
              const answered = received.find((item) => item.scale === scale);
              return (
                <label key={scale} className="case-check">
                  <input
                    type="checkbox"
                    disabled={working}
                    checked={on}
                    onChange={() =>
                      setScales(on ? scales.filter((other) => other !== scale) : [...scales, scale])
                    }
                  />
                  <span>
                    {t.scales.types[scale]} · {SCALE_FORMS[scale].items.length} întrebări{' '}
                    <small>{t.scales.use[scale]}</small>{' '}
                    {answered && (
                      <small>
                        completat pe {displayIsoDate(dateOf(answered))}; bifează ca să îl ceri din
                        nou
                      </small>
                    )}
                  </span>
                </label>
              );
            })}
            {scales.includes('ypcore') && (
              <p className="portal-note">
                <Icon name="info" className="tf-icon-sm" />
                <span>
                  Pentru un minor, stabilește dinainte cu părintele sau cu tutorele folosirea
                  portalului.
                </span>
              </p>
            )}
            {risky.length > 0 && (
              <p className="portal-note">
                <Icon name="alertTriangle" className="tf-icon-sm" />
                <span>
                  {listed(risky)} {risky.length === 1 ? 'întreabă' : 'întreabă fiecare'} despre
                  suicid sau auto-vătămare. Nu primești o alertă: un răspuns pozitiv apare primul în
                  Astăzi, când deschizi aplicația. Pacientul vede pe loc unde poate cere ajutor.
                </span>
              </p>
            )}
          </fieldset>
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
                className="tf-input"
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
              {taken.length > 0 && 'Unele ore propuse nu mai sunt libere. '}
              <Button
                onPress={() => {
                  if (changedVisits) setChoices(checked.map(visitId));
                  if (changedSheet) setShare(null);
                  if (offer && taken.length)
                    setOffer({
                      ...offer,
                      slots: offer.slots.filter((slot) => !taken.includes(slot)),
                    });
                }}
              >
                {changedSheet && !changedVisits && !taken.length
                  ? 'Continuă fără fișă'
                  : 'Elimină selecțiile modificate'}
              </Button>
            </p>
          )}
          {unsaved.length > 0 && (
            <div className="portal-note">
              <Icon name="alertTriangle" className="tf-icon-sm" />
              <p>
                {listed(unsaved.map((item) => SCALE_FORMS[item.scale].name))}{' '}
                {unsaved.length === 1 ? 'nu este' : 'nu sunt'} încă în dosar. Următorul răspuns al
                pacientului {unsaved.length === 1 ? 'îl' : 'le'} înlocuiește.
              </p>
              <Button size="sm" onPress={() => void keep()}>
                Adaugă în dosar
              </Button>
            </div>
          )}
          {info && (
            <p>
              Noua selecție înlocuiește tot conținutul publicat. Pacientul va folosi același link și
              cod.
            </p>
          )}
          {!valid && !working && !stale && (
            <small>
              {offer && !offer.slots.length
                ? 'Alege cel puțin o oră liberă sau debifează cererea de programare.'
                : 'Alege o programare, o fișă sau un chestionar ori scrie un mesaj.'}
            </small>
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
