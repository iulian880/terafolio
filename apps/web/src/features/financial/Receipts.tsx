import { useMemo, useState } from 'react';
import { leiInWords, PROFILE_ID, receiptLabel } from '@terafolio/shared';
import { NetworkError } from '../../api/client';
import { downloadBlob } from '../../lib/download';
import { buildReceiptsCsv } from '../../lib/financial';
import { shareOrDownloadPdf } from '../../lib/share-or-download';
import {
  selectClient,
  selectProfile,
  selectReceipts,
  selectSession,
  useEntities,
  type ReceiptRecord,
  type SessionRecord,
} from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import {
  cancelReceipt,
  DEFAULT_SERIES,
  isDuplicate,
  issueReceipt,
  matchesPayment,
  receiptIssuer,
  unusedNumbers,
} from '../../local/receipts';
import { vault } from '../../local/vault';
import { useNamesHidden } from '../../shell/discretion';
import { fmtDate } from '../../text/ro';
import { Banner, Button, Icon, Sheet, TextField, toast } from '../../ui';
import { money } from './CollectPayment';

const list = new Intl.ListFormat('ro');
const PRACTICE = {
  name: ['Denumirea cabinetului', 'practiceName', 120],
  taxId: ['CIF', 'practiceTaxId', 40],
  address: ['Adresa cabinetului', 'practiceAddress', 200],
} as const;

