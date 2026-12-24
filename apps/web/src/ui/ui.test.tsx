import { StrictMode, useState } from 'react';
import { readFileSync } from 'node:fs';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fmtDate, fmtDateTime, t } from '../text/ro';
import {
  AutoGrowTextarea,
  Banner,
  Button,
  CodeInput,
  Dialog,
  PasswordField,
  Sheet,
  Spinner,
  TextField,
  ToastRegion,
  clearToasts,
  toast,
} from './index';

function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) {
      collectStrings(item, out);
    }
  } else if (value && typeof value === 'object') {
    for (const entry of Object.values(value)) {
      collectStrings(entry, out);
    }
  }
  return out;
}

describe('ro.ts text & formatters', () => {
  it('ro.ts has no cedilla diacritics', () => {
    const cedillaRe = /[\u015f\u0163\u015e\u0162]/;
    const allStrings = collectStrings(t);
    expect(allStrings.length).toBeGreaterThan(20);
    for (const s of allStrings) {
      expect(s).not.toMatch(cedillaRe);
    }
  });

  it('fmtDate and fmtDateTime format dd.mm.yyyy in Europe/Bucharest', () => {
    // 2026-07-15T10:30:00Z is 13:30 in Europe/Bucharest (UTC+3 in summer)
    const summer = new Date('2026-07-15T10:30:00.000Z');
    expect(fmtDate(summer)).toBe('15.07.2026');
    expect(fmtDateTime(summer)).toBe('15.07.2026, 13:30');

    // 2026-01-05T22:15:00Z is 06.01.2026, 00:15 in Europe/Bucharest (UTC+2 in winter)
    const winterRollover = '2026-01-05T22:15:00.000Z';
    expect(fmtDate(winterRollover)).toBe('06.01.2026');
    expect(fmtDateTime(winterRollover)).toBe('06.01.2026, 00:15');
  });
});

function cellAt(cells: HTMLElement[], index: number): HTMLInputElement {
  const el = cells[index];
  if (!(el instanceof HTMLInputElement)) {
    throw new Error(`Expected HTMLInputElement at index ${index}`);
  }
  return el;
}

describe('CodeInput', () => {
  function CodeHarness({
    length,
    onComplete,
  }: {
    length: 6 | 8;
    onComplete: (code: string) => void;
  }) {
    const [value, setValue] = useState('');
    return (
      <CodeInput
        label="Cod de verificare"
        length={length}
        value={value}
        onChange={setValue}
        onComplete={onComplete}
      />
    );
  }

  it('CodeInput accepts pasted 8 digits and calls onComplete once', async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    render(<CodeHarness length={8} onComplete={onComplete} />);

    const cells = screen.getAllByRole('textbox');
    expect(cells).toHaveLength(8);

    await user.click(cellAt(cells, 2));
    await user.paste('1234 5678');

    expect(cells.map((el) => (el as HTMLInputElement).value).join('')).toBe('12345678');
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith('12345678');
  });

  it('CodeInput ignores non-digits', async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    render(<CodeHarness length={6} onComplete={onComplete} />);

    const cells = screen.getAllByRole('textbox');
    expect(cells).toHaveLength(6);

    await user.click(cellAt(cells, 0));
    await user.keyboard('a!b@c1d2e3');

    expect(cells.map((el) => (el as HTMLInputElement).value).join('')).toBe('123');
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('keeps later digits in place when replacing a deleted digit', async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    render(<CodeHarness length={6} onComplete={onComplete} />);
    const cells = screen.getAllByRole('textbox');
    await user.click(cellAt(cells, 0));
    await user.paste('123456');
    await user.click(cellAt(cells, 2));
    await user.keyboard('{Backspace}');
    expect(cellAt(cells, 2)).toHaveValue('');
    expect(cellAt(cells, 3)).toHaveValue('4');
    await user.keyboard('9');
    expect(onComplete).toHaveBeenCalledTimes(2);
    expect(onComplete).toHaveBeenLastCalledWith('129456');
    expect(cellAt(cells, 3)).toHaveFocus();
  });
});

