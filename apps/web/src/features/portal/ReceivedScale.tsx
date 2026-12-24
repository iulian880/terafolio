import { useId, useState } from 'react';
import {
  hasRiskSignal,
  PHQ9_DIFFICULTY_OPTIONS,
  PHQ9_DIFFICULTY_QUESTION,
  SCALE_FORMS,
  scaleSeverity,
  scoreScale,
} from '@terafolio/shared';
import { useEntities } from '../../local/entities';
import { t } from '../../text/ro';
import { Banner, Button, Icon, toast } from '../../ui';
import {
  answerLabel,
  displayIsoDate,
  formatSeverityLabel,
  riskOf,
  SCALE_MAX_SCORE,
} from '../scales/labels';
import '../scales/scales.css';
import type { FilledScale } from './model';
import { addToDossier, dateOf, inDossier } from './results';

export function ReceivedScale({
  clientId,
  filled,
  onAdded,
}: {
  clientId: string;
  filled: FilledScale;
  onAdded: () => void;
}) {
  const { scale, answers, difficulty } = filled;
  const { name, items } = SCALE_FORMS[scale];
  const added = useEntities((state) => inDossier(state, clientId, filled));
  const [busy, setBusy] = useState(false);
  const id = useId();
  const score = scoreScale(scale, answers);
  const severity = scaleSeverity(scale, score);
  const risk = hasRiskSignal(filled) && riskOf(scale, answers);
  async function add() {
    setBusy(true);
    try {
      await addToDossier(clientId, filled);
      onAdded();
    } catch {
      toast('Rezultatul nu a putut fi adăugat în dosar. Încearcă din nou.', { tone: 'danger' });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div role="group" aria-labelledby={id} className="portal-scale">
      <p className="portal-scale-score">
        <strong id={id}>{name}</strong>{' '}
        <span className="tf-scale-score">
          {score} / {SCALE_MAX_SCORE[scale]}
        </span>{' '}
        {severity && (
          <span className="tf-scale-severity" data-severity={severity}>
            {formatSeverityLabel(severity)}
          </span>
        )}
      </p>
      {t.scales.reading[scale] && <p className="muted">{t.scales.reading[scale]}</p>}
      {risk && (
        <Banner tone="danger" title={'Semnal de risc la întrebarea ' + risk.no}>
          {risk.about}: <strong>{risk.said}</strong>. Evaluează riscul imediat și documentează
          planul de siguranță.
        </Banner>
      )}
      <details className="disclosure">
        <summary>
          Răspunsurile pacientului
          <Icon name="chevronRight" />
        </summary>
        <ol>
          {items.map((text, index) => (
            <li key={text}>
              <span>{text}</span> <strong>{answerLabel(scale, index, answers[index])}</strong>
            </li>
          ))}
        </ol>
        {difficulty !== null && (
          <p>
            {PHQ9_DIFFICULTY_QUESTION} <strong>{PHQ9_DIFFICULTY_OPTIONS[difficulty]}</strong>
          </p>
        )}
        <small>{t.scales.form.notDiagnosis}</small>
      </details>
      {added ? (
        <p className="portal-added">
          <Icon name="checkCircle" className="tf-icon-sm" />
          <span>În dosar, cu data {displayIsoDate(dateOf(filled))}</span>
        </p>
      ) : (
        <Button size="sm" variant="primary" loading={busy} onPress={() => void add()}>
          Adaugă în dosar
        </Button>
      )}
    </div>
  );
}
