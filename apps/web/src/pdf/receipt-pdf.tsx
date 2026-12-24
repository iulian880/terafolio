import { leiInWords, receiptLabel, type ReceiptData } from '@terafolio/shared';
import { Document, Page, Text, View, pdf } from '@react-pdf/renderer';
import { fmtDate } from '../text/ro';
import { registerPdfFonts } from './fonts';

const accent = '#17644e';
const ink = '#20342e';
const muted = '#546b64';
const line = '#7f958c';
const danger = '#a32d24';

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', marginTop: 7 }}>
      <Text style={{ width: 104, color: muted }}>{label}</Text>
      <Text style={{ flex: 1, borderBottom: '0.5pt solid ' + line, paddingBottom: 2 }}>
        {value}
      </Text>
    </View>
  );
}

function Copy({ receipt, copy }: { receipt: ReceiptData; copy: string }) {
  const { issuer, cancelledOn } = receipt;
  return (
    <View style={{ height: 360, fontSize: 10.5, lineHeight: 1.4 }}>
      <View style={{ flexDirection: 'row', gap: 24 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontWeight: 700, fontSize: 12 }}>{issuer.name}</Text>
          <Text>CIF {issuer.taxId}</Text>
          <Text>{issuer.address}</Text>
          {issuer.licence !== '' && <Text>Atestat sau cod: {issuer.licence}</Text>}
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontSize: 21, fontWeight: 700, color: accent, lineHeight: 1.2 }}>
            Chitanță
          </Text>
          <Text style={{ fontWeight: 700 }}>Seria {receiptLabel(receipt)}</Text>
          <Text>Data {fmtDate(receipt.date)}</Text>
        </View>
      </View>
      {cancelledOn && (
        <Text
          style={{
            marginTop: 12,
            padding: 5,
            border: '1.5pt solid ' + danger,
            color: danger,
            fontWeight: 700,
            textAlign: 'center',
          }}
        >
          ANULATĂ la {fmtDate(cancelledOn)}
        </Text>
      )}
      <View style={{ marginTop: 12 }}>
        <Row label="Am primit de la" value={receipt.payer} />
        <Row label="Suma de" value={receipt.amount + ' lei'} />
        <Row label="Adică" value={leiInWords(receipt.amount)} />
        <Row label="Reprezentând" value={receipt.purpose} />
        <Row label="Plătit" value="în numerar" />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 20 }}>
        <View style={{ width: 200 }}>
          <Text style={{ color: muted }}>Casier</Text>
          <Text>{issuer.cashier || ' '}</Text>
          <View style={{ height: 26, borderBottom: '0.75pt solid ' + line }} />
          <Text style={{ color: muted, fontSize: 8.5 }}>Semnătura</Text>
        </View>
      </View>
      <Text style={{ position: 'absolute', left: 0, bottom: 0, color: muted, fontSize: 8.5 }}>
        {copy}
      </Text>
    </View>
  );
}

/** Two copies on one A4 page, to be cut in half. */
export function receiptDocument(receipt: ReceiptData) {
  return (
    <Document title={'Chitanța ' + receiptLabel(receipt)} language="ro">
      <Page size="A4" style={{ padding: 40, fontFamily: 'Source Sans 3', color: ink }}>
        <Copy receipt={receipt} copy="Exemplarul plătitorului" />
        <View style={{ marginVertical: 20, borderBottom: '0.75pt dashed ' + line }} />
        <Copy receipt={receipt} copy="Exemplarul cabinetului" />
      </Page>
    </Document>
  );
}

export async function buildReceiptPdf(receipt: ReceiptData): Promise<Blob> {
  registerPdfFonts();
  return pdf(receiptDocument(receipt)).toBlob();
}