describe('PasswordField', () => {
  it('PasswordField toggles visibility with accessible button', async () => {
    const user = userEvent.setup();
    render(<PasswordField label="Parolă" />);

    const input = screen.getByLabelText('Parolă') as HTMLInputElement;
    expect(input.type).toBe('password');

    const toggle = screen.getByRole('button', { name: t.auth.showPassword });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    await user.click(toggle);
    expect(input.type).toBe('text');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(toggle).toHaveAccessibleName(t.auth.hidePassword);

    await user.click(toggle);
    expect(input.type).toBe('password');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
  });

  it('renders React Aria validate errors on PasswordField and TextField without errorMessage prop', async () => {
    const user = userEvent.setup();
    render(
      <form onSubmit={(e) => e.preventDefault()}>
        <PasswordField
          label="Parolă test"
          validate={(v) => (v === 'bad' ? 'Parolă invalidă' : null)}
        />
        <TextField label="Text test" validate={(v) => (v === 'bad' ? 'Valoare invalidă' : null)} />
        <Button type="submit">Trimite</Button>
      </form>,
    );

    await user.type(screen.getByLabelText('Parolă test'), 'bad');
    await user.type(screen.getByLabelText('Text test'), 'bad');
    await user.click(screen.getByRole('button', { name: 'Trimite' }));

    expect(await screen.findByText('Parolă invalidă')).toBeVisible();
    expect(await screen.findByText('Valoare invalidă')).toBeVisible();
  });
});

