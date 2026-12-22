import { useState } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../shell/AppShell';
import { NAV_ITEMS } from '../shell/nav';
import { fmtCount, t } from '../text/ro';
import { AutoGrowTextarea, ConfirmCodeDialog, Icon, SelectField, type IconName } from './index';

describe('AutoGrowTextarea', () => {
  function AutoGrowHarness({
    initial = '',
    ruled = false,
    errorMessage,
  }: {
    initial?: string;
    ruled?: boolean;
    errorMessage?: string;
  }) {
    const [val, setVal] = useState(initial);
    return (
      <AutoGrowTextarea
        label="Observații clinice"
        value={val}
        onChange={setVal}
        ruled={ruled}
        placeholder="Scrie aici"
        description="Se salvează automat."
        errorMessage={errorMessage}
      />
    );
  }

  it('renders without any inline style attributes, emits changes and mirrors value + newline', async () => {
    const user = userEvent.setup();
    const { container } = render(<AutoGrowHarness initial="Prima linie" />);

    const textarea = screen.getByLabelText('Observații clinice') as HTMLTextAreaElement;
    expect(textarea).toHaveAttribute('autocomplete', 'off');
    expect(textarea).toHaveAttribute('autocorrect', 'off');
    expect(textarea).toHaveAttribute('spellcheck', 'false');
    expect(textarea.value).toBe('Prima linie');

    const mirror = container.querySelector('.dc-autogrow-mirror');
    expect(mirror).not.toBeNull();
    expect(mirror).toHaveAttribute('aria-hidden', 'true');
    expect(mirror?.textContent).toBe('Prima linie\n');
    expect(container.querySelector('.dc-autogrow-ruled')).toBeNull();

    await user.type(textarea, '\nA doua linie');
    expect(textarea.value).toBe('Prima linie\nA doua linie');
    expect(mirror?.textContent).toBe('Prima linie\nA doua linie\n');

    expect(container.querySelector('[style]')).toBeNull();
    expect(document.querySelector('style, [style]')).toBeNull();
  });

  it('applies .dc-autogrow-ruled when ruled={true} and exposes error state', () => {
    const { container } = render(
      <AutoGrowHarness initial="Text" ruled errorMessage="Câmp obligatoriu." />,
    );

    expect(container.querySelector('.dc-autogrow-ruled')).not.toBeNull();
    const textarea = screen.getByLabelText('Observații clinice');
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Câmp obligatoriu.');
    expect(container.querySelector('[style]')).toBeNull();
  });
});

describe('SelectField', () => {
  it('links label to select, shows errorMessage with aria-invalid, and emits onChange', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    function SelectHarness() {
      const [val, setVal] = useState<'activ' | 'pauza' | 'incheiat'>('activ');
      return (
        <SelectField
          label="Status dosar"
          value={val}
          onChange={(next) => {
            setVal(next);
            onChange(next);
          }}
          description="Starea curentă a dosarului."
          errorMessage="Selectează un status valid."
          options={[
            { value: 'activ', label: 'Activ' },
            { value: 'pauza', label: 'În pauză' },
            { value: 'incheiat', label: 'Încheiat' },
          ]}
        />
      );
    }

    const { container } = render(<SelectHarness />);
    const select = screen.getByLabelText('Status dosar') as HTMLSelectElement;
    expect(select.tagName).toBe('SELECT');
    expect(select.value).toBe('activ');
    expect(select).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Starea curentă a dosarului.')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('Selectează un status valid.');

    await user.selectOptions(select, 'pauza');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('pauza');
    expect(select.value).toBe('pauza');
    expect(container.querySelector('[style]')).toBeNull();
  });
});

