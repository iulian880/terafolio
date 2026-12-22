import { describe, expect, it } from 'vitest';
import { t } from './ro';

// U+2060 WORD JOINER: invisible, forbids a line break where it sits.
const WORD_JOINER = '⁠';

describe('contact copy', () => {
  it('never splits „scrie-mi” or „sună-mă” across two lines', () => {
    expect(t.contact.write).toMatch(new RegExp(`[sS]crie-${WORD_JOINER}mi`));
    expect(t.contact.write).toContain(`sună-${WORD_JOINER}mă`);
  });
});
