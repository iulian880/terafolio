import { Font } from '@react-pdf/renderer';
import regular from './fonts/SourceSans3-Regular.ttf?url';
import bold from './fonts/SourceSans3-Bold.ttf?url';
let ready = false;
export function registerPdfFonts(src = { regular, bold }) {
  if (ready) return;
  Font.register({
    family: 'Source Sans 3',
    fonts: [{ src: src.regular }, { src: src.bold, fontWeight: 700 }],
  });
  ready = true;
}
