import { Fragment, useId } from 'react';
import {
  hasRiskSignal,
  PHQ9_DIFFICULTY_OPTIONS,
  PHQ9_DIFFICULTY_QUESTION,
  SCALE_FORMS,
  scaleOptions,
  type ScaleOption,
} from '@terafolio/shared';
import { fmtCount } from '../../text/ro';
import { Button, Icon } from '../../ui';
import type { FilledScale, PortalScale } from './model';
import { helpLines } from './questionnaires';

export interface ScaleDraft {
  answers: (number | null)[];
  difficulty: number | null;
}
/** Only what the patient started. A questionnaire that is not here is not sent. */
export type ScaleDrafts = Partial<Record<PortalScale, ScaleDraft>>;

export const unanswered = (draft?: ScaleDraft) =>
  draft?.answers.filter((value) => value === null).length ?? 0;
const same = (a?: ScaleDraft, b?: ScaleDraft) =>
  JSON.stringify([a?.answers, a?.difficulty]) === JSON.stringify([b?.answers, b?.difficulty]);
export const sameDrafts = (asked: readonly PortalScale[], a: ScaleDrafts, b: ScaleDrafts) =>
  asked.every((scale) => same(a[scale], b[scale]));

export function draftsFrom(asked: readonly PortalScale[], sent: readonly FilledScale[] = []) {
  const drafts: ScaleDrafts = {};
  for (const { scale, answers, difficulty } of sent)
    if (asked.includes(scale)) drafts[scale] = { answers, difficulty };
  return drafts;
}
/** What was filled in but not sent yet, as long as the new version still asks for it. */
export function unsentDrafts(
  asked: readonly PortalScale[],
  drafts: ScaleDrafts,
  sent: ScaleDrafts,
) {
  const kept: ScaleDrafts = {};
  for (const scale of asked)
    if (drafts[scale] && !same(drafts[scale], sent[scale])) kept[scale] = drafts[scale];
  return kept;
}
/** Answers that did not change keep the moment when they were first sent. */
export function filledFrom(
  asked: readonly PortalScale[],
  drafts: ScaleDrafts,
  sent: readonly FilledScale[],
  now: string,
) {
  return asked.flatMap((scale): FilledScale[] => {
    const draft = drafts[scale];
    const answers = draft?.answers.filter((value) => value !== null) ?? [];
    if (!draft || answers.length < draft.answers.length) return [];
    const before = sent.find((item) => item.scale === scale);
    const at = before && same(before, draft) ? before.at : now;
    return [{ scale, answers, difficulty: draft.difficulty, at }];
  });
}

/** Shown to every patient, before anything that can be written or chosen. */
export function ReadLater() {
  return (
    <p className="tf-guest-hint">
      <Icon name="info" />
      <span>
        Terapeutul citește răspunsurile când deschide aplicația, nu imediat. Dacă ești în pericol,
        sună la <a href="tel:112">112</a>.
      </span>
    </p>
  );
}

const difficulties = PHQ9_DIFFICULTY_OPTIONS.map((label, points) => ({ label, points }));

function HelpNow({ scale }: { scale: PortalScale }) {
  const title = useId();
  return (
    <div className="tf-guest-help" role="group" aria-labelledby={title}>
      <strong id={title}>Dacă te gândești să îți faci rău, vorbește cu cineva acum</strong>
      <p>Terapeutul nu primește o alertă și poate citi răspunsul mai târziu.</p>
      <ul>
        {helpLines(scale).map(({ number, name, when }) => (
          <li key={number}>
            <a href={'tel:' + number.replaceAll(' ', '')}>
              <Icon name="phone" />
              <strong>{number}</strong>{' '}
              <span>
                {name} · {when}
              </span>
            </a>
          </li>
        ))}
      </ul>
      <p>Poți merge și la cea mai apropiată cameră de gardă.</p>
    </div>
  );
}

