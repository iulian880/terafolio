import { useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { IsoDateSchema, type AgreementSigner, type ProfileData } from '@terafolio/shared';
import {
  selectClient,
  selectDocumentsForClient,
  selectProfile,
  useEntities,
} from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { vault } from '../../local/vault';
import { fmtCount, fmtDate, t } from '../../text/ro';
import { Banner, Button, Icon, Sheet, TextField, toast } from '../../ui';
import { pulse } from '../../ui/haptics';
import { fileDocument } from '../documents/file-document';
import type { ClientProps } from '../studio/CaseStudio';
import { AGREEMENT_VERSION, FREQUENCY } from './text';
import { useAgreementPdf } from './useAgreementPdf';
import './agreement.css';

export const AGREEMENT_TOOL = 'Acord și GDPR';
const SIGNERS: readonly [AgreementSigner, string][] = [
  ['client', 'Clientul'],
  ['minor', 'Părinții'],
  ['couple', 'Cuplul'],
  ['family', 'Familia'],
];
const EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};
const both = new Intl.ListFormat('ro');

function missingDetails(profile: ProfileData) {
  const details: [string | undefined, string][] = [
    [profile.therapistName, 'numele tău'],
    [profile.practiceAddress, 'adresa'],
    [profile.practicePhone, 'telefonul'],
    [profile.therapyForm, 'forma de psihoterapie'],
  ];
  return details.filter(([value]) => !value?.trim()).map(([, label]) => label);
}

