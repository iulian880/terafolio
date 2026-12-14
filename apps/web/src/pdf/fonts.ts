import { Font } from '@react-pdf/renderer';
import regular from './fonts/SourceSans3-Regular.ttf?url';
import bold from './fonts/SourceSans3-Bold.ttf?url';
import mono from './fonts/SourceCodePro-Regular.ttf?url';
let ready = false;
export function registerPdfFonts(
  src: { regular: string; bold: string; mono?: string } = { regular, bold },
) {
  if (ready) return;
  // The default hyphenator caches words indefinitely, including clinical text.
  Font.registerHyphenationCallback((word) =>
    word.length > 32 ? (word.match(/.{1,24}/gu) ?? [word]) : [word],
  );
  Font.register({
    family: 'Source Sans 3',
    fonts: [{ src: src.regular }, { src: src.bold, fontWeight: 700 }],
  });
  Font.register({ family: 'Source Code Pro', src: src.mono ?? mono });
  ready = true;
}
