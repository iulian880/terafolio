import { useRef, type KeyboardEvent } from 'react';
import type { BinderId, BINDERS } from './landing-text';

type Binder = (typeof BINDERS)[number];

/** Symbolic, CSS-drawn page of each binder: never a screenshot of the app. */
export function BinderArt({ id }: { id: BinderId }) {
  switch (id) {
    case 'protocol':
      return (
        <div className="lp-art lp-art-protocol">
          <div className="lp-art-head">
            <span>Protocol de ședință terapeutică</span>
            <span className="lp-art-nr">Nr. 0042</span>
          </div>
          <div className="lp-accpi">
            <span className="lp-q lp-q1">Cum este clientul astăzi?</span>
            <span className="lp-q lp-q2">Ce se conturează?</span>
            <span className="lp-q lp-q3">Ce am lucrat astăzi?</span>
            <span className="lp-q lp-q4">Ce am făcut ca terapeut?</span>
            <span className="lp-q lp-q5">Cu ce rămân după această ședință?</span>
          </div>
        </div>
      );
    case 'programari':
      return (
        <div className="lp-art lp-art-rows">
          <div className="lp-art-head">
            <span>Săptămâna aceasta</span>
          </div>
          <ul>
            <li>
              <span className="lp-num">Luni 10:00</span> Dosar <span className="lp-num">#007</span>
              <em>săptămânal</em>
            </li>
            <li>
              <span className="lp-num">Marți 17:30</span> Dosar <span className="lp-num">#012</span>
              <em>la două săptămâni</em>
            </li>
            <li>
              <span className="lp-num">Joi 09:00</span> Dosar <span className="lp-num">#003</span>
              <em>săptămânal</em>
            </li>
          </ul>
        </div>
      );
    case 'plati':
      return (
        <div className="lp-art lp-art-rows">
          <div className="lp-art-head">
            <span>Decembrie</span>
          </div>
          <ul>
            <li>
              Dosar <span className="lp-num">#007</span> <span className="lp-num">200 RON</span>
              <em>plătit</em>
            </li>
            <li>
              Dosar <span className="lp-num">#012</span> <span className="lp-num">180 RON</span>
              <em>de încasat</em>
            </li>
            <li className="lp-total">
              Încasat luna aceasta <span className="lp-num">2.340 RON</span>
            </li>
          </ul>
        </div>
      );
    case 'scale':
      return (
        <div className="lp-art lp-art-rows">
          <div className="lp-art-head">
            <span>PHQ-9 · dosar #007</span>
          </div>
          <ul>
            <li>
              <span className="lp-num">septembrie</span> <span className="lp-num">14</span>
              <em>moderat</em>
            </li>
            <li>
              <span className="lp-num">octombrie</span> <span className="lp-num">11</span>
              <em>moderat</em>
            </li>
            <li>
              <span className="lp-num">noiembrie</span> <span className="lp-num">8</span>
              <em>ușor</em>
            </li>
          </ul>
        </div>
      );
    case 'supervizare':
      return (
        <div className="lp-art lp-art-notes">
          <div className="lp-art-head">
            <span>Rezumat de caz · dosar #007</span>
          </div>
          <p>Motivul venirii</p>
          <i />
          <i />
          <p>Ipoteze de lucru</p>
          <i />
          <p>Întrebări pentru supervizare</p>
          <i />
          <i />
        </div>
      );
    case 'securitate':
      return (
        <div className="lp-art lp-art-cipher">
          <div className="lp-art-head">
            <span>Ce vezi tu</span>
          </div>
          <p className="lp-plain">Ședința 12 · dosar #007 · „a dormit mai bine”</p>
          <div className="lp-art-head">
            <span>Ce vede serverul</span>
          </div>
          <p className="lp-num lp-cipher">9f3a·c41e·07bd·52f8·e6a1·3d90·b7c4·1e2f</p>
        </div>
      );
  }
}

export const binderTabId = (id: BinderId) => `lp-tab-${id}`;
const PANEL_ID = 'lp-binder-page';

/**
 * The landing page's signature: binders on a brass shelf. Each spine is a tab (roving tabindex,
 * arrows/Home/End); the chosen binder leans out of the row and its page rises above the shelf.
 * Controlled, so the table of contents further down can open a binder too.
 */
export function Shelf({
  binders,
  label,
  selected,
  onSelect,
}: {
  binders: readonly Binder[];
  label: string;
  selected: BinderId;
  onSelect: (id: BinderId) => void;
}) {
  const tabs = useRef(new Map<BinderId, HTMLButtonElement>());
  const current = binders.find((b) => b.id === selected) ?? binders[0];

  function select(index: number) {
    const next = binders[(index + binders.length) % binders.length];
    if (!next) return;
    onSelect(next.id);
    tabs.current.get(next.id)?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const moves: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowDown: index + 1,
      ArrowLeft: index - 1,
      ArrowUp: index - 1,
      Home: 0,
      End: binders.length - 1,
    };
    const target = moves[event.key];
    if (target === undefined) return;
    event.preventDefault();
    select(target);
  }

  if (!current) return null;
  return (
    <div className="lp-shelf">
      <div className="lp-shelf-row">
        <div role="tablist" aria-label={label} className="lp-spines">
          {binders.map((binder, index) => {
            const active = binder.id === selected;
            return (
              <button
                key={binder.id}
                ref={(node) => {
                  if (node) tabs.current.set(binder.id, node);
                  else tabs.current.delete(binder.id);
                }}
                type="button"
                role="tab"
                id={binderTabId(binder.id)}
                aria-selected={active}
                aria-controls={PANEL_ID}
                tabIndex={active ? 0 : -1}
                className={`lp-spine lp-c-${binder.id}`}
                onClick={() => onSelect(binder.id)}
                onKeyDown={(event) => onKeyDown(event, index)}
              >
                <span>{binder.spine}</span>
              </button>
            );
          })}
        </div>
        <div className="lp-ledge" aria-hidden="true" />
      </div>
      <div
        key={current.id}
        role="tabpanel"
        id={PANEL_ID}
        aria-labelledby={binderTabId(current.id)}
        tabIndex={0}
        className={`lp-page lp-c-${current.id}`}
      >
        <p className="lp-page-label">{current.spine}</p>
        <div aria-hidden="true">
          <BinderArt id={current.id} />
        </div>
        <h3>{current.title}</h3>
        <p>{current.body}</p>
      </div>
    </div>
  );
}
