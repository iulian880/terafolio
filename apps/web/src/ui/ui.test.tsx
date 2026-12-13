import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fmtDate, fmtDateTime, t } from '../text/ro';
import {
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
});

describe('Dialog', () => {
  function DialogHarness() {
    const [open, setOpen] = useState(false);
    return (
      <div>
        <Button onPress={() => setOpen(true)}>Deschide dialog</Button>
        <Dialog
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
        </Dialog>
      </div>
    );
  }

  it('Dialog traps focus and closes on Escape returning focus to trigger', async () => {
    const user = userEvent.setup();
    render(<DialogHarness />);

    const trigger = screen.getByRole('button', { name: 'Deschide dialog' });
    await user.click(trigger);

    const dialog = await screen.findByRole('dialog', { name: 'Confirmă acțiunea' });
    expect(dialog).toBeInTheDocument();
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Tab several times and ensure focus stays trapped inside the dialog
    await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(trigger);
  });
});

describe('Toast', () => {
  beforeEach(() => {
    clearToasts();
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
