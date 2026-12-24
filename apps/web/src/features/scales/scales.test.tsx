import 'fake-indexeddb/auto';
import {
  CLIENT_DEFAULTS,
  GAD7_ITEMS,
  PFIZER_SCALE_LICENSE,
  PHQ9_ITEMS,
  SCALE_FORMS,
  STRES10_QUESTION,
  uuid7,
} from '@terafolio/shared';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import { wipeLocal } from '../../local/db';
import { selectScalesForClient, useEntities } from '../../local/entities';
import { createSessionRecord } from '../../local/numbering';
import { createScaleResult } from '../../local/scales';
import { openMore } from '../../test-dossier';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { clearToasts, ToastRegion } from '../../ui';
import { DossierScreen } from '../dossier/DossierScreen';
import { ScaleTrendChart } from './ScaleTrendChart';

const clientId = uuid7();
const clientData = {
  ...CLIENT_DEFAULTS,
  number: 1,
  numberProvisional: false,
  code: 'SC',
  startDate: '2026-03-01',
  fee: 200,
};

function renderDossier() {
  render(
    <MemoryRouter initialEntries={['/biblioteca/' + clientId]}>
      <ToastRegion />
      <Routes>
        <Route path="/biblioteca/:clientId" element={<DossierScreen />} />
        <Route path="/biblioteca" element={<h1>Bibliotecă</h1>} />
      </Routes>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

beforeEach(async () => {
  await vault.unlock({
    userId: 'scales-test',
    dekRaw: crypto.getRandomValues(new Uint8Array(32)),
  });
  useEntities.getState().create('client', clientId, clientData);
  vi.spyOn(api, 'post').mockResolvedValue({ value: 1 });
});

afterEach(async () => {
  vi.restoreAllMocks();
  clearToasts();
  await vault.lock();
  await wipeLocal();
});

describe('Scale clinice (PHQ-9, GAD-7, Stres 1–10) & Evoluție', () => {
  it('completes PHQ-9 with item 9 > 0, shows Pfizer license, alerts in form, card and dossier header, with zero inline styles', async () => {
    const sessionId = await createSessionRecord(clientId, { date: '2026-04-10' });
    const user = renderDossier();

    // Initially no PHQ-9 risk banner in dossier header
    expect(screen.queryByText(t.scales.riskAlertTitle('PHQ-9', 9))).toBeNull();

    // Open "Scale & Evoluție" tab

    openMore('Scale & Evoluție (0)');

    const panel = screen.getByRole('tabpanel');
    await user.click(within(panel).getByRole('button', { name: /\+ Aplică scală/i }));

    const dialogEl = screen.getByRole('dialog');
    const dialog = within(dialogEl);

    // License notice from @terafolio/shared is visible
    expect(dialog.getByText(PFIZER_SCALE_LICENSE)).toBeVisible();

    // Associate with session
    fireEvent.change(dialog.getByLabelText(/Ședință asociată/i), {
      target: { value: sessionId },
    });

    // Answer all 9 PHQ-9 items: items 1..8 = 1 (Câteva zile), item 9 = 2 (Peste jumătate din zile) => score 10 (Moderată)
    for (let i = 0; i < PHQ9_ITEMS.length; i++) {
      const itemText = PHQ9_ITEMS[i];
      if (!itemText) throw new Error('Missing PHQ9 item');
      const group = dialog.getByRole('group', { name: new RegExp(itemText.slice(0, 28), 'i') });
      const optionLabel = i === 8 ? /2.*Peste jumătate din zile/i : /1.*Câteva zile/i;
      await user.click(within(group).getByRole('button', { name: optionLabel }));
    }

    // Immediate clinical danger alert appears inside ScaleFormSheet when item 9 > 0
    expect(dialog.getByRole('alert')).toHaveTextContent(t.scales.riskAlertTitle('PHQ-9', 9));

    // Optional difficulty question
    const diffGroup = dialog.getByRole('group', { name: /cât de mult v-au îngreunat/i });
    await user.click(within(diffGroup).getByRole('button', { name: /Foarte mult/i }));

    // Zero inline style attributes while form is open
    expect(document.querySelector('[style]')).toBeNull();

    // Submit form
    await user.click(dialog.getByRole('button', { name: /Salvează evaluarea/i }));

    // Persisted in store with score 10 and difficulty 2
    const saved = selectScalesForClient(useEntities.getState(), clientId);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.data).toMatchObject({
      scale: 'phq9',
      score: 10,
      difficulty: 2,
      sessionId,
      answers: [1, 1, 1, 1, 1, 1, 1, 1, 2],
    });

    // Dossier header now displays prominent PHQ-9 item 9 risk banner
    openMore();
    expect(screen.getByRole('button', { name: 'Scale & Evoluție (1)' })).toBeVisible();
    openMore('Scale & Evoluție (1)');
    const headerAlerts = screen.getAllByRole('alert');
    expect(
      headerAlerts.some((el) => el.textContent?.includes(t.scales.riskAlertTitle('PHQ-9', 9))),
    ).toBe(true);

    // Result card shows score, severity Moderată, associated session, and item 9 signal
    const updatedPanel = screen.getByRole('tabpanel');
    expect(updatedPanel.textContent).toContain('10 / 27');
    expect(updatedPanel.textContent).toContain('Moderată');
    expect(updatedPanel.textContent).toContain('Ședința 1');
    expect(updatedPanel.textContent).toMatch(/Item 9 pozitiv/i);

    expect(document.querySelector('[style]')).toBeNull();
  });

  it('completează CORE-10 cu punctele tipărite și arată cum se citește scorul', async () => {
    const user = renderDossier();
    openMore(/^Scale & Evoluție/);
    await user.click(screen.getByRole('button', { name: '+ Aplică scală' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'CORE-10' }));
    for (const item of SCALE_FORMS.core10.items) {
      const group = dialog.getByRole('group', { name: (name) => name.includes(item) });
      await user.click(within(group).getByRole('button', { name: /deloc/ }));
    }
    expect(dialog.getByText('8 / 40')).toBeVisible();
    expect(dialog.queryByRole('alert')).toBeNull();
    const risk = dialog.getByRole('group', { name: /capăt zilelor/ });
    await user.click(within(risk).getByRole('button', { name: /rar/ }));
    expect(dialog.getByRole('alert')).toHaveTextContent(t.scales.riskAlertTitle('CORE-10', 6));
    await user.click(dialog.getByRole('button', { name: /Salvează evaluarea/i }));
    expect(selectScalesForClient(useEntities.getState(), clientId)[0]?.data).toMatchObject({
      scale: 'core10',
      score: 9,
      answers: [0, 4, 4, 0, 0, 1, 0, 0, 0, 0],
    });
    expect(screen.getByText(t.scales.reading.core10)).toBeVisible();
    expect(screen.getAllByText(/Item 6 pozitiv \(1\/4\)/)).not.toHaveLength(0);
  });

  it('arată în dosar ce evaluări au fost completate de pacient în portal', async () => {
    const result = {
      clientId,
      sessionId: null,
      scale: 'gad7' as const,
      answers: [1, 1, 1, 1, 1, 1, 1],
      score: 7,
      difficulty: null,
    };
    const { create } = useEntities.getState();
    create('scale', uuid7(), { ...result, date: '2026-04-10', source: 'portal' });
    create('scale', uuid7(), { ...result, date: '2026-04-03' });
    renderDossier();
    openMore('Scale & Evoluție (2)');
    const rows = screen.getAllByRole('listitem').filter((row) => /GAD-7/.test(row.textContent));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('10.04.2026');
    expect(rows[0]).toHaveTextContent('Completat în portal');
    expect(rows[1]).not.toHaveTextContent('Completat în portal');
  });

  it('says next to the score that it is not a diagnosis', async () => {
    const user = renderDossier();
    openMore('Scale & Evoluție (0)');
    await user.click(
      within(screen.getByRole('tabpanel')).getByRole('button', { name: /\+ Aplică scală/i }),
    );
    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: /^GAD-7$/i }));
    expect(dialog.getByText(t.scales.form.notDiagnosis)).toBeVisible();
  });

  it('completes GAD-7 with official corrected item 5 text and Pfizer license', async () => {
    const user = renderDossier();
    openMore('Scale & Evoluție (0)');
    await user.click(
      within(screen.getByRole('tabpanel')).getByRole('button', { name: /\+ Aplică scală/i }),
    );

    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: /^GAD-7$/i }));

    // Official corrected item 5 text & Pfizer license
    expect(dialog.getByText(/v-a fost dificil să stați liniștit/i)).toBeVisible();
    expect(dialog.getByText(PFIZER_SCALE_LICENSE)).toBeVisible();

    // Answer all 7 GAD-7 items with value 2 => score 14 (Moderată)
    for (const itemText of GAD7_ITEMS) {
      const group = dialog.getByRole('group', { name: new RegExp(itemText.slice(0, 24), 'i') });
      await user.click(within(group).getByRole('button', { name: /2.*Peste jumătate din zile/i }));
    }

    await user.click(dialog.getByRole('button', { name: /Salvează evaluarea/i }));

    const saved = selectScalesForClient(useEntities.getState(), clientId);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.data).toMatchObject({
      scale: 'gad7',
      score: 14,
      difficulty: null,
    });

    const panel = screen.getByRole('tabpanel');
    expect(panel.textContent).toContain('14 / 21');
    expect(panel.textContent).toContain('Moderată');
    expect(document.querySelector('[style]')).toBeNull();
  });

  it('completes Stres 1–10 without any severity bands', async () => {
    const user = renderDossier();
    openMore('Scale & Evoluție (0)');
    await user.click(
      within(screen.getByRole('tabpanel')).getByRole('button', { name: /\+ Aplică scală/i }),
    );

    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: /^Stres 1–10$/i }));

    expect(dialog.getByText(STRES10_QUESTION)).toBeVisible();
    expect(dialog.queryByText(PFIZER_SCALE_LICENSE)).toBeNull();

    await user.click(dialog.getByRole('button', { name: /^7$/ }));
    await user.click(dialog.getByRole('button', { name: /Salvează evaluarea/i }));

    const saved = selectScalesForClient(useEntities.getState(), clientId);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.data).toMatchObject({
      scale: 'stres10',
      score: 7,
      answers: [7],
      difficulty: null,
    });

    const panel = screen.getByRole('tabpanel');
    expect(panel.textContent).toContain('7 / 10');
    // No severity labels rendered for Stres 1–10
    expect(panel.textContent).not.toContain('Minimă');
    expect(panel.textContent).not.toContain('Ușoară');
    expect(panel.textContent).not.toContain('Moderată');
    expect(panel.textContent).not.toContain('Severă');
    expect(document.querySelector('[style]')).toBeNull();
  });

  it('renders pure SVG ScaleTrendChart sorted chronologically with keyboard-focusable points, risk highlight, and accessible tooltip', async () => {
    createScaleResult({
      clientId,
      scale: 'phq9',
      answers: [1, 1, 1, 1, 0, 0, 0, 0, 0], // score 4 (Minimă)
      date: '2026-03-10',
    });
    createScaleResult({
      clientId,
      scale: 'phq9',
      answers: [2, 2, 2, 2, 2, 1, 1, 1, 2], // score 15 (Moderat-severă, item 9 = 2)
      date: '2026-04-05',
    });

    const results = selectScalesForClient(useEntities.getState(), clientId);
    const { container } = render(<ScaleTrendChart scale="phq9" results={results} />);

    // Pure SVG with path and 2 focusable circle points
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('viewBox')).toBeTruthy();
    expect(container.querySelector('path.tf-chart-line')).not.toBeNull();

    const [firstPoint, secondPoint] = screen.getAllByRole('button');
    if (!firstPoint || !secondPoint) throw new Error('Expected 2 chart points');
    // Chronological order: March 10 first, April 5 second
    expect(firstPoint.getAttribute('aria-label')).toContain('10.03.2026');
    expect(secondPoint.getAttribute('aria-label')).toContain('05.04.2026');
    expect(secondPoint.querySelector('.tf-chart-point-risk')).not.toBeNull();

    // Focus/click first point updates aria-live tooltip
    fireEvent.focus(firstPoint);
    const tooltip = container.querySelector('[aria-live="polite"]');
    expect(tooltip?.textContent).toContain('10.03.2026');
    expect(tooltip?.textContent).toContain('4 / 27');
    expect(tooltip?.textContent).toContain('Minimă');

    // Click second point shows risk signal in tooltip
    fireEvent.click(secondPoint);
    expect(tooltip?.textContent).toContain('05.04.2026');
    expect(tooltip?.textContent).toContain('15 / 27');
    expect(tooltip?.textContent).toContain('Moderat-severă');
    expect(tooltip?.textContent).toMatch(/Item 9 pozitiv/i);

    // Zero inline style attributes anywhere
    expect(container.querySelector('[style]')).toBeNull();
  });

  it('deletes a scale result via custom dialog without window.confirm and clears dossier risk banner', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    createScaleResult({
      clientId,
      scale: 'phq9',
      answers: [1, 1, 1, 0, 0, 0, 0, 0, 1], // score 4, item 9 = 1 => risk banner active
      date: '2026-04-12',
    });

    const user = renderDossier();
    expect(screen.getByText(t.scales.riskAlertTitle('PHQ-9', 9))).toBeVisible();

    openMore('Scale & Evoluție (1)');
    const panel = screen.getByRole('tabpanel');

    await user.click(within(panel).getByRole('button', { name: /Șterge evaluarea/i }));

    // Custom dialog opens; window.confirm is NEVER called
    expect(confirmSpy).not.toHaveBeenCalled();
    const confirmDialog = within(screen.getByRole('dialog'));
    expect(confirmDialog.getByRole('heading', { name: t.scales.deleteConfirmTitle })).toBeVisible();

    await user.click(confirmDialog.getByRole('button', { name: t.common.delete }));

    expect(selectScalesForClient(useEntities.getState(), clientId)).toHaveLength(0);
    expect(screen.queryByText(t.scales.riskAlertTitle('PHQ-9', 9))).toBeNull();
    expect(document.querySelector('[style]')).toBeNull();
  });
});
