import { describe, expect, it } from 'vitest';
import type { ClientRecord, SessionRecord } from '../../local/entities';
import { createCommandIndex, excerpt, fold, placeOf } from './search-index';

const client = (id: string, data: Partial<ClientRecord['data']> = {}) =>
  ({
    id,
    deletedHlc: null,
    data: {
      number: 1,
      code: 'AM',
      reason: '',
      notes: '',
      planGoals: '',
      planApproach: '',
      planEvolution: '',
      planFollowUp: '',
      ...data,
    },
  }) as ClientRecord;
const session = (id: string, data: Partial<SessionRecord['data']> = {}) =>
  ({
    id,
    data: {
      clientId: 'ana',
      clientLabel: '#001 · AM',
      protocolNo: 1,
      date: '2026-03-01',
      q1: '',
      q2: '',
      q3: '',
      q4: '',
      q5: '',
      ...data,
    },
  }) as SessionRecord;
function find(query: string, sessions: SessionRecord[], clients: ClientRecord[] = []) {
  return createCommandIndex({ clients, sessions })(query).flatMap((item) =>
    item.group === 'protocols' || item.group === 'dossiers' ? [item] : [],
  );
}
const ids = (...args: Parameters<typeof find>) => find(...args).map((item) => item.id);

describe('căutarea în textul ședințelor', () => {
  it('ignoră diacriticele și literele mari fără să mute vreo poziție', () => {
    expect(fold('Ședință \u0162ĂRĂNEASCĂ\nîntâi')).toBe('sedinta taraneasca intai');
    for (let code = 0; code < 0x10000; code++) {
      const char = String.fromCharCode(code);
      if (fold(char).length !== 1) throw Error('U+' + code.toString(16));
    }
  });

  it('găsește un cuvânt oriunde în răspunsuri și arată fraza în care apare', () => {
    const q4 = 'Am urmărit respirația. '.repeat(30) + 'A visat un Tren albăstrui, noaptea.';
    const [item] = find('tren albastrui', [session('s1', { q1: 'Obosită', q4 })]);
    expect(item).toMatchObject({ id: 's1', passage: { field: 'q4' } });
    if (!item?.passage) throw Error('missing passage');
    expect(excerpt(item.passage)).toEqual({
      before: '…Am urmărit respirația. A visat un ',
      match: 'Tren albăstrui',
      after: ', noaptea.',
    });
    expect(placeOf(item.passage)).toEqual({
      field: 'q4',
      start: q4.indexOf('Tren'),
      end: q4.indexOf(', noaptea'),
      length: q4.length,
    });
  });

  it('cere toate cuvintele, în orice ordine, din răspunsuri diferite sau din numele clientului', () => {
    const clients = [
      client('ana', { displayName: 'Ana Matei' }),
      client('dan', { number: 2, code: 'BD', displayName: 'Ioana Popa' }),
    ];
    const sessions = [
      session('s1', { q1: 'A visat un tren', q5: 'Trenul era albastru' }),
      session('s2', { clientId: 'dan', clientLabel: '#002 · BD', q1: 'Trenul a întârziat' }),
    ];
    expect(ids('albastru visat', sessions, clients)).toEqual(['s1']);
    expect(ids('tren', sessions, clients)).toEqual(['s1', 's2']);
    expect(ids('ana tren', sessions, clients)).toEqual(['s1']);
    expect(ids('tren #002', sessions, clients)).toEqual(['s2']);
    expect(ids('popa tren', sessions, clients)).toEqual(['s2']);
    // A name on its own leads to the dossier, not to every session held with that person.
    expect(ids('matei', sessions, clients)).toEqual(['ana']);
  });

  it('pune întâi expresia exactă, apoi cele mai noi ședințe', () => {
    const sessions = [
      session('veche', { date: '2026-01-10', q1: 'tren albastru' }),
      session('amestecată', { date: '2026-03-10', q1: 'albastru, un tren' }),
      session('nouă', { date: '2026-02-10', q2: 'un tren  albastru', q3: 'tren albastru' }),
    ];
    expect(ids('tren albastru', sessions)).toEqual(['nouă', 'veche', 'amestecată']);
    expect(ids('', sessions)).toEqual(['amestecată', 'nouă', 'veche']);
  });

  it('nu caută în text o singură literă sau două, dar le cere într-o expresie', () => {
    const sessions = [session('s1', { clientLabel: '#002 · BD', q1: 'Am lucrat cu respirația' })];
    expect(ids('am', sessions)).toEqual([]);
    expect(ids('am lucrat', sessions)).toEqual(['s1']);
    expect(ids('nu lucrat', sessions)).toEqual([]);
  });

  it('caută și în notițele ședinței, și în observațiile și planul din dosar', () => {
    const clients = [
      client('ana', {
        reason: 'Oboseală',
        planGoals: 'Să doarmă mai bine',
        notes: 'Are doi copii',
      }),
    ];
    const sessions = [session('s1', { noteDraft: 'De întrebat despre copii' })];
    expect(find('copii', sessions, clients)).toMatchObject([
      { id: 'ana', passage: { field: 'notes' }, detail: 'Observații generale' },
      { id: 's1', passage: { field: 'noteDraft' } },
    ]);
    expect(find('doarma', sessions, clients)).toMatchObject([
      { id: 'ana', passage: { field: 'planGoals' }, detail: 'Obiective' },
    ]);
  });

  it('pregătește textele în pași mici, fără să schimbe rezultatele', () => {
    const sessions = Array.from({ length: 50 }, (_, i) => session('s' + i, { q1: 'Text ' + i }));
    const search = createCommandIndex({ clients: [], sessions });
    expect(search.prepare(0)).toBe(false);
    expect(search('text 49')).toHaveLength(1);
    expect(search.prepare(Infinity)).toBe(true);
    expect(search('text 49')).toHaveLength(1);
  });

  it('găsește și textul lipit cu diacritice descompuse, fără să ghicească locul în câmp', () => {
    const q1 = 'Fără neliniște'.normalize('NFD');
    const [item] = find('neliniste', [session('s1', { q1 })]);
    if (!item?.passage) throw Error('missing passage');
    expect(excerpt(item.passage).match).toBe('neliniște');
    expect(placeOf(item.passage)).toEqual({ field: 'q1', start: 0, end: 0, length: q1.length });
  });
});
