import { useId, useState, type FormEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  hasRiskSignal,
  IsoDateSchema,
  PHQ9_DIFFICULTY_OPTIONS,
  PHQ9_DIFFICULTY_QUESTION,
  SCALE_FORMS,
  SCALE_KINDS,
  scaleOptions,
  scaleSeverity,
  scoreScale,
  STRES10_QUESTION,
  STRES10_TITLE,
  type ScaleKind,
} from '@terafolio/shared';
import { selectSessionsForClient, useEntities } from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { createScaleResult } from '../../local/scales';
import { t } from '../../text/ro';
import { Banner, Button, SelectField, Sheet, TextField, toast } from '../../ui';
import {
  displayIsoDate,
  formatSeverityLabel,
  isQuestionScale,
  riskOf,
  SCALE_MAX_SCORE,
  SCALE_SHORT_LABELS,
} from './labels';
import './scales.css';

export interface ScaleFormSheetProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  clientId: string;
  defaultScale?: ScaleKind;
  defaultSessionId?: string | null;
}

function initialAnswers(scale: ScaleKind): Array<number | null> {
  return isQuestionScale(scale) ? SCALE_FORMS[scale].items.map(() => null) : [null];
}

const STRESS_VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export function ScaleFormSheet({
  isOpen,
  onOpenChange,
  clientId,
  defaultScale = 'phq9',
  defaultSessionId = null,
}: ScaleFormSheetProps) {
  const formId = useId();

  return (
    <Sheet
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={t.scales.addTitle}
      footer={
        <>
          <Button variant="secondary" onPress={() => onOpenChange(false)}>
            {t.common.cancel}
          </Button>
          <Button variant="primary" type="submit" form={formId}>
            {t.scales.form.save}
          </Button>
        </>
      }
    >
      <ScaleFormBody
        formId={formId}
        clientId={clientId}
        defaultScale={defaultScale}
        defaultSessionId={defaultSessionId}
        onClose={() => onOpenChange(false)}
      />
    </Sheet>
  );
}

interface ScaleFormBodyProps {
  formId: string;
  clientId: string;
  defaultScale: ScaleKind;
  defaultSessionId: string | null;
  onClose: () => void;
}

