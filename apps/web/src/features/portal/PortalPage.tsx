import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  addMinutesToLocalTime,
  DEFAULT_APPOINTMENT_TZ,
  SCALE_FORMS,
  zonedDateTimeToUtc,
} from '@terafolio/shared';
import { t } from '../../text/ro';
import { LEGAL_PATHS } from '../legal/legal-meta';
import { AutoGrowTextarea, Banner, Button, Icon } from '../../ui';
import { formatRomanianDayHeading } from '../calendar/calendar-utils';
import { openPatient, readInvite, type Access } from './access';
import {
  sameTime,
  type FilledScale,
  type OfferedTime,
  type PatientReply,
  type PatientSession,
  type PortalScale,
  type PublishedPage,
} from './model';
import {
  draftsFrom,
  filledFrom,
  Questionnaire,
  ReadLater,
  sameDrafts,
  unanswered,
  unsentDrafts,
  type ScaleDrafts,
} from './Questionnaire';
import './portal-guest.css';

type Gate = 'ready' | 'idle' | 'expired' | 'absent' | 'logout';
type Visit = PublishedPage['visits'][number];
type Answer = PatientReply['answers'][number];
type Draft = Pick<PatientReply, 'work' | 'note' | 'answers' | 'request'> & {
  scales: ScaleDrafts;
};
const NOTHING_ASKED: PortalScale[] = [];
const MAX_IDLE = 5 * 60_000;
const REFRESH = 45_000;
const dateTime = new Intl.DateTimeFormat('ro-RO', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: DEFAULT_APPOINTMENT_TZ,
});
const choices = {
  confirmed: 'Confirm',
  reschedule: 'Schimbă data',
  cancel: 'Cer anularea',
} as const;
const choiceKeys = Object.keys(choices) as Answer['status'][];
const sentChoices = {
  confirmed: 'Confirmare',
  reschedule: 'Cerere de reprogramare',
  cancel: 'Cerere de anulare',
};
const issue = (error: unknown) => (error instanceof Error ? error.message : 'network');
const valid = (access: Access) => Date.parse(access.session.expiresAt) > Date.now();
const visitTime = (visit: OfferedTime) => zonedDateTimeToUtc(visit.date, visit.time).getTime();

function draftFrom({ page, reply }: PatientSession): Draft {
  if (!reply || reply.publishedAt !== page.publishedAt)
    return { work: '', note: '', answers: [], scales: {} };
  return {
    note: reply.note,
    work: page.worksheet ? reply.work : '',
    answers: reply.answers.filter((a) => page.visits.some((v) => v.key === a.key)),
    scales: draftsFrom(page.scales ?? NOTHING_ASKED, reply.scales),
    request: page.times?.slots.find((slot) => sameTime(slot, reply.request)),
  };
}

function Brand({ exit }: { exit?: () => void }) {
  return (
    <header className="tf-guest-brand">
      <img src="/icons/icon.svg" width="32" height="32" alt="" />
      {t.app.name}
      <svg aria-hidden="true" viewBox="0 0 174 84" fill="none">
        <circle cx="105" cy="38" r="20" fill="currentColor" opacity=".8" />
        {Array.from({ length: 9 }, (_, i) => (
          <path
            key={i}
            d={
              'M-8 ' +
              (82 + i * 4) +
              ' Q45 ' +
              (18 + i * 6) +
              ' 95 ' +
              (58 + i * 4) +
              ' T190 ' +
              (34 + i * 6)
            }
            stroke="currentColor"
            opacity=".65"
          />
        ))}
      </svg>
      {exit && (
        <Button variant="ghost" size="sm" onPress={exit}>
          <Icon name="lock" className="tf-icon-sm" />
          Închide portalul
        </Button>
      )}
    </header>
  );
}

