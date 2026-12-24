import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router';
import type { Experiments, SiteReport } from '@terafolio/shared';
import { WorkspaceShell } from '../../shell/WorkspaceShell';
import { Banner, Button, Icon, Spinner } from '../../ui';
import { downloadBlob } from '../../lib/download';
import { useSession } from '../auth/auth-state';
import { getSiteReport } from '../settings/account-api';
import {
  ai,
  bots,
  csv,
  devices,
  discovery,
  engagement,
  features,
  indicators,
  interests,
  pages,
  pipeline,
  popularity,
  referrers,
  series,
  service,
  status,
  sum,
  totals,
  type Metrics,
  type Row,
} from './metrics';
import './analytics.css';
import { Paths } from './Paths';
import { LivePanel, OnlineAccountsPanel } from './LivePanel';
import { RegisteredAccountsPanel } from './RegisteredAccountsPanel';
import { monthly } from './metrics';
import { Snapshot, Usage, percent } from './Usage';
import { AdminGate } from './AdminGate';
import { Adoption, Cohorts, Steps, ExperimentsPanel, voteLabels } from './BusinessPanels';
import { ReleasePanel, Storage } from './Operations';

const number = new Intl.NumberFormat('ro-RO').format;
const dayLabel = new Intl.DateTimeFormat('ro-RO', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
}).format;
const fullDate = (day: string) =>
  new Date(day).toLocaleDateString('ro-RO', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

export function AnalyticsScreen() {
  const me = useSession((s) => s.me);
  if (!me?.canViewAnalytics) return <Navigate to="/setari/profil" replace />;
  return (
    <WorkspaceShell>
      <AdminGate key={me.userId} required={!!me.analyticsStepUp}>
        <PrivateAnalytics viewer={me.email} />
      </AdminGate>
    </WorkspaceShell>
  );
}

function PrivateAnalytics({ viewer }: { viewer: string }) {
  const [report, setReport] = useState<SiteReport>();
  const [reload, setReload] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let live = true;
    getSiteReport()
      .then((data) => {
        if (live) setReport(data);
      })
      .catch(() => {
        if (live) {
          setFailed(true);
          setReport(undefined);
        }
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [reload]);
  return (
    <section className="stats">
      <Link to="/setari/profil" className="stats-back">
        <Icon name="chevronLeft" />
        Profil
      </Link>
      <div className="stats-title stats-heading">
        <h1>Statistici Terafolio</h1>
        <Button
          aria-label="Actualizează statisticile"
          loading={busy}
          onPress={() => {
            setFailed(false);
            setBusy(true);
            setReload((n) => n + 1);
          }}
        >
          <Icon name="refresh" />
        </Button>
      </div>
      {report && <Snapshot report={report} />}
      <LivePanel key={reload} />
      <OnlineAccountsPanel key={'accounts-' + reload} viewer={viewer} />
      <RegisteredAccountsPanel key={'registered-' + reload} />
      {failed && (
        <Banner tone="danger">
          Nu am putut încărca statisticile. Verifică accesul la internet și reîncearcă.
        </Banner>
      )}
      {busy && !report && <Spinner label="Se încarcă statisticile" />}
      {report && <Report report={report} />}
    </section>
  );
}

type Indicator = keyof typeof indicators;
function Trend({ rows: daily, metric, line }: { rows: Row[]; metric: Indicator; line: boolean }) {
  const byMonth = daily.length > 90;
  const rows = byMonth ? monthly(daily) : daily;
  const date = (day: string) =>
    byMonth
      ? new Date(day).toLocaleDateString('ro-RO', {
          month: 'short',
          year: 'numeric',
          timeZone: 'UTC',
        })
      : dayLabel(Date.parse(day));
  const [index, setIndex] = useState(rows.length - 1);
  const max = Math.max(1, ...rows.map((row) => row.metrics[metric] ?? 0));
  const step = 1000 / rows.length;
  const width = Math.min(64, step * 0.76);
  const points =
    line && rows.length > 1
      ? rows
          .map(
            ({ metrics }, i) => `${(i + 0.5) * step},${136 - ((metrics[metric] ?? 0) / max) * 126}`,
          )
          .join(' ')
      : '';
  const selected = rows[index];
  if (!selected) return null;
  const label = date(selected.day) + ' · ' + number(selected.metrics[metric] ?? 0);
  return (
    <div className="stats-trend">
      <div className="stats-title">
        <h2>{indicators[metric]}</h2>
        <strong>{label}</strong>
      </div>
      <div className="stats-plot">
        <svg viewBox="0 0 1000 140" preserveAspectRatio="none" aria-hidden="true">
          {[10, 52, 94, 136].map((y) => (
            <path
              key={y}
              d={'M0 ' + y + ' H1000'}
              stroke="var(--color-border)"
              strokeDasharray="5 6"
            />
          ))}
          {points ? (
            <>
              <polygon
                points={`${step / 2},136 ${points} ${1000 - step / 2},136`}
                fill="currentColor"
                opacity=".11"
              />
              <polyline
                points={points}
                fill="none"
                stroke="currentColor"
                strokeLinejoin="round"
                strokeWidth="2.5"
                vectorEffect="non-scaling-stroke"
              />
            </>
          ) : (
            rows.map(({ day, metrics }, i) => {
              const height = ((metrics[metric] ?? 0) / max) * 126;
              return (
                <rect
                  key={day}
                  x={(i + 0.5) * step - width / 2}
                  width={width}
                  y={136 - height}
                  height={height}
                  rx={2}
                  fill="currentColor"
                  opacity={index === i ? 1 : 0.6}
                />
              );
            })
          )}
          {rows.length > 1 && (
            <path
              d={'M' + (index + 0.5) * step + ' 0 v140'}
              stroke="var(--color-brass)"
              strokeWidth={2}
            />
          )}
        </svg>
        {rows.length > 1 && (
          <input
            type="range"
            min={0}
            max={rows.length - 1}
            aria-label={(byMonth ? 'Luna' : 'Ziua') + ' pentru indicatorul ' + indicators[metric]}
            aria-valuetext={label}
            value={index}
            onChange={(e) => setIndex(Number(e.target.value))}
          />
        )}
      </div>
      <div className="stats-title">
        <small>{date(rows[0]?.day ?? selected.day)}</small>
        {rows.length > 1 && <small>{date(rows.at(-1)?.day ?? selected.day)}</small>}
      </div>
    </div>
  );
}

function Group({
  title,
  labels,
  values,
  note,
  rank = false,
}: {
  title: string;
  labels: Record<string, string>;
  values: Metrics;
  note?: string;
  rank?: boolean;
}) {
  const items = Object.entries(labels);
  const total = sum(values, labels);
  if (rank) items.sort(([a], [b]) => (values[b] ?? 0) - (values[a] ?? 0));
  return (
    <section className="stats-group">
      <h2>{title}</h2>
      {note && <p>{note}</p>}
      {rank && !total ? (
        <p className="stats-empty">Încă nu sunt date în această perioadă.</p>
      ) : (
        <dl>
          {items.map(([key, label]) => {
            const n = values[key] ?? 0;
            if (rank && !n) return null;
            return (
              <div key={key}>
                <dt>{label}</dt>
                <dd>
                  {number(n)}
                  {rank && <small> · {percent(n, total)}</small>}
                </dd>
                {rank && <progress aria-label={label} max={total} value={n} />}
              </div>
            );
          })}
        </dl>
      )}
    </section>
  );
}

export function Report({ report }: { report: SiteReport }) {
  const [length, setLength] = useState(30);
  const [metric, setMetric] = useState<Indicator>('views');
  const [section, setSection] = useState('Trafic');
  const [saved, setSaved] = useState<Experiments>();
  const flags =
    saved && saved.revision > (report.experiments?.revision ?? 0) ? saved : report.experiments;
  const rows = series(report, length);
  const values = totals(rows);
  const prevRows = length ? series(report, length, length) : [];
  const previous = totals(prevRows);
  const start =
    report.days.find((r) => r.metrics.tracking_started)?.day ?? report.days[0]?.day ?? report.today;
  const firstDay = rows[0]?.day ?? report.today;
  const usageSince = report.days.find((r) => r.metrics.usage_started)?.day;
  function metricStart(key: Indicator) {
    if (key === 'usage_active') return usageSince ?? report.today;
    return key === 'registered' ? (report.days[0]?.day ?? start) : start;
  }
  const chartRows = rows.filter((r) => r.day >= metricStart(metric));
  const flows = length
    ? values
    : totals([
        { day: '', metrics: values },
        { day: '', metrics: report.olderFlows },
      ]);
  const a = report.accounts;
  const avg = values.requests
    ? number(Math.round((values.time_ms ?? 0) / values.requests)) + ' ms'
    : '—';
  function download() {
    downloadBlob(
      new Blob([csv(rows, start, usageSince)], { type: 'text/csv;charset=utf-8' }),
      'Terafolio-statistici-' + firstDay + '-' + report.today + '.csv',
    );
  }
  return (
    <>
      <div className="stats-title stats-toolbar" id="stats-report">
        <div className="stats-switch" role="group" aria-label="Perioada">
          {[7, 30, 90, 0].map((n) => (
            <button key={n} type="button" aria-pressed={length === n} onClick={() => setLength(n)}>
              {n ? n + ' zile' : 'Toată perioada'}
            </button>
          ))}
        </div>
        <Button aria-label="Descarcă raportul CSV" onPress={download}>
          <Icon name="download" /> CSV
        </Button>
      </div>
      <div className="stats-panel">
        <div className="stats-kpis" role="group" aria-label="Indicator afișat în grafic">
          {(Object.keys(indicators) as Indicator[]).map((key) => {
            const n = values[key] ?? 0;
            const diff = n - (previous[key] ?? 0);
            return (
              <button
                key={key}
                type="button"
                onClick={() => setMetric(key)}
                aria-pressed={metric === key}
              >
                <span>{indicators[key]}</span>
                <strong>{key === 'usage_active' && !usageSince ? '—' : number(n)}</strong>
                {prevRows[0] && metricStart(key) <= prevRows[0].day && (
                  <small className="stats-delta">
                    {diff === 0 ? 'Fără variație' : (diff > 0 ? '+' : '') + number(diff)}
                  </small>
                )}
              </button>
            );
          })}
        </div>
        {prevRows[0] &&
          (Object.keys(indicators) as Indicator[]).some(
            (key) => metricStart(key) <= (prevRows[0]?.day ?? ''),
          ) && (
            <p className="stats-comparison">
              Diferențe față de cele {length} zile anterioare, unde avem date complete.
            </p>
          )}
        <Trend
          key={length + '-' + metric + '-' + chartRows.length}
          rows={chartRows}
          metric={metric}
          line={flags?.lineChart ?? false}
        />
        {metric === 'usage_active' && (
          <p>
            Fiecare cont vizibil adaugă o zi de utilizare pe zi calendaristică, indiferent de
            numărul dispozitivelor.
          </p>
        )}
        {(length === 0 || start > firstDay) && (
          <p>
            {length === 0 && (
              <strong>
                {fullDate(firstDay)} – {fullDate(report.today)}.{' '}
              </strong>
            )}
            Trafic și trasee din {fullDate(start)}. Pentru datele anterioare sunt disponibile doar
            înscrierile și confirmările conturilor păstrate la lansarea statisticilor.
          </p>
        )}
      </div>
      <div role="group" aria-label="Secțiunea raportului" className="stats-switch stats-sections">
        {[
          'Trafic',
          'Utilizare',
          'Trasee',
          'Interes',
          'Conturi',
          'Serviciu',
          'Versiuni',
          'Feedback',
        ].map((tab) => (
          <button
            key={tab}
            type="button"
            aria-pressed={section === tab}
            onClick={() => setSection(tab)}
          >
            {tab}
          </button>
        ))}
      </div>
      <div className="stats-groups">
        {section === 'Versiuni' && <ReleasePanel rows={rows} version={report.release} />}
        {section === 'Feedback' && (
          <>
            <Group
              title="Sugestii din Profil"
              labels={voteLabels}
              values={values}
              rank
              note={
                'Voturi în perioada aleasă · ' +
                number(sum(values, voteLabels)) +
                '. Un cont poate vota o dată la 24 de ore.'
              }
            />
            {flags && (
              <ExperimentsPanel
                key={report.experiments?.revision}
                initial={flags}
                onSave={setSaved}
              />
            )}
          </>
        )}
        {section === 'Utilizare' && (
          <>
            <Usage report={report} length={length} />
            <Cohorts rows={rows} today={report.today} />
            <Adoption flows={flows} />
            <Group
              title="Popularitatea funcțiilor"
              labels={features}
              values={popularity(flows)}
              rank
              note="Apariții în secvențele de navigare. Același ecran poate apărea de mai multe ori."
            />
            <Group
              title="Utilizare în perioadă"
              labels={{
                usage_active: 'Zile de utilizare',
                usage_d0: 'Prime utilizări observate',
                login: 'Autentificări reușite',
              }}
              values={values}
              note="Un cont activ pe două dispozitive în aceeași zi contribuie cu o singură zi de utilizare."
            />
          </>
        )}
        {section === 'Trafic' && (
          <>
            <Group
              title="Surse de trafic"
              labels={{ ...referrers, ...ai }}
              values={values}
              rank
              note="Cereri de pagini publice după sursă sau utm_source. Aplicația instalată poate afișa pagini din memoria locală."
            />
            <Group
              title="Din asistenți AI"
              labels={ai}
              values={values}
              rank
              note="Accesări cu sursă AI identificabilă. Sunt incluse și în sursele de trafic."
            />
            <Group
              title="Pagini afișate"
              labels={pages}
              values={values}
              rank
              note="Include și navigarea în aplicație între paginile publice."
            />
            <Group
              title="Dispozitive"
              labels={devices}
              values={values}
              rank
              note="Estimare pentru cererile de pagini publice."
            />
            <Group
              title="Roboți de căutare"
              labels={bots}
              values={values}
              rank
              note="Identificare după agentul declarat. O cerere nu confirmă indexarea sau citarea."
            />
            <Group
              title="Fișiere de descoperire"
              labels={discovery}
              values={values}
              note="Descărcări de la vizitatori și roboți."
            />
          </>
        )}
        {section === 'Trasee' && <Paths values={flows} length={length} />}
        {section === 'Interes' && (
          <>
            <Steps flows={flows} />
            <Group
              title="De la vizită la înscriere"
              labels={pipeline}
              values={values}
              note="Evenimente independente în perioada aleasă. Nu urmărim parcursul unei persoane."
            />
            <Group title="Interacțiuni publice" labels={engagement} values={values} rank />
            <Group
              title="Funcții explorate pe raft"
              labels={interests}
              values={values}
              rank
              note="Deschideri în prezentarea publică a aplicației."
            />
          </>
        )}
        {section === 'Conturi' && (
          <>
            <Group
              title="Conturi la zi"
              labels={{
                total: 'Conturi existente',
                verified: 'Email verificat',
                secured: 'Cu 2FA activă',
              }}
              values={{ total: a.total, verified: a.verified, secured: a.secured }}
              note="Situația actuală, independent de perioadă."
            />
            <Group
              title="Conturi cu sesiuni active"
              labels={{
                day: 'În ultimele 24 de ore',
                week: 'În ultimele 7 zile',
                month: 'În ultimele 30 de zile',
              }}
              values={{ day: a.day, week: a.week, month: a.month }}
              note="Ultimul contact autentificat, inclusiv sincronizarea în fundal. Include și sesiunile încheiate."
            />
            <Group
              title="Activitate în perioadă"
              labels={{
                registered: 'Conturi create',
                verified: 'Emailuri confirmate',
                login: 'Autentificări reușite',
                recovered: 'Recuperări de cont',
                secured: 'Activări 2FA',
              }}
              values={values}
            />
          </>
        )}
        {section === 'Serviciu' && (
          <>
            <Group
              title="Performanță API"
              labels={status}
              values={values}
              note={
                'Cereri cu eroare de server · ' +
                percent(values.errors ?? 0, values.requests ?? 0) +
                '. Durată medie pe server · ' +
                avg +
                '. Exclude verificările de sesiune, conexiunile continue și monitorizarea.'
              }
            />
            <Group title="Autentificare și sincronizare" labels={service} values={values} />
            {report.storage && <Storage data={report.storage} />}
          </>
        )}
      </div>
      <p>
        Ora României · Totaluri zilnice, fără identificatori de vizitatori. Afișările și clicurile
        pot include reveniri.
      </p>
    </>
  );
}
