import type { SiteReport } from '@terafolio/shared';
import { usageSummary } from './metrics';

const number = new Intl.NumberFormat('ro-RO').format;
export const percent = (n: number, total: number) =>
  total ? ((100 * n) / total).toLocaleString('ro-RO', { maximumFractionDigits: 1 }) + '%' : '—';

export function Snapshot({ report }: { report: SiteReport }) {
  const { dau, wau, mau, total, verified } = report.accounts;
  if (dau == null || mau == null) return null;
  const since = report.days.find(({ metrics }) => metrics.usage_started)?.day;
  return (
    <section className="stats-snapshot" aria-label="Activitate la zi" data-week={wau != null}>
      <dl>
        <div>
          <dt>Conturi</dt>
          <dd>{number(total)}</dd>
          <dd className="stats-note">
            {number(verified)} {verified === 1 ? 'confirmat' : 'confirmate'}
          </dd>
        </div>
        <div>
          <dt>Active azi</dt>
          <dd>{number(dau)}</dd>
          <dd className="stats-note">DAU</dd>
        </div>
        {wau != null && (
          <div>
            <dt>Active · 7 zile</dt>
            <dd>{number(wau)}</dd>
            <dd className="stats-note">WAU</dd>
          </div>
        )}
        <div>
          <dt>Active · 30 zile</dt>
          <dd>{number(mau)}</dd>
          <dd className="stats-note">MAU</dd>
        </div>
        <div>
          <dt>DAU / MAU</dt>
          <dd>
            {percent(dau, mau)}
            <svg aria-hidden="true" viewBox="0 0 42 42">
              <circle cx="21" cy="21" r="18" opacity=".16" />
              <circle
                cx="21"
                cy="21"
                r="18"
                pathLength="100"
                strokeDasharray={String(mau ? (100 * dau) / mau : 0) + ' 100'}
              />
            </svg>
          </dd>
        </div>
      </dl>
      <p>
        Conturi distincte cu aplicația vizibilă
        {since
          ? ' din ' + new Date(since).toLocaleDateString('ro-RO', { timeZone: 'UTC' })
          : ''}.{' '}
        <a href="#stats-report">
          Vezi evoluția <span aria-hidden="true">↓</span>
        </a>
      </p>
    </section>
  );
}

function Portion({ label, count, total }: { label: string; count: number; total: number }) {
  return (
    <div>
      <dt>
        {label}
        {total > 0 && (
          <small>
            {' '}
            · {number(count)} din {number(total)}
          </small>
        )}
      </dt>
      <dd>{total ? percent(count, total) : <small>Fără date</small>}</dd>
      {total > 0 && <progress aria-label={label} max={total} value={count} />}
    </div>
  );
}

export function Usage({ report, length }: { report: SiteReport; length: number }) {
  const { verified, activated, abandoned, retention } = usageSummary(report, length);
  return (
    <>
      <section className="stats-group">
        <h2>Activare în prima săptămână</h2>
        <p>
          Din conturile existente, câte au folosit aplicația în primele șapte zile de la confirmarea
          emailului?
        </p>
        <dl>
          <Portion label="Activare" count={activated} total={verified} />
          <Portion label="Abandon estimat" count={abandoned} total={verified} />
        </dl>
        <p>Lipsa utilizării observate poate indica abandonul sau raportarea dezactivată.</p>
      </section>
      <section className="stats-group">
        <h2>Retenție</h2>
        <p>Câte conturi au revenit în ziua indicată după prima utilizare observată?</p>
        <dl>
          {retention.map(({ day, total, returned }) => (
            <Portion key={day} label={'Ziua ' + day} count={returned} total={total} />
          ))}
        </dl>
      </section>
      <p className="stats-scope">
        Calculăm activarea și retenția doar pentru intervalele încheiate{' '}
        {length ? 'în ultimele ' + length + ' zile complete' : 'până ieri'}.
      </p>
    </>
  );
}
