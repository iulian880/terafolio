import type { SiteReport } from '@dc/shared';

export type Metrics = Record<string, number>;
export type Row = SiteReport['days'][number];
export const referrers = {
  source_google: 'Google',
  source_bing: 'Bing',
  source_other_search: 'Alte motoare',
  source_social: 'Rețele sociale',
  source_github: 'GitHub',
  source_direct: 'Direct sau necunoscut',
  source_other: 'Alte site-uri',
  source_internal: 'Navigare internă',
};
export const ai = {
  source_chatgpt: 'ChatGPT',
  source_perplexity: 'Perplexity',
  source_claude: 'Claude',
  source_gemini: 'Gemini',
  source_copilot: 'Copilot',
};
export const bots = {
  bot_openai: 'OpenAI',
  bot_claude: 'Claude',
  bot_perplexity: 'Perplexity',
  bot_google: 'Googlebot',
  bot_bing: 'Bingbot',
  bot_other: 'Alți roboți',
};
export const devices = {
  device_phone: 'Telefon',
  device_tablet: 'Tabletă',
  device_other: 'Calculator sau alt dispozitiv',
};
export const pages = {
  view_home: 'Prezentare',
  view_protocol: 'Ghid ACCPI',
  view_calendar: 'Ghid programări',
  view_offline: 'Ghid offline',
  view_privacy: 'Confidențialitate',
  view_terms: 'Termeni',
  view_agreement: 'Acord de prelucrare',
};
export const interests = {
  binder_protocol: 'Protocol ACCPI',
  binder_programari: 'Programări',
  binder_plati: 'Plăți',
  binder_scale: 'Scale clinice',
  binder_supervizare: 'Supervizare',
  binder_securitate: 'Securitate',
};
export const engagement = {
  start_top: 'Creare cont · sus',
  start_bottom: 'Creare cont · jos',
  start_guide: 'Creare cont · ghid',
  signin: 'Am deja cont',
  protection: 'Protecția datelor',
  faq: 'Răspunsuri deschise',
};
export const discovery = {
  file_sitemap: 'sitemap.xml',
  file_robots: 'robots.txt',
  file_llms: 'llms.txt',
};
export const service = {
  login: 'Autentificări reușite',
  login_denied: 'Autentificări respinse',
  secured: 'Activări 2FA',
  recovered: 'Recuperări de cont',
  push: 'Sincronizări trimise',
  pull: 'Sincronizări primite',
  sync_error: 'Erori la sincronizare',
};
export const status = {
  requests: 'Cereri API',
  slow: 'Cel puțin o secundă',
  limited: 'Limitate (429)',
  rejected: 'Alte răspunsuri 4xx',
  errors: 'Erori server (5xx)',
};
export const indicators = {
  views: 'Afișări',
  ai: 'Din asistenți AI',
  starts: 'Clicuri creare cont',
  registered: 'Conturi create',
};
export const pipeline = {
  views: 'Afișări publice',
  starts: 'Clicuri creare cont',
  registered: 'Conturi create',
  verified: 'Emailuri confirmate',
};
const labels: Record<string, string> = {
  ...pipeline,
  ...indicators,
  ...ai,
  ...referrers,
  ...bots,
  ...pages,
  ...engagement,
  ...discovery,
  ...interests,
  ...devices,
  ...status,
  ...service,
  html: 'Cereri HTML',
  time_ms: 'Timp API cumulat (ms)',
};

export function sum(metrics: Metrics, keys: object) {
  return Object.keys(keys).reduce((n, k) => n + (metrics[k] ?? 0), 0);
}
export function totals(rows: Row[]) {
  const result: Metrics = {};
  for (const { metrics } of rows) {
    for (const [key, value] of Object.entries(metrics)) result[key] = (result[key] ?? 0) + value;
  }
  return result;
}
export function series(report: SiteReport, length: number, offset = 0): Row[] {
  const lookup = new Map(report.days.map((d) => [d.day, d.metrics]));
  if (length === 0)
    length = Math.max(
      1,
      1 + (Date.parse(report.today) - Date.parse(report.days[0]?.day ?? report.today)) / 86400000,
    );
  return Array.from({ length }, (_, i) => {
    const day = new Date(Date.parse(report.today) - (offset + length - i - 1) * 86400000)
      .toISOString()
      .slice(0, 10);
    const m = lookup.get(day) ?? {};
    return {
      day,
      metrics: {
        ...m,
        views: sum(m, pages),
        ai: sum(m, ai),
        starts: sum(m, { start_top: 1, start_bottom: 1, start_guide: 1 }),
      },
    };
  });
}
export function monthly(rows: Row[]) {
  const buckets = new Map<string, Row[]>();
  for (const row of rows) {
    const month = row.day.slice(0, 7) + '-01';
    if (!buckets.has(month)) buckets.set(month, []);
    buckets.get(month)?.push(row);
  }
  return Array.from(buckets, ([day, group]) => ({ day, metrics: totals(group) }));
}
export function csv(rows: Row[], since: string) {
  const keys = Object.keys(labels);
  const lines = [
    ['Data', ...Object.values(labels)],
    ...rows.map((row) => [
      row.day,
      ...keys.map((k) =>
        row.day < since && k !== 'registered' && k !== 'verified'
          ? ''
          : String(row.metrics[k] ?? 0),
      ),
    ]),
  ];
  return '\uFEFF' + lines.map((line) => line.join(';')).join('\r\n') + '\r\n';
}
