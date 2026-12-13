import { Document, Page, Text, View, pdf } from '@react-pdf/renderer';
import { registerPdfFonts } from './fonts';
import { fmtDate, t } from '../text/ro';
export interface Kit {
  email: string;
  display: string;
  createdAt: Date;
}
export async function buildRecoveryKitPdf({ email, display, createdAt }: Kit) {
  registerPdfFonts();
  const copy = t.kit;
  return pdf(
    <Document title={copy.title} language="ro">
      <Page
        size="A4"
        style={{
          padding: 52,
          fontFamily: 'Source Sans 3',
          fontSize: 13,
          color: '#1b342d',
          lineHeight: 1.55,
        }}
      >
        <Text style={{ fontWeight: 700, fontSize: 23 }}>{copy.title}</Text>
        <Text>
          {email} · {fmtDate(createdAt)}
        </Text>
        <View style={{ marginVertical: 32, backgroundColor: '#f7f6f2', padding: 22 }}>
          <Text>{t.recovery.codeLabel}</Text>
          <Text style={{ fontSize: 20, fontWeight: 700, marginTop: 8 }}>
            {display.slice(0, 19)}
          </Text>
          <Text style={{ fontSize: 20, fontWeight: 700 }}>{display.slice(20)}</Text>
        </View>
        <Text style={{ fontWeight: 700, fontSize: 16 }}>{copy.how}</Text>
        <Text>{copy.instructions}</Text>
        <Text style={{ marginVertical: 20 }}>{copy.keep}</Text>
        <Text style={{ fontWeight: 700, color: '#8c1d40' }}>{copy.warning}</Text>
      </Page>
    </Document>,
  ).toBlob();
}
