import { useState } from 'react';
import {
  DOSSIER_SECTIONS,
  FOLDER_COLORS,
  PROFILE_ID,
  type DossierSection,
  type FolderColor,
} from '@terafolio/shared';
import { useEntities, selectProfile } from '../../local/entities';
import { t } from '../../text/ro';
import { Button, Icon, Sheet } from '../../ui';
import { pulse } from '../../ui/haptics';

const labels: Record<FolderColor, string> = {
  auto: 'Tema aplicației',
  wheat: 'Miere',
  sage: 'Salvie',
  sky: 'Senin',
  iris: 'Lavandă',
  rose: 'Trandafir',
  apricot: 'Caisă',
};

/** Everyday sections first: the first two sit next to the summary, the others under "Mai multe". */
const DEFAULT_ORDER: readonly DossierSection[] = [
  ...new Set<DossierSection>(['sessions', 'plan', ...DOSSIER_SECTIONS]),
];
export const VISIBLE_SECTIONS = 2;
export function orderedSections(preferences?: readonly DossierSection[]) {
  return [...new Set([...(preferences ?? []), ...DEFAULT_ORDER])];
}

export function FolderOptions({
  color = 'auto',
  changeColor,
}: {
  color?: FolderColor;
  changeColor: (value: FolderColor) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        <span className="folder-swatch" data-folder={color} aria-hidden="true" />
        <span>Personalizează dosarul</span>
        <Icon name="chevronRight" />
      </button>
      {open && <Preferences color={color} changeColor={changeColor} close={() => setOpen(false)} />}
    </>
  );
}

function Preferences({
  color,
  changeColor,
  close,
}: {
  color: FolderColor;
  changeColor: (value: FolderColor) => void;
  close: () => void;
}) {
  const [initialColor] = useState(color);
  const [chosen, choose] = useState(initialColor);
  const [initialOrder] = useState(() =>
    orderedSections(selectProfile(useEntities.getState()).dossierSections),
  );
  const [order, setOrder] = useState(initialOrder);
  const [announcement, announce] = useState('');
  function move(name: DossierSection, delta: number) {
    const next = [...order];
    const index = order.indexOf(name);
    next.splice(index, 1);
    next.splice(index + delta, 0, name);
    setOrder(next);
    announce(t.dossier.tabs[name] + ' pe poziția ' + (index + delta + 1));
    pulse();
  }
  function apply() {
    if (chosen !== initialColor) changeColor(chosen);
    const store = useEntities.getState();
    if (order.some((item, index) => item !== initialOrder[index])) {
      store.put('profile', PROFILE_ID, { dossierSections: order });
    }
    close();
  }
  return (
    <Sheet
      isOpen
      title="Personalizează dosarul"
      onOpenChange={(open) => {
        if (!open) close();
      }}
      footer={
        <>
          <Button variant="ghost" onPress={close}>
            Anulează
          </Button>
          <Button variant="primary" onPress={apply}>
            Aplică
          </Button>
        </>
      }
    >
      <div className="folder-options">
        <fieldset>
          <legend>Culoarea acestui dosar</legend>
          <div className="folder-swatches">
            {FOLDER_COLORS.map((value) => (
              <label key={value} title={labels[value]}>
                <input
                  type="radio"
                  name="folder-color"
                  checked={chosen === value}
                  onChange={() => choose(value)}
                  aria-label={labels[value]}
                />
                <span data-folder={value} className="folder-swatch">
                  {chosen === value && <Icon name="check" />}
                </span>
              </label>
            ))}
          </div>
          <p className="muted" aria-live="polite">
            {labels[chosen]}
          </p>
        </fieldset>
        <div>
          <h3>Ordinea secțiunilor</h3>
          <p className="muted">
            Se aplică tuturor dosarelor. Primele două stau lângă Rezumat, restul în „Mai multe”.
          </p>
          <ol className="folder-order">
            {order.map((name, index) => (
              <li key={name}>
                {t.dossier.tabs[name]}
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={'Mută mai sus ' + t.dossier.tabs[name]}
                  isDisabled={index === 0}
                  onPress={() => move(name, -1)}
                >
                  <Icon name="chevronLeft" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={'Mută mai jos ' + t.dossier.tabs[name]}
                  isDisabled={index === order.length - 1}
                  onPress={() => move(name, 1)}
                >
                  <Icon name="chevronRight" />
                </Button>
              </li>
            ))}
          </ol>
          <span role="status" className="sr-only">
            {announcement}
          </span>
          <Button size="sm" variant="ghost" onPress={() => setOrder([...DEFAULT_ORDER])}>
            Restabilește ordinea inițială
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