function Question({
  text,
  options,
  points: shown = false,
  value,
  missing = false,
  disabled,
  onChange,
}: {
  text: string;
  options: readonly ScaleOption[];
  /** Some forms print the points next to each answer. */
  points?: boolean | undefined;
  value: number | null;
  missing?: boolean;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <fieldset
      disabled={disabled}
      data-missing={missing || undefined}
      aria-describedby={missing ? id : undefined}
    >
      <legend>{text}</legend>
      {missing && (
        <p id={id} className="tf-field-error">
          Alege un răspuns
        </p>
      )}
      <div className="tf-guest-answers">
        {options.map(({ label, points }) => (
          <label key={label}>
            <input
              type="radio"
              name={id}
              checked={value === points}
              onChange={() => onChange(points)}
            />
            <span>
              {label}
              {shown && <small aria-hidden="true"> {points}</small>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Questionnaire({
  scale,
  draft,
  open,
  missing,
  disabled,
  onOpen,
  onChange,
}: {
  scale: PortalScale;
  draft: ScaleDraft | undefined;
  open: boolean;
  /** Marks what has no answer yet, after the patient tried to send. */
  missing: boolean;
  disabled: boolean;
  onOpen: (open: boolean) => void;
  onChange: (draft: ScaleDraft | undefined) => void;
}) {
  const { name, title, instruction, lead, items, printsPoints, risk, closing, license } =
    SCALE_FORMS[scale];
  const id = useId();
  const answers = draft?.answers ?? items.map(() => null);
  const difficulty = draft?.difficulty ?? null;
  const done = answers.length - answers.filter((value) => value === null).length;
  const complete = done === items.length;
  const action = open ? 'Ascunde' : complete ? 'Vezi' : draft ? 'Continuă' : 'Completează';
  const riskAt = risk?.item ?? -1;
  const help = (
    <div aria-live="polite" key="help">
      {hasRiskSignal({ scale, answers: answers.map((value) => value ?? 0) }) && (
        <HelpNow scale={scale} />
      )}
    </div>
  );
  return (
    <section className="tf-guest-scale" aria-labelledby={id} data-open={open || undefined}>
      <header>
        <h2 id={id}>
          <Icon name={complete ? 'checkCircle' : 'list'} />
          Chestionar {name}
        </h2>
        <p>
          {complete
            ? 'Completat'
            : draft
              ? `${done} din ${items.length} răspunsuri`
              : `${fmtCount(items.length, 'întrebare', 'întrebări')} · cam ${items.length > 5 ? '2 minute' : 'un minut'}`}
        </p>
        <Button size="sm" aria-expanded={open} onPress={() => onOpen(!open)}>
          {action}{' '}
          <span className="sr-only">
            {!open && complete && 'răspunsurile '}
            {name}
          </span>
        </Button>
        {open && <progress aria-hidden="true" value={done} max={items.length} />}
      </header>
      {open && (
        <div>
          {title !== name && <p className="tf-guest-scale-title">{title}</p>}
          <p className="tf-guest-scale-title">{instruction}</p>
          {lead && <p className="tf-guest-scale-title">{lead}</p>}
          {items.map((text, index) => (
            <Fragment key={text}>
              <Question
                text={index + 1 + '. ' + text}
                options={scaleOptions(scale, index)}
                points={printsPoints}
                value={answers[index] ?? null}
                missing={missing && answers[index] === null}
                disabled={disabled}
                onChange={(value) =>
                  onChange({
                    answers: answers.map((old, i) => (i === index ? value : old)),
                    difficulty,
                  })
                }
              />
              {/* Right under the question about suicide or self-harm. */}
              {index === riskAt && help}
            </Fragment>
          ))}
        </div>
      )}
      {/* Still there after the questions are folded. */}
      {!open && help}
      {open && scale === 'phq9' && (
        <Question
          text={PHQ9_DIFFICULTY_QUESTION + ' (opțional)'}
          options={difficulties}
          value={difficulty}
          disabled={disabled}
          onChange={(value) => onChange({ answers, difficulty: value })}
        />
      )}
      {open && (
        <footer>
          <small>
            {closing && <>{closing} </>}
            {license}
          </small>
          {draft && (
            <Button
              size="sm"
              variant="ghost"
              isDisabled={disabled}
              onPress={() => onChange(undefined)}
            >
              Golește <span className="sr-only">{name}</span>
            </Button>
          )}
        </footer>
      )}
    </section>
  );
}