function AccessForm({ gate, enter }: { gate: Gate; enter: (code: string) => Promise<void> }) {
  const [code, setCode] = useState('');
  const [shown, setShown] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  useEffect(() => {
    const conceal = () => {
      if (document.hidden) setShown(false);
    };
    document.addEventListener('visibilitychange', conceal);
    return () => document.removeEventListener('visibilitychange', conceal);
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current || code.length !== 8) return;
    pending.current = true;
    setLoading(true);
    setShown(false);
    setError('');
    setCode('');
    try {
      await enter(code);
    } catch (e) {
      setLoading(false);
      setError(
        issue(e) === 'limit'
          ? 'Prea multe încercări. Încearcă din nou peste câteva minute.'
          : issue(e) === 'network'
            ? 'Nu am putut deschide portalul. Verifică internetul și încearcă din nou.'
            : 'Verifică linkul și codul de acces. Dacă problema persistă, cere o nouă invitație.',
      );
      input.current?.focus();
    } finally {
      pending.current = false;
    }
  }
  const login = gate === 'ready' || gate === 'idle';
  return (
    <section className="tf-guest-panel">
      <Brand />
      <div className="tf-guest-body">
        <h1>
          {
            {
              ready: 'Portalul tău',
              idle: 'Portal blocat',
              expired: 'Acces încheiat',
              absent: 'Ai nevoie de o invitație',
              logout: 'Portal închis',
            }[gate]
          }
        </h1>
        {login ? (
          <>
            <p>
              {gate === 'idle'
                ? 'După 5 minute de inactivitate, introdu din nou codul pentru a continua.'
                : 'Introdu codul de 8 cifre primit separat de la terapeut.'}
            </p>
            <form className="tf-guest-login" onSubmit={submit} autoComplete="off">
              <label htmlFor="guest-code" className="tf-label">
                Cod de acces
              </label>
              <div className="tf-input-wrap">
                <input
                  id="guest-code"
                  ref={input}
                  className="tf-input tf-input-with-action"
                  type={shown ? 'text' : 'password'}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  spellCheck={false}
                  readOnly={loading}
                  required
                  pattern="[0-9]{8}"
                  value={code}
                  aria-invalid={!!error}
                  aria-describedby={error ? 'guest-error' : undefined}
                  onChange={(event) => {
                    setCode(event.target.value.replace(/\D/g, '').slice(0, 8));
                    setError('');
                  }}
                />
                <button
                  type="button"
                  className="tf-password-toggle"
                  disabled={loading}
                  aria-label={shown ? 'Ascunde codul' : 'Arată codul'}
                  onClick={() => setShown(!shown)}
                >
                  <Icon name={shown ? 'eyeOff' : 'eye'} />
                </button>
              </div>
              {error && (
                <p id="guest-error" role="alert" className="tf-field-error">
                  {error}
                </p>
              )}
              <Button
                type="submit"
                variant="primary"
                size="lg"
                isDisabled={code.length !== 8}
                loading={loading}
              >
                Deschide portalul <Icon name="chevronRight" />
              </Button>
            </form>
            <p className="tf-guest-hint">
              <Icon name="shield" />
              Păstrează linkul și codul doar pentru tine.
            </p>
            <p className="tf-guest-hint">
              <Icon name="lock" />
              <span>
                Răspunsurile tale se criptează pe acest dispozitiv. Le pot citi terapeutul tău și
                cine are atât linkul, cât și codul.{' '}
                <a
                  href={LEGAL_PATHS.confidentialitate + '#pacienti'}
                  target="_blank"
                  rel="noopener"
                >
                  Cum sunt folosite datele tale
                  <span className="sr-only"> (se deschide într-o filă nouă)</span>
                </a>
              </span>
            </p>
          </>
        ) : (
          <p>
            {gate === 'expired'
              ? 'Cere terapeutului o nouă invitație pentru a continua.'
              : gate === 'logout'
                ? 'Pentru a reveni, deschide din nou linkul primit de la terapeut.'
                : 'Deschide linkul complet primit de la terapeut. Dacă nu mai este valabil, cere o nouă invitație.'}
          </p>
        )}
      </div>
    </section>
  );
}

