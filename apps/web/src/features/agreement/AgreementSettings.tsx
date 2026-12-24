import { useRef } from 'react';
import { Link } from 'react-router';
import { PROFILE_ID, type ProfileData } from '@terafolio/shared';
import { selectProfile, useEntities } from '../../local/entities';
import { AutoGrowTextarea, Button, Icon, TextField } from '../../ui';
import {
  AGREEMENT_VERSION,
  changeSection,
  ORIGINAL,
  type AgreementPart,
  type AgreementSection,
} from './text';
import { useAgreementPdf } from './useAgreementPdf';
import './agreement.css';

const PARTS: readonly [AgreementPart, string][] = [
  ['agreement', 'Textul acordului'],
  ['data', 'Informarea despre date (GDPR)'],
  ['choices', 'Alegerile cu DA sau NU'],
];
const NOTES: Record<string, string> = {
  minor: 'Apare numai când semnează părinții unui minor.',
  together: 'Apare numai pentru cupluri și familii.',
  extra: 'Loc pentru ce vrei să adaugi. Cât timp e gol, nu apare pe document.',
};
const TO_CHECK = [
  'Termenul de anulare (24 de ore), plata ședințelor anulate târziu și anunțarea unui tarif nou (30 de zile).',
  'Cine semnează pentru un minor, mai ales când părinții sunt despărțiți.',
  'Temeiul pentru datele despre sănătate: textul folosește îngrijirea oferită de un profesionist (art. 9 alin. (2) lit. h) din GDPR), nu consimțământul explicit (lit. a)).',
  'Cât timp păstrezi documentele contabile.',
  'Cine mai are acces: dacă nu folosești calendarul Google sau Apple, poți scoate fraza despre el.',
  'Codul deontologic: textul îl numește pe cel al psihologilor. Dacă ai altă profesie, schimbă-l.',
];

function update(patch: Partial<ProfileData>) {
  useEntities.getState().put('profile', PROFILE_ID, patch);
}

function Wording({ section, custom }: { section: AgreementSection; custom: string | undefined }) {
  const field = useRef<HTMLDivElement>(null);
  const text = custom ?? section.body;
  const write = (body: string) =>
    update({
      agreementText: changeSection(
        selectProfile(useEntities.getState()).agreementText,
        section.id,
        body,
      ),
    });
  return (
    <div ref={field} className="agreement-wording">
      <AutoGrowTextarea
        label={section.title}
        rows={2}
        maxLength={4000}
        value={text}
        onChange={write}
        description={text.trim() || !section.body ? NOTES[section.id] : 'Nu apare pe document.'}
      />
      {custom !== undefined && section.body && (
        <Button
          variant="ghost"
          size="sm"
          aria-label={'Revino la textul inițial: ' + section.title}
          onPress={() => {
            write(section.body);
            field.current?.querySelector('textarea')?.focus();
          }}
        >
          Revino la textul inițial
        </Button>
      )}
    </div>
  );
}

/** The practice's side of the agreement: its details and its own wording, written once. */
export function AgreementSettings() {
  const profile = useEntities(selectProfile);
  const { busy, download } = useAgreementPdf();
  const detail = (
    label: string,
    key:
      | 'practiceAddress'
      | 'practicePhone'
      | 'practiceEmail'
      | 'practiceTaxId'
      | 'practiceLicence'
      | 'therapyForm',
    maxLength: number,
    placeholder?: string,
  ) => (
    <TextField
      label={label}
      autoComplete="off"
      maxLength={maxLength}
      placeholder={placeholder}
      value={profile[key] ?? ''}
      onChange={(value) => update({ [key]: value })}
    />
  );
  return (
    <section className="preferences agreement-settings">
      <div className="agreement-intro">
        <p>
          Acordul se completează din dosar și se tipărește pentru semnat. Textul este un model, nu
          consultanță juridică: citește-l, adaptează-l și arată-l unui jurist.
        </p>
        <Button isDisabled={busy} onPress={() => void download({ signer: 'client', name: '' })}>
          <Icon name="download" className="tf-icon-sm" />
          {busy ? 'Se pregătește…' : 'Descarcă un exemplar necompletat'}
        </Button>
      </div>
      <fieldset>
        <legend>Datele de pe acord și de pe chitanțe</legend>
        <p className="muted">
          Numele tău și denumirea se iau din <Link to="/setari/profil">Cabinet</Link>.
        </p>
        {detail('Adresa cabinetului', 'practiceAddress', 200)}
        <div className="field-pair">
          {detail('Telefon', 'practicePhone', 40)}
          {detail('Email', 'practiceEmail', 120, 'opțional')}
        </div>
        <div className="field-pair">
          {detail('CIF', 'practiceTaxId', 40, 'necesar pentru chitanțe')}
          {detail('Atestat sau cod personal', 'practiceLicence', 120, 'opțional')}
        </div>
        {detail('Forma de psihoterapie', 'therapyForm', 160, 'ex. cognitiv-comportamentală')}
        <label className="check">
          <input
            type="checkbox"
            checked={!!profile.inSupervision}
            onChange={(event) => update({ inSupervision: event.target.checked })}
          />
          Lucrez în supervizare
        </label>
      </fieldset>
      {PARTS.map(([part, title]) => (
        <details key={part} className="disclosure">
          <summary>
            {title}
            <Icon name="chevronRight" />
          </summary>
          <div>
            {ORIGINAL.filter((section) => section.part === part).map((section) => (
              <Wording
                key={section.id}
                section={section}
                custom={profile.agreementText?.[section.id]}
              />
            ))}
          </div>
        </details>
      ))}
      <details className="disclosure">
        <summary>
          De verificat cu un jurist
          <Icon name="chevronRight" />
        </summary>
        <div>
          <ul>
            {TO_CHECK.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </details>
      <label className="check">
        <input
          type="checkbox"
          checked={profile.agreementReviewed === AGREEMENT_VERSION}
          onChange={(event) =>
            update({ agreementReviewed: event.target.checked ? AGREEMENT_VERSION : '' })
          }
        />
        Am citit textul și îl folosesc
      </label>
    </section>
  );
}
