import { useId, useState, type FormEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  GAD7_INSTRUCTION,
  GAD7_ITEMS,
  GAD7_TITLE,
  IsoDateSchema,
  PFIZER_SCALE_LICENSE,
  PHQ9_DIFFICULTY_OPTIONS,
  PHQ9_DIFFICULTY_QUESTION,
  PHQ9_INSTRUCTION,
  PHQ9_ITEMS,
  PHQ9_TITLE,
  PHQ_GAD_ANSWER_OPTIONS,
  SCALE_KINDS,
  scaleSeverity,
  scoreScale,
  STRES10_QUESTION,
  STRES10_TITLE,
  type ScaleKind,
} from '@dc/shared';
import { selectSessionsForClient, useEntities } from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { createScaleResult } from '../../local/scales';
import { t } from '../../text/ro';
import { Banner, Button, SelectField, Sheet, TextField, toast } from '../../ui';
import {
  displayIsoDate,
  formatSeverityLabel,
  SCALE_MAX_SCORE,
  SCALE_SHORT_LABELS,
} from './ScaleTrendChart';
import './scales.css';

export interface ScaleFormSheetProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  clientId: string;
  defaultScale?: ScaleKind;
  defaultSessionId?: string | null;
}

function initialAnswers(scale: ScaleKind): Array<number | null> {
  if (scale === 'phq9') return Array<number | null>(9).fill(null);
  if (scale === 'gad7') return Array<number | null>(7).fill(null);
  return [null];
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
  const liveSeverity = scale === 'stres10' ? null : scaleSeverity(scale, liveScore);
  const showPhq9RiskAlert = scale === 'phq9' && (answers[8] ?? 0) > 0;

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

  const items = scale === 'phq9' ? PHQ9_ITEMS : scale === 'gad7' ? GAD7_ITEMS : null;

  return (
    <form id={formId} className="dc-scale-form" onSubmit={handleSubmit} noValidate>
      <div className="dc-scales-filter-group" role="group" aria-label="Selectează scala">
        {SCALE_KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            className="dc-scale-chip"
            aria-pressed={scale === kind}
            onClick={() => handleScaleChange(kind)}
          >
            {SCALE_SHORT_LABELS[kind]}
          </button>
        ))}
      </div>

      <div className="dc-scale-form-meta">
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

      {scale === 'phq9' ? (
        <div className="dc-scale-form-heading">
          <h3 className="dc-scale-form-title">{PHQ9_TITLE}</h3>
          <p className="dc-scale-form-instruction">{PHQ9_INSTRUCTION}</p>
        </div>
      ) : scale === 'gad7' ? (
        <div className="dc-scale-form-heading">
          <h3 className="dc-scale-form-title">{GAD7_TITLE}</h3>
          <p className="dc-scale-form-instruction">{GAD7_INSTRUCTION}</p>
        </div>
      ) : (
        <div className="dc-scale-form-heading">
          <h3 className="dc-scale-form-title">{STRES10_TITLE}</h3>
        </div>
      )}

      {items ? (
        <div className="dc-scale-items">
          {items.map((itemText, index) => (
            <fieldset key={itemText} className="dc-scale-item">
              <legend className="dc-scale-item-legend">
                {index + 1}. {itemText}
              </legend>
              <div className="dc-scale-options-4">
                {PHQ_GAD_ANSWER_OPTIONS.map((optionLabel, optValue) => (
                  <button
                    key={optValue}
                    type="button"
                    className="dc-scale-option-btn"
                    aria-pressed={answers[index] === optValue}
                    onClick={() => setAnswer(index, optValue)}
                  >
                    <span className="dc-scale-option-num">{optValue}</span>
                    <span>{optionLabel}</span>
                  </button>
                ))}
              </div>
              {scale === 'phq9' && index === 8 && showPhq9RiskAlert ? (
                <Banner tone="danger" title={t.scales.phq9Item9AlertTitle}>
                  {t.scales.phq9Item9AlertBody}
                </Banner>
              ) : null}
            </fieldset>
          ))}

          {scale === 'phq9' ? (
            <fieldset className="dc-scale-item">
              <legend className="dc-scale-item-legend">
                {PHQ9_DIFFICULTY_QUESTION} ({t.common.optional} — nu intră în scor)
              </legend>
              <div className="dc-scale-options-4">
                {PHQ9_DIFFICULTY_OPTIONS.map((optLabel, optIndex) => {
                  const val = optIndex as 0 | 1 | 2 | 3;
                  return (
                    <button
                      key={val}
                      type="button"
                      className="dc-scale-option-btn"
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
        <fieldset className="dc-scale-item">
          <legend className="dc-scale-item-legend">{STRES10_QUESTION}</legend>
          <div className="dc-scale-stress-grid">
            {STRESS_VALUES.map((val) => (
              <button
                key={val}
                type="button"
                className="dc-scale-stress-btn"
                aria-pressed={answers[0] === val}
                onClick={() => setAnswer(0, val)}
              >
                {val}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <div className="dc-scale-live-summary" aria-live="polite">
        <span className="dc-scale-live-label">
          {t.scales.form.score} ({answeredCount}/{totalItems})
        </span>
        <div className="dc-scale-live-values">
          <span className="dc-scale-score">
            {scale === 'stres10' && answers[0] === null
              ? '— / 10'
              : `${liveScore} / ${SCALE_MAX_SCORE[scale]}`}
          </span>
          {liveSeverity ? (
            <span className="dc-scale-severity" data-severity={liveSeverity}>
              {formatSeverityLabel(liveSeverity)}
            </span>
          ) : null}
        </div>
      </div>

      {scale === 'phq9' || scale === 'gad7' ? (
        <p className="dc-scale-note">{t.scales.form.notDiagnosis}</p>
      ) : null}

      {error ? <Banner tone="danger">{error}</Banner> : null}

      {scale === 'phq9' || scale === 'gad7' ? (
        <p className="dc-scale-license">{PFIZER_SCALE_LICENSE}</p>
      ) : null}
    </form>
  );
}
