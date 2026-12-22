import { Document, Page, Text, View, pdf } from '@react-pdf/renderer';
import { registerPdfFonts } from './fonts';

export async function buildWorksheet(title: string, body: string, byline: string) {
  registerPdfFonts();
  return pdf(
    <Document title={title}>
      <Page
        size="A4"
        style={{
          padding: 48,
          paddingBottom: 65,
          fontSize: 12,
          color: '#20342e',
          fontFamily: 'Source Sans 3',
        }}
      >
        {/* Not on the page: react-pdf would multiply it again for the fixed number below.
            It needs the font size next to it, an inherited one is not taken into account. */}
        <View style={{ fontSize: 12, lineHeight: 1.52 }}>
          <View
            style={{ borderBottom: 1, borderColor: '#9bb8ae', marginBottom: 20, paddingBottom: 12 }}
            wrap={false}
          >
            {byline && <Text style={{ fontSize: 10, color: '#546b64' }}>{byline}</Text>}
            <Text style={{ fontSize: 22, color: '#17644e' }}>{title}</Text>
          </View>
          <Text orphans={3} widows={3}>
            {body}
          </Text>
        </View>
        <Text
          fixed
          style={{
            position: 'absolute',
            left: 48,
            right: 48,
            bottom: 32,
            fontSize: 10,
            color: '#546b64',
            textAlign: 'right',
          }}
          render={({ pageNumber, totalPages }) => pageNumber + ' / ' + totalPages}
        />
      </Page>
    </Document>,
  ).toBlob();
}