function VisitChoices({
  visits,
  answers,
  disabled,
  onChange,
}: {
  visits: Visit[];
  answers: Answer[];
  disabled: boolean;
  onChange: (value: Answer[]) => void;
}) {
  const [all, setAll] = useState(false);
  return (
    <section className="tf-guest-visits">
      <h2>
        <Icon name="calendar" /> Programări
      </h2>
      <p>Ora României. Schimbările și anulările se aplică după confirmarea terapeutului.</p>
      {(all ? visits : visits.slice(0, 3)).map((v) => {
        const { endTime, endDate } = addMinutesToLocalTime(v.date, v.time, v.duration);
        const selected = answers.find((a) => a.key === v.key)?.status;
        const date = formatRomanianDayHeading(v.date) + ' ' + v.date.slice(0, 4);
        return (
          <fieldset key={v.key} disabled={disabled}>
            <legend className="sr-only">
              {date}, ora {v.time}
            </legend>
            <div className="tf-guest-date">
              <div>
                {date}
                <strong>
                  {v.time}–{endTime}
                  {endDate !== v.date && ' (+1 zi)'}
                </strong>
              </div>
              {v.confirmed && (
                <span>
                  <Icon name="checkCircle" className="tf-icon-sm" />
                  Confirmată
                </span>
              )}
            </div>
            <div className="tf-guest-options">
              {choiceKeys.map((status) => (
                <button
                  key={status}
                  type="button"
                  aria-pressed={selected === status}
                  onClick={() => {
                    const rest = answers.filter((a) => a.key !== v.key);
                    onChange(selected === status ? rest : [...rest, { key: v.key, status }]);
                  }}
                >
                  {v.confirmed && status === 'confirmed' ? 'Păstrez ora' : choices[status]}
                </button>
              ))}
            </div>
          </fieldset>
        );
      })}
      {visits.length > 3 && (
        <Button size="sm" variant="ghost" aria-expanded={all} onPress={() => setAll(!all)}>
          {all ? 'Arată mai puține' : 'Toate programările (' + visits.length + ')'}
        </Button>
      )}
    </section>
  );
}

function TimeChoices({
  slots,
  duration,
  chosen,
  disabled,
  onChange,
}: {
  slots: OfferedTime[];
  duration: number;
  chosen: OfferedTime | undefined;
  disabled: boolean;
  onChange: (value: OfferedTime | undefined) => void;
}) {
  const days = [...new Set(slots.map((slot) => slot.date))];
  return (
    <section className="tf-guest-visits tf-guest-times">
      <h2>
        <Icon name="calendar" /> Cere o programare
      </h2>
      <p>
        Alege o oră propusă de terapeut, {duration} de minute, ora României. Ora este a ta abia după
        ce terapeutul o confirmă.
      </p>
      {days.map((date) => {
        const label = formatRomanianDayHeading(date) + ' ' + date.slice(0, 4);
        return (
          <fieldset key={date} disabled={disabled}>
            <legend>{label}</legend>
            <div className="tf-guest-options">
              {slots
                .filter((slot) => slot.date === date)
                .map((slot) => {
                  const on = sameTime(slot, chosen);
                  return (
                    <button
                      key={slot.time}
                      type="button"
                      aria-pressed={on}
                      onClick={() => onChange(on ? undefined : slot)}
                    >
                      {slot.time}
                    </button>
                  );
                })}
            </div>
          </fieldset>
        );
      })}
      <p>Dacă nu ți se potrivește nicio oră, scrie mai jos când poți veni.</p>
    </section>
  );
}

function EarlierText({
  title,
  text,
  visits,
}: {
  title: string;
  text: Pick<Draft, 'work' | 'note'> & {
    answers?: Answer[];
    scales?: FilledScale[] | undefined;
    request?: OfferedTime | undefined;
  };
  visits?: Visit[];
}) {
  if (!text.work && !text.note && !text.answers?.length && !text.scales && !text.request)
    return null;
  return (
    <details className="tf-guest-before">
      <summary>{title}</summary>
      {text.answers?.map((answer, index) => {
        const visit = visits?.find((v) => v.key === answer.key);
        return (
          <p key={index}>
            <strong>{sentChoices[answer.status]}</strong> ·{' '}
            {visit
              ? formatRomanianDayHeading(visit.date) + ' · ' + visit.time
              : 'Programare din versiunea anterioară'}
          </p>
        );
      })}
      {text.request && (
        <p>
          <strong>Cerere de programare</strong> · {formatRomanianDayHeading(text.request.date)} ·{' '}
          {text.request.time}
        </p>
      )}
      {text.scales?.map(({ scale }) => (
        <p key={scale}>Chestionar {SCALE_FORMS[scale].name} completat</p>
      ))}
      {text.work && (
        <>
          <strong>Răspuns la fișă</strong>
          <p>{text.work}</p>
        </>
      )}
      {text.note && (
        <>
          <strong>Mesaj pentru terapeut</strong>
          <p>{text.note}</p>
        </>
      )}
    </details>
  );
}

