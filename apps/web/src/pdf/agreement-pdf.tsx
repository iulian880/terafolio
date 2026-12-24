import type { AgreementSigner, ClientData, ProfileData } from '@terafolio/shared';
import { Document, Image, Page, Text, View, pdf } from '@react-pdf/renderer';
import type { ReactNode } from 'react';
import { agreementSections, FREQUENCY, type AgreementSection } from '../features/agreement/text';
import type { PracticeLogo } from '../local/logo';
import { fmtCount, t } from '../text/ro';
import { registerPdfFonts } from './fonts';
import { logoDataUri } from './protocol-pdf';

const accent = '#17644e';
const ink = '#20342e';
const muted = '#546b64';
const rule = '#c3d2cb';
const line = '#7f958c';
/** The titles hang in a column of their own, so that any subject is found at a glance. */
const TITLES = 126;

export interface AgreementPdfInput {
  profile: ProfileData;
  signer: AgreementSigner;
  /** The name to print. When it is empty there is a line to write on. */
  name: string;
  /** Nothing else from the dossier can reach the document. Missing for a blank copy. */
  client?: Pick<ClientData, 'fee' | 'frequency'>;
  logo?: PracticeLogo | null;
}

const parent = 'Părinte sau reprezentant legal';
const WHO: Record<AgreementSigner, string> = {
  client: 'Clientul',
  minor: 'Copilul și părinții',
  couple: 'Cuplul',
  family: 'Familia',
};
const SIGNATURES: Record<AgreementSigner, readonly string[]> = {
  client: ['Clientul'],
  minor: [parent, parent, 'Copilul'],
  couple: ['Participant', 'Participant'],
  family: ['Participant', 'Participant', 'Participant', 'Participant'],
};

/** What is known, or a line to write on. */
function Value({ children }: { children: string }) {
  return children.trim() ? (
    <Text style={{ flex: 1 }}>{children.trim()}</Text>
  ) : (
    <View style={{ flex: 1, height: 13, borderBottom: '0.75pt solid ' + line }} />
  );
}

function Row({ label, value = '' }: { label: string; value?: string }) {
  return (
    <View style={{ flexDirection: 'row', marginTop: 4 }}>
      <Text style={{ width: 72, color: muted }}>{label}</Text>
      <Value>{value}</Value>
    </View>
  );
}

function Heading({ children, note }: { children: string; note?: string }) {
  return (
    <View minPresenceAhead={90} style={{ marginTop: 20 }}>
      <Text style={{ fontSize: 15, fontWeight: 700, color: accent, lineHeight: 1.3 }}>
        {children}
      </Text>
      {note && <Text style={{ color: muted, marginTop: 2 }}>{note}</Text>}
    </View>
  );
}

function Paragraphs({ body }: { body: string }) {
  return body
    .split('\n')
    .filter((text) => text.trim())
    .map((text, i) =>
      text.startsWith('•') ? (
        <View key={i} style={{ flexDirection: 'row', marginTop: i ? 2 : 0 }}>
          <Text style={{ width: 11, color: accent }}>•</Text>
          <Text style={{ flex: 1 }}>{text.slice(1).trim()}</Text>
        </View>
      ) : (
        <Text key={i} orphans={2} widows={2} style={{ marginTop: i ? 3 : 0 }}>
          {text}
        </Text>
      ),
    );
}

function Section({ title, body }: AgreementSection) {
  return (
    // A long text of the practice's own may continue on the next page; the others stay whole.
    <View
      wrap={body.length > 1500}
      style={{
        flexDirection: 'row',
        marginTop: 8,
        paddingTop: 7,
        borderTop: '0.5pt solid ' + rule,
      }}
    >
      <Text style={{ width: TITLES, paddingRight: 14, fontWeight: 700, color: accent }}>
        {title}
      </Text>
      <View style={{ flex: 1 }}>
        <Paragraphs body={body} />
      </View>
    </View>
  );
}