describe('ConfirmCodeDialog', () => {
  function ConfirmHarness({
    expectedCode = 'AM',
    pending = false,
    onConfirm,
  }: {
    expectedCode?: string;
    pending?: boolean;
    onConfirm: () => void;
  }) {
    const [open, setOpen] = useState(false);
    return (
      <div>
        <button type="button" onClick={() => setOpen(true)}>
          Șterge dosarul
        </button>
        <ConfirmCodeDialog
          isOpen={open}
          onOpenChange={setOpen}
          title="Ștergere definitivă dosar"
          description="Toate ședințele asociate vor fi șterse definitiv."
          expectedCode={expectedCode}
          confirmLabel="Șterge definitiv"
          onConfirm={onConfirm}
          pending={pending}
        />
      </div>
    );
  }

  it('keeps danger button disabled until expectedCode matches case-insensitively (trimmed) and calls onConfirm once', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<ConfirmHarness expectedCode="AM" onConfirm={onConfirm} />);

    await user.click(screen.getByRole('button', { name: 'Șterge dosarul' }));
    expect(await screen.findByRole('dialog', { name: 'Ștergere definitivă dosar' })).toBeVisible();
    expect(document.querySelector('style, [style]')).toBeNull();

    const confirmBtn = screen.getByRole('button', { name: 'Șterge definitiv' });
    const input = screen.getByRole('textbox');

    expect(confirmBtn).toBeDisabled();

    await user.type(input, 'WRONG');
    expect(confirmBtn).toBeDisabled();

    await user.clear(input);
    await user.type(input, '  am  ');
    expect(confirmBtn).toBeEnabled();

    await user.click(confirmBtn);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('resets typed code on close/reopen and disables controls when pending switches to true', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const { rerender } = render(<ConfirmHarness expectedCode="C01" onConfirm={onConfirm} />);

    await user.click(screen.getByRole('button', { name: 'Șterge dosarul' }));
    await user.type(screen.getByRole('textbox'), 'c01');
    expect(screen.getByRole('button', { name: 'Șterge definitiv' })).toBeEnabled();

    // Close and reopen -> input should be cleared and button disabled again
    await user.click(screen.getByRole('button', { name: t.common.cancel }));
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Șterge dosarul' }));
    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Șterge definitiv' })).toBeDisabled();

    // Type matching code while pending=false -> enabled; then switch to pending=true -> all controls disabled
    await user.type(screen.getByRole('textbox'), 'C01');
    expect(screen.getByRole('button', { name: 'Șterge definitiv' })).toBeEnabled();

    rerender(<ConfirmHarness expectedCode="C01" pending onConfirm={onConfirm} />);
    expect(screen.getByRole('button', { name: 'Șterge definitiv' })).toBeDisabled();
    expect(screen.getByRole('button', { name: t.common.cancel })).toBeDisabled();
    expect(screen.getByRole('textbox')).toBeDisabled();
  });

  it('guards against rapid double-submit for async onConfirm until resolved', async () => {
    const user = userEvent.setup();
    let resolveConfirm: (() => void) | undefined;
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveConfirm = resolve;
        }),
    );

    render(<ConfirmHarness expectedCode="AM" onConfirm={onConfirm} />);

    await user.click(screen.getByRole('button', { name: 'Șterge dosarul' }));
    const input = screen.getByRole('textbox');
    const confirmBtn = screen.getByRole('button', { name: 'Șterge definitiv' });
    const cancelBtn = screen.getByRole('button', { name: t.common.cancel });

    await user.type(input, 'AM');
    expect(confirmBtn).toBeEnabled();

    // Trigger rapid double click while async onConfirm is still pending
    await user.click(confirmBtn);
    await user.click(confirmBtn);

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(confirmBtn).toBeDisabled();
    expect(cancelBtn).toBeDisabled();
    expect(input).toBeDisabled();

    await act(async () => {
      resolveConfirm?.();
    });

    await waitFor(() => {
      expect(confirmBtn).toBeEnabled();
      expect(cancelBtn).toBeEnabled();
      expect(input).toBeEnabled();
    });
  });
});

describe('fmtCount Romanian pluralization', () => {
  it.each([
    [0, 'dosar', 'dosare', '0 dosare'],
    [1, 'dosar', 'dosare', '1 dosar'],
    [2, 'dosar', 'dosare', '2 dosare'],
    [19, 'dosar', 'dosare', '19 dosare'],
    [20, 'dosar', 'dosare', '20 de dosare'],
    [21, 'dosar', 'dosare', '21 de dosare'],
    [100, 'dosar', 'dosare', '100 de dosare'],
    [101, 'dosar', 'dosare', '101 dosare'],
    [119, 'dosar', 'dosare', '119 dosare'],
    [120, 'dosar', 'dosare', '120 de dosare'],
    [1, 'ședință', 'ședințe', '1 ședință'],
    [2, 'ședință', 'ședințe', '2 ședințe'],
    [25, 'ședință', 'ședințe', '25 de ședințe'],
  ])('fmtCount(%i, %s, %s) === %s', (n, singular, plural, expected) => {
    expect(fmtCount(n, singular, plural)).toBe(expected);
  });
});