function ScaleFormBody({
  formId,
  clientId,
  defaultScale,
  defaultSessionId,
  onClose,
}: ScaleFormBodyProps) {
  const sessions = useEntities(useShallow((state) => selectSessionsForClient(state, clientId)));
  const [scale, setScale] = useState<ScaleKind>(defaultScale);
  const [date, setDate] = useState<string>(() => todayIsoDate());
  const [sessionId, setSessionId] = useState<string>(defaultSessionId ?? '');
  const [answers, setAnswers] = useState<Array<number | null>>(() => initialAnswers(defaultScale));
  const [difficulty, setDifficulty] = useState<0 | 1 | 2 | 3 | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sessionOptions = [
    { value: '', label: 'Fără ședință asociată' },
    ...sessions.map((s) => ({
      value: s.id,
      label: `Ședința ${s.data.sessionNo} · ${displayIsoDate(s.data.date)}`,
    })),
  ];

  const handleScaleChange = (next: ScaleKind) => {
    if (next === scale) return;
    setScale(next);
    setAnswers(initialAnswers(next));
    setDifficulty(null);
    setError(null);
  };

  const setAnswer = (index: number, value: number) => {
    setAnswers((prev) => {
      const next = [...prev];
      next[index] = value;
      return next;
    });
    if (error) setError(null);
  };

  const answeredCount = answers.filter((v) => v !== null).length;
  const totalItems = answers.length;
  const numericAnswers = answers.map((v) => v ?? 0);
  const liveScore = scoreScale(scale, numericAnswers);
  const liveSeverity = scaleSeverity(scale, liveScore);
  const form = isQuestionScale(scale) ? { scale, ...SCALE_FORMS[scale] } : null;
  const risk = hasRiskSignal({ scale, answers: numericAnswers }) ? riskOf(scale) : null;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!IsoDateSchema.safeParse(date).success) {
      setError('Introdu o dată calendaristică validă.');
      return;
    }
    if (answers.some((v) => v === null)) {
      setError('Completează toate întrebările scalei înainte de salvare.');
      return;
    }
    const finalized = answers as number[];
    try {
      createScaleResult({
        clientId,
        sessionId: sessionId || null,
        scale,
        answers: finalized,
        difficulty: scale === 'phq9' ? difficulty : null,
        date,
      });
      toast(t.scales.toasts.created, { tone: 'success' });
      onClose();
    } catch {
      setError('Evaluarea nu a putut fi salvată. Verifică datele și încearcă din nou.');
    }
  };

  return (
    <form id={formId} className="tf-scale-form" onSubmit={handleSubmit} noValidate>
      <div className="tf-scales-filter-group" role="group" aria-label="Selectează scala">
        {SCALE_KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            className="tf-scale-chip"
            aria-pressed={scale === kind}
            onClick={() => handleScaleChange(kind)}
          >
            {SCALE_SHORT_LABELS[kind]}
          </button>
        ))}
      </div>

      <div className="tf-scale-form-meta">
        <TextField
          label={t.scales.form.date}
          type="date"
          value={date}
          onChange={(val) => {
            setDate(val);
            if (error) setError(null);
          }}
        />
        <SelectField
          label="Ședință asociată"
          value={sessionId}
          onChange={setSessionId}
          options={sessionOptions}
        />
      </div>

      {form ? (
        <div className="tf-scale-form-heading">
          <h3 className="tf-scale-form-title">{form.title}</h3>
          <p className="tf-scale-form-instruction">{form.instruction}</p>
          {form.lead && <p className="tf-scale-form-instruction">{form.lead}</p>}
        </div>
      ) : (
        <div className="tf-scale-form-heading">
          <h3 className="tf-scale-form-title">{STRES10_TITLE}</h3>
        </div>
      )}

      {form ? (
        <div className="tf-scale-items">
          {form.items.map((itemText, index) => (
            <fieldset key={itemText} className="tf-scale-item">
              <legend className="tf-scale-item-legend">
                {index + 1}. {itemText}
              </legend>
              <div className="tf-scale-options-4">
                {scaleOptions(form.scale, index).map(({ label, points }) => (
                  <button
                    key={label}
                    type="button"
                    className="tf-scale-option-btn"
                    aria-pressed={answers[index] === points}
                    onClick={() => setAnswer(index, points)}
                  >
                    <span className="tf-scale-option-num">{points}</span>
                    <span>{label}</span>
                  </button>
                ))}
              </div>
              {risk && index === risk.no - 1 ? (
                <Banner tone="danger" title={t.scales.riskAlertTitle(form.name, risk.no)}>
                  {t.scales.riskAlertBody(risk.no)}
                </Banner>
              ) : null}
            </fieldset>
          ))}

          {scale === 'phq9' ? (
            <fieldset className="tf-scale-item">
              <legend className="tf-scale-item-legend">
                {PHQ9_DIFFICULTY_QUESTION} ({t.common.optional} — nu intră în scor)
              </legend>
              <div className="tf-scale-options-4">
                {PHQ9_DIFFICULTY_OPTIONS.map((optLabel, optIndex) => {
                  const val = optIndex as 0 | 1 | 2 | 3;
                  return (
                    <button
                      key={val}
                      type="button"
                      className="tf-scale-option-btn"
                      aria-pressed={difficulty === val}
                      onClick={() => setDifficulty((prev) => (prev === val ? null : val))}
                    >
                      <span>{optLabel}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ) : null}
        </div>
      ) : (
        <fieldset className="tf-scale-item">
          <legend className="tf-scale-item-legend">{STRES10_QUESTION}</legend>
          <div className="tf-scale-stress-grid">
            {STRESS_VALUES.map((val) => (
              <button
                key={val}
                type="button"
                className="tf-scale-stress-btn"
                aria-pressed={answers[0] === val}
                onClick={() => setAnswer(0, val)}
              >
                {val}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <div className="tf-scale-live-summary" aria-live="polite">
        <span className="tf-scale-live-label">
          {t.scales.form.score} ({answeredCount}/{totalItems})
        </span>
        <div className="tf-scale-live-values">
          <span className="tf-scale-score">
            {scale === 'stres10' && answers[0] === null
              ? '— / 10'
              : `${liveScore} / ${SCALE_MAX_SCORE[scale]}`}
          </span>
          {liveSeverity ? (
            <span className="tf-scale-severity" data-severity={liveSeverity}>
              {formatSeverityLabel(liveSeverity)}
            </span>
          ) : null}
        </div>
      </div>

      {t.scales.reading[scale] && <p className="tf-scale-note">{t.scales.reading[scale]}</p>}
      {form ? <p className="tf-scale-note">{t.scales.form.notDiagnosis}</p> : null}

      {error ? <Banner tone="danger">{error}</Banner> : null}

      {form ? <p className="tf-scale-license">{form.license}</p> : null}
    </form>
  );
}