function Box({ children }: { children: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', width: 42 }}>
      <View style={{ width: 10, height: 10, border: '0.9pt solid ' + ink, marginRight: 5 }} />
      <Text>{children}</Text>
    </View>
  );
}

function Choice({ id, body }: AgreementSection) {
  return (
    <View wrap={false} style={{ marginTop: 8, paddingTop: 7, borderTop: '0.5pt solid ' + rule }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <View style={{ flexDirection: 'row', width: TITLES }}>
          <Box>DA</Box>
          <Box>NU</Box>
        </View>
        <View style={{ flex: 1 }}>
          <Paragraphs body={body} />
          {id === 'emergency' && (
            <View style={{ flexDirection: 'row', marginTop: 8 }}>
              <Text style={{ color: muted, marginRight: 6 }}>Nume</Text>
              <Value>{''}</Value>
              <Text style={{ color: muted, marginHorizontal: 6 }}>Telefon</Text>
              <View style={{ width: 110, flexDirection: 'row' }}>
                <Value>{''}</Value>
              </View>
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

const DATE = 74;
function Signature({ who, name, height }: { who: string; name: string; height: number }) {
  const cell = { marginLeft: 12, borderBottom: '0.75pt solid ' + line };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', height }}>
      <Text style={{ width: TITLES - 12 }}>{who}</Text>
      <Text style={{ ...cell, flex: 1, paddingBottom: 1 }}>{name.trim() || ' '}</Text>
      <View style={{ ...cell, flex: 1 }} />
      <View style={{ ...cell, width: DATE }} />
    </View>
  );
}

function Columns({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', gap: 26, marginTop: 14 }}>{children}</View>;
}

/** The react-pdf tree; exported so tests can assert exactly which text is rendered. */
export function agreementDocument({ profile, signer, name, client, logo }: AgreementPdfInput) {
  const sections = agreementSections(profile, signer);
  const part = (which: AgreementSection['part']) =>
    sections.filter((section) => section.part === which);
  const choices = part('choices');
  const optional: [string, string | undefined][] = [
    ['Atestat', profile.practiceLicence],
    ['CIF', profile.practiceTaxId],
  ];
  const facts: [string, string][] = [
    ['Forma de psihoterapie', profile.therapyForm ?? ''],
    ['Frecvența', client ? FREQUENCY[client.frequency] : ''],
    ['Durata ședinței', fmtCount(profile.defaultDurationMin, 'minut', 'minute')],
    ['Tarif pe ședință', client?.fee ? client.fee + ' ' + t.library.currency : ''],
  ];
  // Four participants still sign on the page where the text ends.
  const height = SIGNATURES[signer].length > 3 ? 28 : 36;
  const title = 'Acord terapeutic';
  return (
    <Document title={title} language="ro">
      <Page
        size="A4"
        style={{
          padding: 48,
          paddingTop: 42,
          paddingBottom: 60,
          fontFamily: 'Source Sans 3',
          fontSize: 10,
          color: ink,
        }}
      >
        {/* Not on the page: react-pdf would multiply it again for the fixed footer. It needs the
            font size next to it, an inherited one is not taken into account. */}
        <View style={{ fontSize: 10, lineHeight: 1.4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 25, fontWeight: 700, color: accent, lineHeight: 1.2 }}>
                {title}
              </Text>
              <Text style={{ color: muted, fontSize: 11 }}>
                Consimțământ informat și informare despre datele personale
              </Text>
            </View>
            {logo && (
              <Image
                src={logoDataUri(logo)}
                style={{ width: 110, height: 52, objectFit: 'contain', objectPosition: 'right' }}
              />
            )}
          </View>

          <Columns>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: 700, color: accent }}>Cabinetul</Text>
              {profile.practiceName.trim() && <Row label="Denumire" value={profile.practiceName} />}
              <Row label="Psihoterapeut" value={profile.therapistName} />
              {optional.map(
                ([label, value]) =>
                  value?.trim() && <Row key={label} label={label} value={value} />,
              )}
              <Row label="Adresă" value={profile.practiceAddress ?? ''} />
              <Row label="Telefon" value={profile.practicePhone ?? ''} />
              {profile.practiceEmail?.trim() && <Row label="Email" value={profile.practiceEmail} />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: 700, color: accent }}>{WHO[signer]}</Text>
              <Row label={signer === 'minor' ? 'Copilul' : 'Nume'} value={name} />
              {signer === 'minor' ? (
                <>
                  <Row label="Data nașterii" />
                  <Row label="Părinte" />
                  <Row label="Telefon" />
                  <Row label="Părinte" />
                  <Row label="Telefon" />
                </>
              ) : (
                <>
                  <Row label="Telefon" />
                  <Row label="Email" />
                </>
              )}
            </View>
          </Columns>

          <View
            wrap={false}
            style={{
              flexDirection: 'row',
              gap: 14,
              marginTop: 16,
              paddingTop: 8,
              borderTop: '1.5pt solid ' + accent,
            }}
          >
            {facts.map(([label, value]) => (
              <View key={label} style={{ flex: label === 'Forma de psihoterapie' ? 1.5 : 1 }}>
                <Text style={{ fontSize: 8.5, color: muted }}>{label}</Text>
                <View style={{ flexDirection: 'row' }}>
                  <Value>{value}</Value>
                </View>
              </View>
            ))}
          </View>
          {profile.inSupervision && (
            <Text style={{ marginTop: 8 }}>
              Lucrez în supervizare: un supervizor acreditat îmi îndrumă activitatea.
            </Text>
          )}

          {part('agreement').map((section) => (
            <Section key={section.id} {...section} />
          ))}

          <Heading note="Potrivit art. 13 din Regulamentul (UE) 2016/679, numit și GDPR.">
            Informare despre datele personale
          </Heading>
          {part('data').map((section) => (
            <Section key={section.id} {...section} />
          ))}

          {choices.length > 0 && (
            <>
              <Heading note="Bifați ce vi se potrivește. Sunt opționale, le puteți retrage oricând și nu schimbă terapia.">
                Alegerile dumneavoastră
              </Heading>
              {choices.map((section) => (
                <Choice key={section.id} {...section} />
              ))}
            </>
          )}

          <View wrap={false}>
            <Heading>Semnături</Heading>
            <Text style={{ marginTop: 2 }}>
              Am citit acordul și informarea despre date, am putut pune întrebări și am primit un
              exemplar.
            </Text>
            <View style={{ flexDirection: 'row', marginTop: 10, color: muted }}>
              <View style={{ width: TITLES - 12 }} />
              <Text style={{ flex: 1, marginLeft: 12, fontSize: 8.5 }}>Nume și prenume</Text>
              <Text style={{ flex: 1, marginLeft: 12, fontSize: 8.5 }}>Semnătura</Text>
              <Text style={{ width: DATE, marginLeft: 12, fontSize: 8.5 }}>Data</Text>
            </View>
            {SIGNATURES[signer].map((who, i) => (
              <Signature
                key={i}
                who={who}
                name={who === 'Clientul' || who === 'Copilul' ? name : ''}
                height={height}
              />
            ))}
            <Signature who="Psihoterapeutul" name={profile.therapistName} height={height} />
          </View>
        </View>

        <View
          fixed
          style={{
            position: 'absolute',
            left: 48,
            right: 48,
            bottom: 28,
            flexDirection: 'row',
            justifyContent: 'space-between',
            fontSize: 8.5,
            color: muted,
          }}
        >
          <Text>{title}</Text>
          <Text render={({ pageNumber, totalPages }) => t.pdf.pageOf(pageNumber, totalPages)} />
        </View>
      </Page>
    </Document>
  );
}

export async function buildAgreementPdf(input: AgreementPdfInput): Promise<Blob> {
  registerPdfFonts();
  return pdf(agreementDocument(input)).toBlob();
}