describe('Stage 2 navigation & focusMode', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('NAV_ITEMS contains exact [astazi, calendar, biblioteca, rapoarte, setari] in order with zero cedilla characters', () => {
    expect(NAV_ITEMS.map((item) => item.id)).toEqual([
      'astazi',
      'calendar',
      'biblioteca',
      'rapoarte',
      'setari',
    ]);
    expect(NAV_ITEMS[0]).toMatchObject({ id: 'astazi', to: '/astazi', icon: 'today' });
    expect(NAV_ITEMS[2]).toMatchObject({ id: 'biblioteca', to: '/biblioteca', icon: 'library' });
    expect(NAV_ITEMS[1]).toMatchObject({ id: 'calendar', to: '/calendar', icon: 'calendar' });
    expect(NAV_ITEMS[3]).toMatchObject({ id: 'rapoarte', to: '/rapoarte', icon: 'barChart' });
    expect(NAV_ITEMS[4]).toMatchObject({ id: 'setari', to: '/setari', icon: 'settings' });

    const cedillaRe = /[\u015f\u0163\u015e\u0162]/;
    for (const item of NAV_ITEMS) {
      expect(item.label).not.toMatch(cedillaRe);
    }
  });

  it('renders all Stage 4 SVG icons with 24x24 viewBox, aria-hidden and zero inline styles', () => {
    const stage4Icons: readonly IconName[] = [
      'barChart',
      'activity',
      'paperclip',
      'upload',
      'bookmark',
      'wifi',
      'image',
      'flag',
    ];
    const { container } = render(
      <div>
        {stage4Icons.map((name) => (
          <Icon key={name} name={name} />
        ))}
      </div>,
    );
    const svgs = container.querySelectorAll('svg');
    expect(svgs).toHaveLength(stage4Icons.length);
    for (const svg of svgs) {
      expect(svg).toHaveAttribute('viewBox', '0 0 24 24');
      expect(svg).toHaveAttribute('aria-hidden', 'true');
      expect(svg).toHaveClass('dc-icon');
    }
    expect(container.querySelector('[style]')).toBeNull();
  });

  it('exposes Stage 4 Romanian copy without cedilla diacritics', () => {
    const cedillaRe = /[\u015f\u0163\u015e\u0162]/;
    expect(t.nav.rapoarte).toBe('Rapoarte');
    expect(t.dossier.tabs.scales).toBe('Scale & Evoluție');
    expect(t.dossier.tabs.documents).toBe('Documente');
    expect(t.command.actions.reports).toBe('Rapoarte');
    expect(t.dossier.deleteWarningAll('#001 · AM', 2, 1)).toMatch(/scale|evaluări/i);
    expect(t.dossier.deleteWarningAll('#001 · AM', 2, 1)).toMatch(/document/i);
    expect(t.scales.severity.minimal).toBe('Minimă');
    expect(t.scales.severity.mild).toBe('Ușoară');
    expect(t.scales.severity.moderate).toBe('Moderată');
    expect(t.scales.severity.moderately_severe).toBe('Moderat-severă');
    expect(t.scales.severity.severe).toBe('Severă');
    expect(t.reports.tabs.dashboard).toBe('Activitate');
    expect(t.reports.tabs.financial).toBe('Încasări');
    expect(t.supervision.pdfTitle).toBeTruthy();
    expect(t.documents.quotaTitle).toBeTruthy();
    expect(t.profile.logoTitle).toBeTruthy();

    const strings: string[] = [];
    const walk = (value: unknown) => {
      if (typeof value === 'string') strings.push(value);
      else if (value && typeof value === 'object') {
        for (const v of Object.values(value)) walk(v);
      }
    };
    walk(t.scales);
    walk(t.supervision);
    walk(t.documents);
    walk(t.reports);
    walk(t.profile);
    expect(strings.length).toBeGreaterThan(20);
    for (const s of strings) {
      expect(s).not.toMatch(cedillaRe);
    }
  });

  it('AppShell focusMode hides rail, mobile header and bottom nav while keeping main content', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/protocoale/test']}>
        <AppShell focusMode>
          <div>Protocol activ</div>
        </AppShell>
      </MemoryRouter>,
    );

    expect(container.querySelector('.dc-shell-focus')).not.toBeNull();
    expect(screen.queryByTestId('desktop-sidebar')).toBeNull();
    expect(screen.queryByTestId('mobile-bottom-nav')).toBeNull();
    expect(container.querySelector('.dc-mobile-header')).toBeNull();
    expect(screen.getByRole('main')).toHaveTextContent('Protocol activ');
  });

  it('AppShell focusMode hides desktop sidebar rail and desktop topbar at >=1024px', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query.includes('1024'),
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );

    const { container } = render(
      <MemoryRouter initialEntries={['/protocoale/test']}>
        <AppShell focusMode headerExtra={<div>Desktop topbar extra</div>}>
          <div>Protocol desktop</div>
        </AppShell>
      </MemoryRouter>,
    );

    expect(container.querySelector('.dc-shell-focus')).not.toBeNull();
    expect(screen.queryByTestId('desktop-sidebar')).toBeNull();
    expect(container.querySelector('.dc-desktop-topbar')).toBeNull();
    expect(screen.queryByText('Desktop topbar extra')).toBeNull();
    expect(screen.queryByTestId('mobile-bottom-nav')).toBeNull();
    expect(screen.getByRole('main')).toHaveTextContent('Protocol desktop');
  });
});