function GuestSession({
  access,
  setAccess,
  close,
  isCurrent,
}: {
  access: Access;
  setAccess: (value: Access) => void;
  close: (gate: Gate) => void;
  isCurrent: () => boolean;
}) {
  const { session } = access;
  const { page, reply } = session;
  const [draft, setDraft] = useState(() => draftFrom(session));
  const [saved, setSaved] = useState<Pick<Draft, 'work' | 'note'>>();
  const [now, setNow] = useState(Date.now);
  const [pending, setPending] = useState<'check' | 'review' | 'send'>();
  const [stale, setStale] = useState(false);
  const [withdrawn, setWithdrawn] = useState(false);
  const [privacy, setPrivacy] = useState<'hidden' | 'check' | 'retry' | undefined>(() =>
    document.hidden ? 'hidden' : undefined,
  );
  const visibilityEpoch = useRef(0);
  const [failure, setFailure] = useState('');
  const mounted = useRef(false);
  const inFlight = useRef(false);
  const deadline = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const mask = useRef<HTMLElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const asked = page.scales ?? NOTHING_ASKED;
  const [unfolded, setUnfolded] = useState<PortalScale[]>([]);
  // Counts attempts to send while something started has no answer yet.
  const [attempts, setAttempts] = useState(0);
  const unfinished = asked.filter((scale) => unanswered(draft.scales[scale]));
  const visits = useMemo(
    () =>
      page.visits
        .filter((v) => visitTime(v) > now)
        .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)),
    [page.visits, now],
  );
  const times = useMemo(
    () => page.times?.slots.filter((slot) => visitTime(slot) > now) ?? [],
    [page.times, now],
  );
  const previous = draftFrom(session);
  const changed =
    previous.note !== draft.note ||
    previous.work !== draft.work ||
    !sameTime(previous.request, draft.request) ||
    previous.answers.length !== draft.answers.length ||
    draft.answers.some(
      (a) => !previous.answers.some((b) => a.key === b.key && a.status === b.status),
    ) ||
    !sameDrafts(asked, previous.scales, draft.scales);
  const hasContent =
    draft.work.trim() ||
    draft.note.trim() ||
    draft.answers.some((a) => visits.some((v) => v.key === a.key)) ||
    times.some((slot) => sameTime(slot, draft.request)) ||
    asked.some((scale) => draft.scales[scale]);
  const frozen = stale || pending === 'send' || pending === 'review';
  const current = reply?.publishedAt === page.publishedAt;

  const finish = useCallback(
    (reason: Gate) => {
      mounted.current = false;
      close(reason);
    },
    [close],
  );
  function active(latest = access) {
    if (!mounted.current || !isCurrent()) return false;
    if (!valid(access) || !valid(latest)) finish('expired');
    else if (Date.now() >= deadline.current) finish('idle');
    return mounted.current;
  }

  function send() {
    if (unfinished.length) {
      setUnfolded(unfinished);
      setAttempts(attempts + 1);
    } else void perform('send');
  }
  useEffect(() => {
    const question = attempts && form.current?.querySelector('[data-missing]');
    if (!question) return;
    // Safari brings a focused field into view later, unless anything else moves the page meanwhile.
    question.querySelector('input')?.focus({ preventScroll: true });
    question.scrollIntoView?.({ block: 'center' });
  }, [attempts]);

  // Serialize checks and replies. A fresh revision is required immediately
  // before sending. The relay checks it again atomically with the write.
  async function perform(kind: 'check' | 'review' | 'send') {
    if (inFlight.current || document.hidden || !active()) return;
    if (kind === 'send' && (!changed || !hasContent || stale)) return;
    const epoch = visibilityEpoch.current;
    const visible = () => !document.hidden && visibilityEpoch.current === epoch;
    inFlight.current = true;
    setPending(kind);
    try {
      const latest = await access.refresh();
      if (!active(latest) || !visible()) return;
      setPrivacy(undefined);
      const newPage = JSON.stringify(latest.session.page) !== JSON.stringify(page);
      const updated =
        latest.session.revision !== session.revision ||
        newPage ||
        latest.session.reply?.sentAt !== reply?.sentAt;
      if (updated && kind !== 'review') {
        setStale(true);
        // Hide withdrawn content immediately. Preserve the local draft until
        // the patient chooses to review the newly published version.
        if (newPage) setWithdrawn(true);
        setFailure('');
        return;
      }
      if (kind === 'review') {
        if (updated) {
          if (changed) setSaved({ note: draft.note, work: draft.work });
          setAccess(latest);
          const next = draftFrom(latest.session);
          const unsent = unsentDrafts(
            latest.session.page.scales ?? NOTHING_ASKED,
            draft.scales,
            previous.scales,
          );
          // Still offered: what was chosen and not sent stays chosen.
          const wanted = latest.session.page.times?.slots.find((s) => sameTime(s, draft.request));
          setDraft({
            ...next,
            scales: { ...next.scales, ...unsent },
            request: wanted ?? next.request,
          });
          setUnfolded([]);
          setAttempts(0);
          heading.current?.focus();
        }
        setStale(false);
        setWithdrawn(false);
      }
      if (kind === 'send') {
        if (document.hidden) return;
        const upcoming = page.visits.filter((v) => visitTime(v) > Date.now());
        const chosen = draft.request;
        if (chosen && visitTime(chosen) <= Date.now()) {
          setNow(Date.now());
          setDraft({ ...draft, request: undefined });
          setFailure('Ora aleasă a trecut. Alege alta înainte de a trimite.');
          return;
        }
        if (upcoming.length !== visits.length) {
          setNow(Date.now());
          setFailure('O programare a început. Verifică răspunsul înainte de a trimite.');
          return;
        }
        const sentAt = new Date().toISOString();
        const earlier = (current && reply.scales) || [];
        const scales = filledFrom(asked, draft.scales, earlier, sentAt);
        const next = await latest.send({
          work: draft.work,
          note: draft.note,
          answers: draft.answers.filter((a) => upcoming.some((v) => v.key === a.key)),
          publishedAt: page.publishedAt,
          sentAt,
          ...(scales.length > 0 && { scales }),
          ...(chosen && { request: { date: chosen.date, time: chosen.time } }),
        });
        if (!active(next) || !visible()) return;
        setAccess(next);
        setDraft(draftFrom(next.session));
        setSaved(undefined);
        setUnfolded([]);
      }
      setFailure('');
    } catch (error) {
      if (!active()) return;
      const reason = issue(error);
      if (reason === 'denied' || reason === 'invalid') return finish('expired');
      if (!visible()) return;
      if (kind === 'check') setPrivacy('retry');
      if (reason === 'stale') setStale(true);
      else
        setFailure(
          reason === 'limit'
            ? 'Așteaptă câteva minute și încearcă din nou.'
            : 'Nu am putut verifica portalul. Verifică internetul și încearcă din nou.',
        );
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(undefined);
    }
  }

  const check = useEffectEvent(() => {
    if (!active()) return;
    setNow(Date.now());
    if (!document.hidden) void perform('check');
  });
  const activity = useEffectEvent(() => {
    if (!document.hidden && active()) deadline.current = Date.now() + MAX_IDLE;
  });
  const onExpiry = useEffectEvent(() => active());
  useEffect(() => {
    // A check that began before the tab was hidden cannot unmask it.
    // Wait for that request to settle, then start a new one.
    if (privacy !== 'check' || pending) return;
    let live = true;
    queueMicrotask(() => {
      if (live) check();
    });
    return () => {
      live = false;
    };
  }, [privacy, pending]);
  useEffect(() => {
    mounted.current = true;
    deadline.current = Date.now() + MAX_IDLE;
    heading.current?.focus();
    const visibility = () => {
      visibilityEpoch.current++;
      if (mask.current) mask.current.hidden = true;
      if (onExpiry()) setPrivacy(document.hidden ? 'hidden' : 'check');
    };
    const leave = () => finish('idle');
    const interaction = ['keydown', 'input', 'pointerdown', 'scroll'];
    for (const event of interaction) document.addEventListener(event, activity, true);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', leave);
    const tick = window.setInterval(check, REFRESH);
    let timer: number;
    function schedule() {
      if (!onExpiry()) return;
      timer = window.setTimeout(
        schedule,
        Math.max(1, Math.min(deadline.current, Date.parse(session.expiresAt)) - Date.now()),
      );
    }
    schedule();
    return () => {
      mounted.current = false;
      for (const event of interaction) document.removeEventListener(event, activity, true);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', leave);
      window.clearInterval(tick);
      window.clearTimeout(timer);
    };
  }, [finish, session.expiresAt]);
  const review = (
    <Banner
      tone="warning"
      title="Portalul s-a actualizat"
      action={
        <Button
          loading={pending === 'review'}
          isDisabled={!!pending}
          onPress={() => void perform('review')}
        >
          Vezi versiunea nouă
        </Button>
      }
    >
      Verifică noua versiune înainte de a trimite. Vei putea consulta separat textul netrimis.
    </Banner>
  );
  if (privacy === 'check' || privacy === 'retry' || withdrawn) {
    return (
      <section key="checking" className="tf-guest-panel">
        <Brand exit={() => finish('logout')} />
        <div className="tf-guest-body">
          <h1>Portalul tău</h1>
          {privacy === 'check' ? (
            <p role="status">Se verifică accesul…</p>
          ) : privacy === 'retry' ? (
            <Banner
              tone="warning"
              action={
                <Button isDisabled={!!pending} onPress={() => setPrivacy('check')}>
                  Reîncearcă
                </Button>
              }
            >
              {failure}
            </Banner>
          ) : (
            <>
              {review}
              {failure && <p role="alert">{failure}</p>}
            </>
          )}
        </div>
      </section>
    );
  }
  return (
    <section
      ref={mask}
      hidden={privacy === 'hidden'}
      className={
        'tf-guest-panel tf-guest-open' +
        ((visits.length || times.length) && page.worksheet ? ' tf-guest-wide' : '')
      }
    >
      <Brand exit={() => finish('logout')} />
      <div className="tf-guest-body">
        <h1 ref={heading} tabIndex={-1}>
          Portalul tău
        </h1>
        <ReadLater />
        {page.message && (
          <section className="tf-guest-letter">
            <h2>De la terapeut</h2>
            <p>{page.message}</p>
          </section>
        )}
        {reply && !current && (
          <EarlierText
            title={'Ultimul răspuns · ' + dateTime.format(new Date(reply.sentAt))}
            text={reply}
            visits={visits}
          />
        )}
        {saved && <EarlierText title="Text netrimis din versiunea anterioară" text={saved} />}
        {stale && review}
        <form
          ref={form}
          className="tf-guest-reply"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <div className="tf-guest-columns">
            {visits.length > 0 && (
              <VisitChoices
                visits={visits}
                answers={draft.answers}
                disabled={frozen}
                onChange={(answers) => setDraft({ ...draft, answers })}
              />
            )}
            {page.times && times.length > 0 && (
              <TimeChoices
                slots={times}
                duration={page.times.duration}
                chosen={draft.request}
                disabled={frozen}
                onChange={(request) => setDraft({ ...draft, request })}
              />
            )}
            {page.worksheet && (
              <section className="tf-guest-sheet">
                <h2>
                  <Icon name="fileText" />
                  {page.worksheet.title}
                </h2>
                <p>{page.worksheet.body}</p>
                <AutoGrowTextarea
                  label="Răspuns la fișă"
                  value={draft.work}
                  rows={5}
                  maxLength={4500}
                  readOnly={frozen}
                  onChange={(work) => setDraft({ ...draft, work })}
                  description={draft.work.length > 4200 ? draft.work.length + ' / 4500' : undefined}
                />
              </section>
            )}
            {!visits.length &&
              !times.length &&
              !page.worksheet &&
              !page.message &&
              !asked.length && <p>Nu ai programări viitoare în portal.</p>}
          </div>
          {asked.length > 0 && (
            <div className="tf-guest-scales">
              {asked.map((scale) => (
                <Questionnaire
                  key={scale}
                  scale={scale}
                  draft={draft.scales[scale]}
                  open={unfolded.includes(scale)}
                  missing={attempts > 0}
                  disabled={frozen}
                  onOpen={(open) =>
                    setUnfolded(
                      open ? [...unfolded, scale] : unfolded.filter((other) => other !== scale),
                    )
                  }
                  onChange={(next) => {
                    const scales = { ...draft.scales, [scale]: next };
                    setDraft({ ...draft, scales });
                    if (!asked.some((other) => unanswered(scales[other]))) setAttempts(0);
                  }}
                />
              ))}
            </div>
          )}
          <AutoGrowTextarea
            label="Mesaj pentru terapeut"
            placeholder="Scrie un mesaj, dacă dorești…"
            rows={3}
            maxLength={1000}
            value={draft.note}
            readOnly={frozen}
            onChange={(note) => setDraft({ ...draft, note })}
            description={draft.note.length > 850 ? draft.note.length + ' / 1000' : undefined}
          />
          {failure && (
            <Banner
              tone="warning"
              action={
                <Button isDisabled={!!pending} onPress={() => void perform('check')}>
                  Reîncearcă
                </Button>
              }
            >
              {failure}
            </Banner>
          )}
          {attempts > 0 && unfinished.length > 0 && (
            <div role="alert" className="tf-guest-unfinished">
              {unfinished.map((scale) => {
                const left = unanswered(draft.scales[scale]);
                return (
                  <p key={scale}>
                    La {SCALE_FORMS[scale].name}{' '}
                    {left === 1 ? 'a rămas o întrebare' : `mai sunt ${left} întrebări`} fără
                    răspuns.
                  </p>
                );
              })}
              <p>Răspunde la toate sau golește chestionarul, iar restul se trimite fără el.</p>
            </div>
          )}
          <div className="tf-guest-submit">
            <p role="status">
              {stale ? (
                'Verifică noua versiune de la începutul paginii.'
              ) : current && !changed ? (
                <>
                  <Icon name="checkCircle" /> Răspuns trimis ·{' '}
                  {dateTime.format(new Date(reply.sentAt))}
                </>
              ) : reply ? (
                'Noul răspuns îl va înlocui pe cel trimis anterior.'
              ) : (
                'Trimite doar ce ai ales și ce ai completat.'
              )}
            </p>
            <Button
              variant="primary"
              type="submit"
              size="lg"
              isDisabled={!changed || !hasContent || stale || !!pending}
              loading={pending === 'send'}
            >
              {reply ? 'Actualizează răspunsul' : 'Trimite răspunsul'}
            </Button>
          </div>
        </form>
        <p className="tf-guest-hint">
          <Icon name="lock" />
          După 5 minute de inactivitate, portalul se blochează și șterge ce nu ai trimis.
        </p>
      </div>
    </section>
  );
}