/** Once it is issued, the sheet shows the receipt in place of this form. */
function IssueReceipt({ session }: { session: SessionRecord }) {
  const { data } = session;
  const profile = useEntities(selectProfile);
  const client = useEntities((state) => selectClient(state, data.clientId));
  const hidden = useNamesHidden();
  const [payer, setPayer] = useState((!hidden && client?.data.displayName?.trim()) || '');
  const [purpose, setPurpose] = useState('Ședință de psihoterapie din ' + fmtDate(data.date));
  const [series, setSeries] = useState(profile.receiptSeries || DEFAULT_SERIES);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const { missing } = receiptIssuer(profile);
  // What was missing when the form opened stays on it while it is being typed.
  const [asked] = useState(missing);
  async function issue() {
    if (busy) return;
    const { epoch } = vault;
    setBusy(true);
    setProblem('');
    try {
      await issueReceipt({
        payer,
        purpose,
        series,
        amount: data.paymentAmount,
        sessionId: session.id,
      });
    } catch (error) {
      if (vault.epoch !== epoch) return;
      setProblem(
        error instanceof NetworkError
          ? 'Ai nevoie de internet: numărul chitanței vine de la server, ca să nu se repete.'
          : 'Chitanța nu a fost emisă. Verifică plata și încearcă din nou.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="receipt">
      <p className="receipt-sum">
        <strong>{money(data.paymentAmount)}</strong>
        <span>{leiInWords(data.paymentAmount)}, în numerar</span>
      </p>
      <TextField
        label="Primit de la"
        value={payer}
        maxLength={120}
        autoComplete="off"
        onChange={setPayer}
        description="Numele celui care a plătit. Pentru un copil, părintele."
      />
      <TextField label="Reprezentând" value={purpose} maxLength={160} onChange={setPurpose} />
      <TextField
        label="Seria"
        value={series}
        maxLength={8}
        onChange={(value) => setSeries(value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
        description="Alta decât a chitanțierului pe hârtie. Numărul se dă automat."
      />
      {asked.length > 0 && (
        <fieldset>
          <legend>Datele cabinetului</legend>
          <p className="muted">Le scrii o singură dată. Se salvează în Setări.</p>
          {asked.map((key) => {
            const [label, field, maxLength] = PRACTICE[key];
            return (
              <TextField
                key={key}
                label={label}
                value={profile[field] ?? ''}
                maxLength={maxLength}
                autoComplete="off"
                onChange={(value) => {
                  if (vault.isUnlocked())
                    useEntities.getState().put('profile', PROFILE_ID, { [field]: value });
                }}
              />
            );
          })}
        </fieldset>
      )}
      <p className="muted">
        Data: {fmtDate(todayIsoDate())}. După emitere, chitanța nu se mai modifică; o poți anula.
      </p>
      {problem && <Banner tone="danger">{problem}</Banner>}
      <Button
        variant="primary"
        isDisabled={busy || missing.length > 0 || !payer.trim() || !purpose.trim() || !series}
        onPress={() => void issue()}
      >
        {busy ? 'Se emite…' : 'Emite chitanța'}
      </Button>
    </div>
  );
}

function ShowReceipt({ record }: { record: ReceiptRecord }) {
  const { data } = record;
  const session = useEntities((state) => selectSession(state, data.sessionId));
  const duplicate = useEntities((state) => isDuplicate(selectReceipts(state), record));
  const hidden = useNamesHidden();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  async function download() {
    if (busy) return;
    const { epoch } = vault;
    const live = () => vault.isUnlocked() && vault.epoch === epoch;
    setBusy(true);
    try {
      const { buildReceiptPdf } = await import('../../pdf/receipt-pdf');
      if (!live()) return;
      const blob = await buildReceiptPdf(data);
      const label = receiptLabel(data);
      await shareOrDownloadPdf(blob, `Chitanta-${label.replace(' ', '-')}.pdf`, label, live);
    } catch {
      if (live()) toast('Nu am putut genera chitanța. Încearcă din nou.', { tone: 'danger' });
    } finally {
      setBusy(false);
    }
  }
  const facts: [string, string][] = [
    ['Data', fmtDate(data.date)],
    ['Primit de la', hidden ? 'Nume ascuns' : data.payer],
    ['Reprezentând', data.purpose],
  ];
  return (
    <div className="receipt">
      <p className="receipt-sum">
        <strong>{money(data.amount)}</strong>
        <span>{leiInWords(data.amount)}, în numerar</span>
      </p>
      <dl>
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {duplicate && (
        <Banner tone="danger">
          Există două chitanțe pentru aceeași plată. Păstreaz-o pe cea dată plătitorului și
          anuleaz-o pe cealaltă.
        </Banner>
      )}
      {data.cancelledOn ? (
        <Banner tone="warning">Anulată la {fmtDate(data.cancelledOn)}.</Banner>
      ) : (
        session &&
        !matchesPayment(data, session.data) && (
          <Banner tone="warning">
            Plata ședinței s-a schimbat după emitere. Dacă schimbarea este corectă, anulează
            chitanța.
          </Banner>
        )
      )}
      <div>
        <Button variant="primary" isDisabled={busy} onPress={() => void download()}>
          <Icon name="download" className="tf-icon-sm" />
          {busy ? 'Se pregătește…' : 'Descarcă PDF'}
        </Button>
        <p className="muted">
          Două exemplare pe o foaie: semnează-le, dă unul plătitorului și păstrează-l pe celălalt.
        </p>
      </div>
      {!data.cancelledOn &&
        (confirming ? (
          <div className="receipt-cancel" role="group" aria-label="Anulezi chitanța?">
            <p>
              Anularea este definitivă. Numărul rămâne în listă, marcat ca anulat. Dacă poți,
              recuperează exemplarul plătitorului.
            </p>
            <Button
              variant="danger"
              onPress={() => {
                cancelReceipt(record.id);
                setConfirming(false);
              }}
            >
              Confirmă anularea
            </Button>
            <Button variant="ghost" onPress={() => setConfirming(false)}>
              Păstrează chitanța
            </Button>
          </div>
        ) : (
          <Button variant="ghost" onPress={() => setConfirming(true)}>
            Anulează chitanța
          </Button>
        ))}
    </div>
  );
}

/** One session: the form while it has no receipt, the receipt afterwards. */
export function ReceiptButton({
  session,
  receipt,
  label,
}: {
  session: SessionRecord;
  receipt: ReceiptRecord | undefined;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const name = receipt ? receiptLabel(receipt.data) : 'Chitanță';
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        aria-label={(receipt ? 'Chitanța ' + name : name) + ' · ' + label}
        onPress={() => setOpen(true)}
      >
        {name}
      </Button>
      {open && (
        <Sheet title={receipt ? 'Chitanța ' + name : 'Chitanță nouă'} isOpen onOpenChange={setOpen}>
          {receipt ? <ShowReceipt record={receipt} /> : <IssueReceipt session={session} />}
        </Sheet>
      )}
    </>
  );
}

/** Everything issued in a month, also for sessions or dossiers that were deleted since then. */
export function ReceiptRegister({ yearMonth }: { yearMonth: string }) {
  const records = useEntities((state) => state.records);
  const hidden = useNamesHidden();
  const [openId, setOpenId] = useState<string>();
  const all = useMemo(() => selectReceipts({ records }), [records]);
  const unused = useMemo(() => unusedNumbers(all), [all]);
  const rows = all.filter(({ data }) => data.date.startsWith(yearMonth));
  const open = all.find(({ id }) => id === openId);
  if (!all.length) return null;
  function exportAll() {
    if (!vault.isUnlocked()) return;
    const blob = new Blob([buildReceiptsCsv(all)], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, 'chitante.csv');
  }
  return (
    <section className="receipt-register" aria-label="Chitanțe">
      <h3>Chitanțe</h3>
      {rows.length ? (
        <ul>
          {rows.map((row) => {
            const { id, data } = row;
            return (
              <li key={id}>
                <button
                  type="button"
                  data-cancelled={!!data.cancelledOn || undefined}
                  onClick={() => setOpenId(id)}
                >
                  <strong>{receiptLabel(data)}</strong>
                  <span>
                    {fmtDate(data.date)} · {hidden ? 'Nume ascuns' : data.payer}
                  </span>
                  <span>
                    {data.cancelledOn ? 'Anulată' : money(data.amount)}
                    {isDuplicate(all, row) && ' · dublă'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted">Nicio chitanță în această lună.</p>
      )}
      {unused.length > 0 && (
        <p className="muted">
          Numere nefolosite: {list.format(unused.map(String))}. Emiterea lor a fost întreruptă;
          spune-i contabilului.
        </p>
      )}
      <Button variant="ghost" onPress={exportAll}>
        <Icon name="download" />
        Exportă toate chitanțele (CSV)
      </Button>
      {open && (
        <Sheet
          title={'Chitanța ' + receiptLabel(open.data)}
          isOpen
          onOpenChange={() => setOpenId(undefined)}
        >
          <ShowReceipt record={open} />
        </Sheet>
      )}
    </section>
  );
}