it('provides the React Aria pressable rule in an external stylesheet before mounting', () => {
  const html = readFileSync('index.html', 'utf8');
  const head = new DOMParser().parseFromString(html, 'text/html').head;
  const href = head
    .querySelector('link#react-aria-pressable-style[rel="stylesheet"]')
    ?.getAttribute('href');
  expect(href).toMatch(/^\/[^/]/);
  expect(readFileSync(`public${href}`, 'utf8')).toMatch(
    /\[data-react-aria-pressable\]\s*\{\s*touch-action:\s*pan-x pan-y pinch-zoom/,
  );
});

describe.each([{ Overlay: Dialog }, { Overlay: Sheet }])('$Overlay.name', ({ Overlay }) => {
  function DialogHarness() {
    const [open, setOpen] = useState(false);
    return (
      <div>
        <Button onPress={() => setOpen(true)}>Deschide dialog</Button>
        <Overlay
          isOpen={open}
          onOpenChange={setOpen}
          title="Confirmă acțiunea"
          footer={
            <Button variant="primary" onPress={() => setOpen(false)}>
              Confirmă
            </Button>
          }
        >
          <TextField label="Notă rapidă" />
        </Overlay>
      </div>
    );
  }

  it('opens without inline styles and traps focus until Escape restores the trigger', async () => {
    const user = userEvent.setup();
    render(<DialogHarness />);

    const trigger = screen.getByRole('button', { name: 'Deschide dialog' });
    await user.click(trigger);

    const dialog = await screen.findByRole('dialog', { name: 'Confirmă acțiunea' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(document.querySelector('style, [style]')).toBeNull();
    expect(trigger.closest('[inert],[aria-hidden=true]')).not.toBeNull();
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Both ends of the tab order wrap inside the surface.
    await user.tab();
    expect(screen.getByRole('button', { name: t.common.close })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Confirmă' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: t.common.close })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('textbox')).toHaveFocus();

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(trigger.closest('[inert],[aria-hidden=true]')).toBeNull();
      expect(trigger).toHaveFocus();
    });
  });

  it('dismisses on outside click and close button', async () => {
    const user = userEvent.setup();
    render(<DialogHarness />);
    const trigger = screen.getByRole('button', { name: 'Deschide dialog' });
    await user.click(trigger);
    await user.click(document.body);
    await waitFor(() => expect(trigger).toHaveFocus());
    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: t.common.close }));
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('keeps a non-dismissable surface open on Escape and outside clicks', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <Overlay isOpen onOpenChange={onOpenChange} isDismissable={false} title="Detalii">
        Conținut
      </Overlay>,
    );
    const dialog = screen.getByRole('dialog');
    expect(screen.queryByRole('button', { name: t.common.close })).toBeNull();
    await user.keyboard('{Escape}');
    await user.click(document.body);
    expect(dialog).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});

describe('Toast', () => {
  beforeEach(() => {
    clearToasts();
  });

  it('replaces passive confirmations but retains warnings and undo actions', () => {
    toast('Creat', { tone: 'success' });
    toast('Salvat', { tone: 'success', action: { label: 'Anulează', onClick: () => {} } });
    toast('Atenție', { tone: 'warning' });
    toast('Salvat', { tone: 'success' });
    render(<ToastRegion />);
    expect(screen.queryByText('Creat')).toBeNull();
    expect(screen.getAllByText('Salvat')).toHaveLength(2);
    expect(screen.getByText('Anulează')).toBeVisible();
    expect(screen.getByText('Atenție')).toBeVisible();
  });

  it('puts earlier confirmations away when a dialog opens and keeps what is said from it', () => {
    toast('Salvat', { tone: 'success' });
    toast('Șters', { tone: 'success', action: { label: 'Anulează', onClick: () => {} } });
    toast('Atenție', { tone: 'warning' });
    render(
      <>
        <ToastRegion />
        <Dialog isOpen onOpenChange={() => {}} title="Foaie">
          Text
        </Dialog>
      </>,
    );
    expect(screen.queryByText('Salvat')).toBeNull();
    expect(screen.getByText('Șters')).toBeInTheDocument();
    expect(screen.getByText('Atenție')).toBeInTheDocument();
    act(() => void toast('Din foaie', { tone: 'success' }));
    expect(screen.getByText('Din foaie')).toBeInTheDocument();
    // No rule may hide it behind the dialog.
    expect(readFileSync('src/styles/app.css', 'utf8')).not.toMatch(
      /:has\(\.tf-modal-overlay\)[^{]*\.tf-toast/,
    );
  });

  it('toast renders in aria-live region', async () => {
    render(<ToastRegion />);

    const region = screen.getByRole('status');
    expect(region).toHaveAttribute('aria-live', 'polite');

    toast('Profilul a fost salvat.', { tone: 'success', durationMs: 0 });

    await waitFor(() => {
      expect(region).toHaveTextContent('Profilul a fost salvat.');
    });
  });
});

describe('Additional primitives smoke tests', () => {
  it('CodeInput supports Backspace and arrow navigation', async () => {
    const user = userEvent.setup();
    function NavHarness() {
      const [val, setVal] = useState('12');
      return <CodeInput label="Cod" length={6} value={val} onChange={setVal} />;
    }
    render(<NavHarness />);

    const cells = screen.getAllByRole('textbox');
    await user.click(cellAt(cells, 2));
    await user.keyboard('{Backspace}');
    expect(cellAt(cells, 1).value).toBe('');
    expect(document.activeElement).toBe(cellAt(cells, 1));

    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(cellAt(cells, 0));
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(cellAt(cells, 1));
  });

  it('renders Banner, Spinner, and Sheet cleanly without inline styles', () => {
    const { container } = render(
      <div>
        <Banner tone="warning" title="Sincronizare în așteptare">
          Datele vor fi trimise când conexiunea revine.
        </Banner>
        <Spinner label="Se încarcă..." />
        <Sheet isOpen={false} onOpenChange={() => {}} title="Detalii">
          Conținut
        </Sheet>
      </div>,
    );

    expect(screen.getByText('Sincronizare în așteptare')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Se încarcă...' })).toBeInTheDocument();
    expect(container.querySelector('[style]')).toBeNull();
  });
});

it('arată cuvintele găsite și după o remontare, până la prima editare', async () => {
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  const place = { start: 3, end: 7 };
  function Field() {
    const [value, setValue] = useState('Un tren albastru');
    return <AutoGrowTextarea label="Notițe" value={value} onChange={setValue} mark={place} />;
  }
  render(
    <StrictMode>
      <Field />
    </StrictMode>,
  );
  const field = screen.getByLabelText('Notițe');
  // Strict mode mounts twice. The screen around it may have moved in the meantime.
  expect(scroll).toHaveBeenCalledTimes(2);
  expect(document.querySelector('mark')).toHaveTextContent('tren');
  expect(document.activeElement).toContainElement(field);
  expect(field).not.toHaveFocus();
  const user = userEvent.setup();
  await user.type(field, 'x{Backspace}');
  expect(field).toHaveValue('Un tren albastru');
  expect(document.querySelector('mark')).toBeNull();
  expect(field).toHaveFocus();
  expect(scroll).toHaveBeenCalledTimes(2);
});
