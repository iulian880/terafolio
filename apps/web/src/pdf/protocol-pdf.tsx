import { type SessionData, type ClientData } from '@terafolio/shared';
import { Document, Image, Page, Text, View, pdf } from '@react-pdf/renderer';
import header from './accpi/antet.jpg?inline';
import { formLabels } from '../features/protocol/accpi';
import { registerPdfFonts } from './fonts';
import { fmtDate, t } from '../text/ro';

const navy = '#1b3a5c';
const wine = '#8c1d40';
const boxes = [
  ['q1', '#e8f5f2', '#0f9aa0'],
  ['q2', '#f1ecf8', '#6b3fa0'],
  ['q3', '#e9f0f8', '#1f4e79'],
  ['q4', '#fff6e6', '#d9701a'],
  ['q5', '#fbeaf0', wine],
] as const;

interface ProtocolPdf {
  session: SessionData;
  client?: ClientData;
  practiceName: string;
  /** Decrypted practice logo (PNG/JPEG); the ACCPI emblem is drawn when absent. */
  logo?: { bytes: Uint8Array; mime: string } | null;
}

/** data: URI for react-pdf, decoded in memory (no network fetch, CSP-neutral). */
export function logoDataUri(logo: { bytes: Uint8Array; mime: string }): string {
  let binary = '';
  for (let i = 0; i < logo.bytes.length; i += 0x8000)
    binary += String.fromCharCode(...logo.bytes.subarray(i, i + 0x8000));
  return 'data:' + logo.mime + ';base64,' + btoa(binary);
}

export async function buildProtocolPdf({
  session,
  client,
  practiceName,
  logo,
}: ProtocolPdf): Promise<Blob> {
  if (session.protocolProvisional || client?.numberProvisional) throw Error('provisional');
  registerPdfFonts();
  const p = t.protocol;
  const labels = formLabels(session);
  const meta = [
    [p.meta.date, fmtDate(session.date)],
    [p.meta.therapist, session.therapistName],
    [p.meta.clientId, labels.formClientId],
    [p.meta.sessionNo, labels.sessionLabel],
  ] as const;
  const wideCells = meta.some(([, value]) => value.length > 26 || /\S{14}/u.test(value));
  return pdf(
    <Document title={p.title} language="ro">
      <Page
        size="A4"
        wrap
        style={{
          padding: 40,
          paddingBottom: 62,
          fontFamily: 'Source Sans 3',
          fontSize: 11,
          color: '#182d42',
        }}
      >
        <View wrap={false}>
          <Image
            src={logo ? logoDataUri(logo) : header}
            style={{
              width: logo ? 80 : 438,
              height: logo ? 54 : 86,
              objectFit: 'contain',
              alignSelf: 'center',
            }}
          />
          <View style={{ flexDirection: 'row', alignItems: 'center', color: navy, marginTop: 4 }}>
            <Text style={{ flex: 1, fontSize: 16, fontWeight: 700 }}>{p.title}</Text>
            <View
              style={{
                border: '0.75pt solid #a9bfcc',
                backgroundColor: '#f3f6f7',
                color: wine,
                padding: 5,
                minWidth: 112,
                maxWidth: 170,
                textAlign: 'center',
              }}
            >
              <Text style={{ fontWeight: 700, fontSize: 10 }}>{p.numberBoxLabel}</Text>
              <Text style={{ fontFamily: 'Source Code Pro', fontSize: 12 }}>
                {labels.protocolLabel}
              </Text>
            </View>
          </View>
          <Text
            style={{
              transform: 'skewX(-10deg)',
              textAlign: 'center',
              fontSize: 10,
              color: navy,
              marginTop: 4,
            }}
          >
            {p.documentSubtitle(session.durationMin)}
          </Text>
        </View>
        <View wrap={false} style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 10 }}>
          {meta.map(([label, value]) => (
            <View
              key={label}
              style={{
                width: wideCells ? '50%' : '25%',
                padding: 6,
                backgroundColor: '#f7f9fa',
                border: '0.5pt solid #c3ced8',
              }}
            >
              <Text style={{ color: navy, fontSize: 10, fontWeight: 700 }}>{label}</Text>
              <Text>{value.replace(/\S{24}(?=\S)/gu, '$&\n')}</Text>
            </View>
          ))}
        </View>
        {boxes.map(([field, backgroundColor, borderLeftColor]) => (
          <View
            key={field}
            wrap
            style={{
              backgroundColor,
              borderLeftColor,
              borderLeftWidth: 3,
              marginTop: 9,
              padding: 8,
            }}
          >
            <Text minPresenceAhead={30} style={{ fontWeight: 700, color: navy, marginBottom: 4 }}>
              {p.questions[field]}
            </Text>
            <Text
              minPresenceAhead={18}
              style={{ fontSize: 9.5, color: '#435365', marginBottom: 5 }}
            >
              {p.guidance[field]}
            </Text>
            <Text style={{ lineHeight: 1.35 }} orphans={2} widows={2}>
              {session[field] || ' '}
            </Text>
          </View>
        ))}
        <View
          fixed
          style={{
            position: 'absolute',
            bottom: 22,
            left: 40,
            right: 40,
            borderTop: '0.5pt solid #c3ced8',
            paddingTop: 5,
            fontSize: 9,
            color: navy,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <Text style={{ maxWidth: 220, maxLines: 1, textOverflow: 'ellipsis' }}>
            {practiceName}
          </Text>
          {session.editedAfterFinalizeAt !== null && (
            <Text style={{ color: wine }}>
              {p.editedAfterFinalizeFooter(fmtDate(session.editedAfterFinalizeAt))}
            </Text>
          )}
          <Text render={({ pageNumber, totalPages }) => t.pdf.pageOf(pageNumber, totalPages)} />
        </View>
      </Page>
    </Document>,
  ).toBlob();
}
