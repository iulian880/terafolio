import { validFlow, type ScreenCode } from '@terafolio/shared';
import { features, type Metrics, type Row } from './metrics';

const DAY = 86400000;
const milestones = [1, 7, 30] as const;
function month(day: string) {
  return day.slice(0, 7) + '-01';
}
function monday(day: string) {
  const d = new Date(day);
  return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
}
function newCohort(day: string) {
  return { day, total: 0, returns: milestones.map((day) => ({ day, eligible: 0, returned: 0 })) };
}

/** Entry cohorts, unlike the period summary, are grouped by their starting day. */
export function cohorts(rows: Row[], today: string) {
  const monthly = rows.length > 90;
  const groups = new Map<string, ReturnType<typeof newCohort>>();
  for (const { day, metrics } of rows) {
    if (!metrics.usage_d0) continue;
    const key = monthly ? month(day) : monday(day);
    const group = groups.get(key) ?? newCohort(key);
    group.total += metrics.usage_d0;
    for (const result of group.returns) {
      if (Date.parse(day) + result.day * DAY >= Date.parse(today)) continue;
      result.eligible += metrics.usage_d0;
      result.returned += metrics['usage_d' + result.day] ?? 0;
    }
    groups.set(key, group);
  }
  return { monthly, groups: [...groups.values()].reverse() };
}

export function navigationInsights(flows: Metrics) {
  const steps: {
    label: string;
    from: ScreenCode;
    to: ScreenCode[];
    next: number;
    other: number;
    end: number;
  }[] = [
    { label: 'Înscriere → Verificare', from: 'e', to: ['f'], next: 0, other: 0, end: 0 },
    { label: 'Verificare → Acces', from: 'f', to: ['g', 'h', 'i'], next: 0, other: 0, end: 0 },
    { label: 'Acces → Bibliotecă', from: 'h', to: ['i'], next: 0, other: 0, end: 0 },
    { label: 'Dosar → Protocol', from: 'j', to: ['k'], next: 0, other: 0, end: 0 },
  ];
  let total = 0;
  const mentions: Metrics = {};
  for (const [key, n] of Object.entries(flows)) {
    if (!validFlow(key)) continue;
    const sequence = key.slice(5);
    const seen = new Set([...sequence].filter((code) => Object.hasOwn(features, code)));
    if (seen.size) total += n;
    for (const feature of seen) mentions[feature] = (mentions[feature] ?? 0) + n;
    for (const step of steps) {
      for (let i = 0; i < sequence.length; i++) {
        if (sequence[i] !== step.from) continue;
        const after = sequence[i + 1];
        if (!after) step.end += n;
        else if (step.to.some((code) => after === code)) step.next += n;
        else step.other += n;
      }
    }
  }
  return { total, mentions, steps };
}

export const deviceLabels = { phone: 'Telefon', tablet: 'Tabletă', other: 'Alte dispozitive' };
const blank = () => ({
  boot: 0,
  render: 0,
  promise: 0,
  runtime: 0,
  resource: 0,
  request: 0,
  error: 0,
});
const release = (version: string, day: string) => ({
  version,
  first: day,
  last: day,
  counts: blank(),
  devices: { phone: blank(), tablet: blank(), other: blank() },
});
export function releases(rows: Row[]) {
  const results = new Map<string, ReturnType<typeof release>>();
  for (const { day, metrics } of rows) {
    for (const [key, n] of Object.entries(metrics)) {
      const match =
        /^(app|api)_(\d{8}[a-z])_(boot|runtime|resource|promise|render|request|error)_(phone|tablet|other)$/.exec(
          key,
        );
      if (!n || !match?.[2]) continue;
      const kind = match[3] as keyof ReturnType<typeof blank>;
      if ((match[1] === 'api') !== (kind === 'request' || kind === 'error')) continue;
      const device = match[4] as keyof typeof deviceLabels;
      const row = results.get(match[2]) ?? release(match[2], day);
      row.last = day;
      row.counts[kind] += n;
      row.devices[device][kind] += n;
      results.set(row.version, row);
    }
  }
  return [...results.values()].sort((a, b) => b.version.localeCompare(a.version));
}
export function incidents(counts: ReturnType<typeof blank>) {
  return counts.runtime + counts.promise + counts.render + counts.resource;
}

export function estimateMonthlyCost(bytes: number, raw: string) {
  const input = raw.trim();
  if (!/^\d{1,7}([.,]\d{1,6})?$/.test(input)) return null;
  return (bytes / 1024 ** 3) * Number(input.replace(',', '.'));
}
