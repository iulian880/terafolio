import {
  formatDossierNumber,
  formatProtocolNumber,
  scaleSeverity,
  type ClientData,
  type ScaleKind,
  type ScaleResultData,
  type ScaleSeverity,
  type SessionData,
} from '@dc/shared';
import { Document, Page, Text, View, pdf } from '@react-pdf/renderer';
import { fmtDate, t } from '../text/ro';
import { registerPdfFonts } from './fonts';

const navy = '#1b3a5c';
const wine = '#8c1d40';
const rule = '#c3ced8';

const SCALE_LABELS: Record<ScaleKind, string> = {
  phq9: 'PHQ-9',
  gad7: 'GAD-7',
  stres10: 'Stres 1–10',
};
const SCALE_MAX: Record<ScaleKind, number> = { phq9: 27, gad7: 21, stres10: 10 };
const SEVERITY: Record<ScaleSeverity, string> = {
  minima: t.scales.severity.minimal,
  usoara: t.scales.severity.mild,
  moderata: t.scales.severity.moderate,
  moderat_severa: t.scales.severity.moderately_severe,
  severa: t.scales.severity.severe,
};

export interface SupervisionPdfInput {
  client: ClientData;
  /** Picked protocols in reading order. Payment fields are never rendered. */
  sessions: readonly SessionData[];
  scales: readonly ScaleResultData[];
  includePlan: boolean;
  includeScales: boolean;
}

const isoToRo = (iso: string) => iso.split('-').reverse().join('.');

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: 14 }}>
      <Text
        minPresenceAhead={40}
        style={{
          fontSize: 12.5,
          fontWeight: 700,
          color: navy,
          borderBottom: '0.75pt solid ' + rule,
          paddingBottom: 3,
          marginBottom: 6,
        }}
      >
        {title}
      </Text>
      {children}
    </View>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ marginBottom: 6 }} wrap>
      <Text style={{ fontSize: 9.5, fontWeight: 700, color: navy }}>{label}</Text>
      <Text style={{ lineHeight: 1.35 }} orphans={2} widows={2}>
        {value.trim() || t.supervision.pdfEmptyField}
      </Text>
    </View>
  );
}

export async function buildSupervisionPdf(input: SupervisionPdfInput): Promise<Blob> {
  if (input.client.numberProvisional || input.sessions.some((s) => s.protocolProvisional))
    throw Error('provisional');
  registerPdfFonts();
  return pdf(supervisionDocument(input)).toBlob();
}

/** The react-pdf tree; exported so tests can assert exactly which text is rendered. */
export function supervisionDocument(input: SupervisionPdfInput) {
  const { client, sessions, scales } = input;
  const s = t.supervision;
  const f = t.dossier.fields;
  const label = formatDossierNumber(client.number) + ' · ' + client.code;
  const general: [string, string][] = [
    [f.code, client.code],
    ['Dosar', formatDossierNumber(client.number)],
    [f.status, t.library.status[client.status]],
    [f.age, client.age === null ? s.pdfEmptyField : String(client.age)],
    [f.startDate, isoToRo(client.startDate)],
    [f.frequency, t.library.frequency[client.frequency]],
  ];
  const plan: [string, string][] = [
    [t.dossier.plan.goals, client.planGoals],
    [t.dossier.plan.approach, client.planApproach],
    [t.dossier.plan.evolution, client.planEvolution],
    [t.dossier.plan.followUp, client.planFollowUp],
  ];
  const questions = ['q1', 'q2', 'q3', 'q4', 'q5'] as const;
  return (
    <Document title={s.pdfHeading} language="ro">
      <Page
        size="A4"
        wrap
        style={{
          padding: 40,
          paddingBottom: 62,
          fontFamily: 'Source Sans 3',
          fontSize: 10.5,
          color: '#182d42',
        }}
      >
        <View wrap={false} style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 17, fontWeight: 700, color: navy }}>{s.pdfHeading}</Text>
            <Text style={{ color: wine, marginTop: 2 }}>{s.pdfAnonymous}</Text>
          </View>
          <View style={{ border: '1.5pt solid ' + wine, color: wine, padding: 7 }}>
            <Text style={{ fontFamily: 'Source Code Pro', fontSize: 13 }}>{label}</Text>
          </View>
        </View>

        <Section title={s.pdfGeneral}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {general.map(([k, v]) => (
              <View key={k} style={{ width: '33.33%', padding: 5, border: '0.5pt solid ' + rule }}>
                <Text style={{ fontSize: 9, fontWeight: 700, color: navy }}>{k}</Text>
                <Text>{v}</Text>
              </View>
            ))}
          </View>
          <View style={{ marginTop: 8 }}>
            <Field label={f.reason} value={client.reason} />
          </View>
        </Section>

        {input.includePlan && (
          <Section title={s.pdfPlan}>
            {plan.map(([k, v]) => (
              <Field key={k} label={k} value={v} />
            ))}
          </Section>
        )}

        <Section title={s.pdfProtocols}>
          {sessions.map((session) => (
            <View
              key={session.protocolNo + '-' + session.sessionNo}
              style={{
                marginBottom: 10,
                paddingLeft: 8,
                borderLeftWidth: 2.5,
                borderLeftColor: session.supervision ? wine : rule,
              }}
            >
              <Text minPresenceAhead={40} style={{ fontWeight: 700, color: navy }}>
                {s.pdfSession(session.sessionNo, fmtDate(session.date))} · Protocol{' '}
                {formatProtocolNumber(session.protocolNo)}
                {session.supervision ? ' · ' + s.pdfMarked : ''}
              </Text>
              {questions.map((q) => (
                <Field key={q} label={t.protocol.questions[q]} value={session[q]} />
              ))}
            </View>
          ))}
        </Section>

        {input.includeScales && scales.length > 0 && (
          <Section title={s.pdfScales}>
            <View style={{ flexDirection: 'row', borderBottom: '0.75pt solid ' + rule }}>
              {Object.values(s.pdfScaleColumns).map((h) => (
                <Text key={h} style={{ flex: 1, fontWeight: 700, color: navy, padding: 3 }}>
                  {h}
                </Text>
              ))}
            </View>
            {scales.map((r, i) => {
              const sev = scaleSeverity(r.scale, r.score);
              return (
                <View
                  key={r.date + r.scale + i}
                  wrap={false}
                  style={{ flexDirection: 'row', borderBottom: '0.5pt solid ' + rule }}
                >
                  <Text style={{ flex: 1, padding: 3 }}>{isoToRo(r.date)}</Text>
                  <Text style={{ flex: 1, padding: 3 }}>{SCALE_LABELS[r.scale]}</Text>
                  <Text style={{ flex: 1, padding: 3 }}>
                    {r.score} / {SCALE_MAX[r.scale]}
                  </Text>
                  <Text style={{ flex: 1, padding: 3 }}>
                    {sev ? SEVERITY[sev] : s.pdfEmptyField}
                  </Text>
                </View>
              );
            })}
          </Section>
        )}

        <View
          fixed
          style={{
            position: 'absolute',
            bottom: 22,
            left: 40,
            right: 40,
            borderTop: '0.5pt solid ' + rule,
            paddingTop: 5,
            fontSize: 9,
            color: navy,
            flexDirection: 'row',
            justifyContent: 'space-between',
          }}
        >
          <Text>{label}</Text>
          <Text render={({ pageNumber, totalPages }) => t.pdf.pageOf(pageNumber, totalPages)} />
        </View>
      </Page>
    </Document>
  );
}
