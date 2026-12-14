import { formatProtocolNumber, type SessionData, type ClientData } from '@dc/shared';
import { Document, Image, Page, Text, View, pdf, Svg, Circle, Path } from '@react-pdf/renderer';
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
  const meta = [
    [p.meta.date, fmtDate(session.date)],
    [p.meta.therapist, session.therapistName],
    [p.meta.clientId, session.clientLabel],
    [p.meta.sessionNo, String(session.sessionNo)],
  ] as const;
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
        <View
          wrap={false}
          style={{ flexDirection: 'row', alignItems: 'center', color: navy, textAlign: 'center' }}
        >
          {logo ? (
            <View style={{ alignItems: 'center', width: 60 }}>
              <Image
                src={logoDataUri(logo)}
                style={{ width: 54, height: 42, objectFit: 'contain' }}
              />
            </View>
          ) : (
            <View style={{ alignItems: 'center', width: 60 }}>
              <Svg width={54} height={36} viewBox="0 0 64 42">
                <Circle cx={23} cy={21} r={15} stroke={navy} strokeWidth={1.5} />
                <Circle cx={41} cy={21} r={15} stroke={navy} strokeWidth={1.5} />
                <Path d="M32 9v32" stroke={navy} strokeWidth={1.5} />
              </Svg>
              <Text style={{ fontWeight: 700 }}>ACCPI</Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 17, fontWeight: 700 }}>{p.title}</Text>
            <Text style={{ transform: 'skewX(-12deg)' }}>{p.subtitle(session.durationMin)}</Text>
          </View>
          <View style={{ border: '1.5pt solid ' + wine, color: wine, padding: 7 }}>
            <Text style={{ fontWeight: 700 }}>{p.numberBoxLabel}</Text>
            <Text style={{ fontFamily: 'Source Code Pro', fontSize: 14 }}>
              {formatProtocolNumber(session.protocolNo)}
            </Text>
          </View>
        </View>
        <View wrap={false} style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 16 }}>
          {meta.map(([label, value]) => (
            <View key={label} style={{ width: '50%', padding: 7, border: '0.5pt solid #c3ced8' }}>
              <Text style={{ color: navy, fontSize: 10, fontWeight: 700 }}>{label}</Text>
              <Text>{value}</Text>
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
              marginTop: 12,
              padding: 10,
            }}
          >
            <Text minPresenceAhead={30} style={{ fontWeight: 700, color: navy, marginBottom: 4 }}>
              {p.questions[field]}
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