export function PortalPage() {
  const secret = useRef<string | null | undefined>(undefined);
  const generation = useRef(0);
  const [version, setVersion] = useState(0);
  const [gate, setGate] = useState<Gate>();
  const [access, setAccess] = useState<Access>();
  useEffect(() => {
    // Reopening an invitation may change only the fragment, even if it is
    // the same link. Drop open data and invalidate already pending requests.
    const reset = () => {
      setVersion(++generation.current);
      setAccess(undefined);
      secret.current = readInvite();
      setGate(secret.current ? 'ready' : 'absent');
    };
    if (secret.current === undefined) reset();
    window.addEventListener('hashchange', reset);
    return () => window.removeEventListener('hashchange', reset);
  }, []);
  const close = useCallback(
    (reason: Gate) => {
      if (version !== generation.current) return;
      if (reason !== 'idle') secret.current = null;
      setAccess(undefined);
      setGate(reason);
    },
    [version],
  );
  async function enter(code: string) {
    const token = secret.current;
    if (!token || version !== generation.current) return;
    const result = await openPatient(token, code);
    if (secret.current !== token || version !== generation.current) return;
    if (!valid(result)) return close('expired');
    setAccess(result);
  }
  return (
    <main className="tf-guest">
      <title>{'Portal · ' + t.app.name}</title>
      {access ? (
        <GuestSession
          key={version}
          access={access}
          setAccess={setAccess}
          close={close}
          isCurrent={() => generation.current === version}
        />
      ) : (
        gate && <AccessForm key={version} gate={gate} enter={enter} />
      )}
    </main>
  );
}