/** Prepares the document from the dossier and remembers when it was signed on paper. */
export function Agreement({ client, save }: ClientProps) {
  const { data } = client;
  const { agreement } = data;
  const profile = useEntities(selectProfile);
  const [signer, setSigner] = useState<AgreementSigner>(
    agreement?.signer ?? (data.age !== null && data.age < 18 ? 'minor' : 'client'),
  );
  const [name, setName] = useState(data.displayName?.trim() ?? '');
  const [problem, setProblem] = useState<string>();
  const [filing, setFiling] = useState<'busy' | 'done'>();
  const { busy, download } = useAgreementPdf();
  const input = useRef<HTMLInputElement>(null);
  const group = useId();
  const signedOn = agreement?.signedOn ?? '';
  const missing = missingDetails(profile);
  const sign = (date: string | null) => save({ agreement: { signer, signedOn: date } });

  async function prepare() {
    const { fee, frequency } = data;
    const done = await download({ signer, name, client: { fee, frequency } }, data.code);
    if (!done) return;
    // It may have been signed in the meantime.
    const latest = selectClient(useEntities.getState(), client.id)?.data.agreement;
    save({ agreement: { signer, signedOn: latest?.signedOn ?? null } });
  }
  /** The signed pages, as one scan or as photos, encrypted among the dossier's documents. */
  async function file(copies: File[]) {
    if (input.current) input.current.value = '';
    const epoch = vault.epoch;
    const live = () => vault.isUnlocked() && vault.epoch === epoch;
    const title = 'Acord semnat ' + fmtDate(signedOn);
    setProblem(undefined);
    setFiling('busy');
    for (const copy of copies) {
      const pages = selectDocumentsForClient(useEntities.getState(), client.id).filter((doc) =>
        doc.data.name.startsWith(title),
      ).length;
      const name =
        title + (pages ? ' (' + (pages + 1) + ')' : '') + (EXTENSIONS[copy.type] ?? '.pdf');
      const reason = await fileDocument(client.id, copy, name);
      if (!live()) return;
      if (reason) {
        setProblem(reason);
        setFiling(undefined);
        return;
      }
    }
    setFiling('done');
  }

  return (
    <div className="case-flow agreement">
      {profile.agreementReviewed !== AGREEMENT_VERSION && (
        <Banner tone="warning">
          Citește textul înainte să îl folosești: este un model, nu consultanță juridică.{' '}
          <Link to="/setari/acord">Vezi și adaptează textul</Link>
        </Banner>
      )}
      <fieldset>
        <legend>Cine semnează</legend>
        <div className="segments" data-glide="signer">
          {SIGNERS.map(([value, label]) => (
            <label key={value}>
              <input
                type="radio"
                name={group}
                checked={signer === value}
                onChange={() => setSigner(value)}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <TextField
        label="Numele de pe document"
        value={name}
        maxLength={100}
        autoComplete="off"
        onChange={setName}
        description="Nu se salvează în dosar. Lasă gol ca să fie scris de mână."
      />
      <p>
        Din dosar: {FREQUENCY[data.frequency]},{' '}
        {fmtCount(profile.defaultDurationMin, 'minut', 'minute')}
        {data.fee > 0
          ? ', ' + data.fee + '\u00a0' + t.library.currency + ' pe ședință.'
          : '; tariful se scrie de mână.'}
      </p>
      {missing.length > 0 && (
        <p>
          {missing.length === 1 ? 'Lipsește' : 'Lipsesc'} de pe document: {both.format(missing)}.{' '}
          <Link to="/setari/acord">Completează</Link>
        </p>
      )}
      <div>
        <Button variant="primary" isDisabled={busy} onPress={() => void prepare()}>
          <Icon name="download" className="tf-icon-sm" />
          {busy ? 'Se pregătește…' : 'Descarcă acordul PDF'}
        </Button>
        <p className="muted">Tipărește două exemplare: unul pentru client, unul pentru tine.</p>
      </div>
      <section className="agreement-signed" aria-label="Semnarea">
        <TextField
          className="tf-field-mono"
          label="Semnat la"
          type="date"
          value={signedOn}
          onChange={(date) => {
            if (!date) sign(null);
            else if (IsoDateSchema.safeParse(date).success) sign(date);
          }}
        />
        {!signedOn ? (
          <>
            <Button onPress={() => sign(todayIsoDate())}>Semnat azi</Button>
            {agreement && (
              <Button variant="ghost" onPress={() => save({ agreement: null })}>
                Nu mai aminti
              </Button>
            )}
          </>
        ) : (
          <>
            <input
              ref={input}
              type="file"
              hidden
              multiple
              accept="application/pdf,image/jpeg,image/png,image/webp"
              aria-label="Adaugă copia semnată"
              onChange={(event) => {
                const copies = [...(event.target.files ?? [])];
                if (copies.length) void file(copies);
              }}
            />
            <Button isDisabled={filing === 'busy'} onPress={() => input.current?.click()}>
              <Icon name="upload" className="tf-icon-sm" />
              {filing === 'busy' ? t.documents.uploading : 'Adaugă copia semnată'}
            </Button>
          </>
        )}
      </section>
      {problem && <Banner tone="danger">{problem}</Banner>}
      {filing === 'done' && <Banner tone="success">Copia semnată este în Documente.</Banner>}
    </div>
  );
}

function signToday(id: string) {
  const state = useEntities.getState();
  const agreement = selectClient(state, id)?.data.agreement;
  if (!vault.isUnlocked() || !agreement) return;
  const epoch = vault.epoch;
  const signedOn = todayIsoDate();
  state.put('client', id, { agreement: { ...agreement, signedOn } });
  pulse();
  toast('Acord semnat pe ' + fmtDate(signedOn), {
    tone: 'success',
    durationMs: 8000,
    action: {
      label: 'Anulează',
      onClick: () => {
        if (!vault.isUnlocked() || vault.epoch !== epoch) return;
        // Another device may have written the right date in the meantime; keep it.
        const live = selectClient(useEntities.getState(), id)?.data.agreement;
        if (live?.signedOn === signedOn) useEntities.getState().put('client', id, { agreement });
      },
    },
  });
}

/** One line in the summary, only while there is something to do about the agreement. */
export function AgreementReminder({ client, save, fresh }: ClientProps & { fresh: boolean }) {
  const [open, setOpen] = useState(false);
  const { agreement } = client.data;
  return (
    <>
      {(agreement ? !agreement.signedOn : fresh && agreement !== null) && (
        <section className="summary-next">
          <div>
            <h3>Acord terapeutic</h3>
            <p>{agreement ? 'De semnat' : 'De pregătit'}</p>
          </div>
          {agreement ? (
            <Button size="sm" onPress={() => signToday(client.id)}>
              Semnat azi
            </Button>
          ) : (
            <Button size="sm" aria-label="Pregătește acordul" onPress={() => setOpen(true)}>
              Pregătește
            </Button>
          )}
        </section>
      )}
      {open && (
        <Sheet title={AGREEMENT_TOOL} isOpen onOpenChange={setOpen}>
          <Agreement client={client} save={save} />
        </Sheet>
      )}
    </>
  );
}
