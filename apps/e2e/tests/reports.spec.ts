import { test, expect } from '../fixtures/csp';
import { button, field, onboard, protocolNumber, q1, synced } from '../fixtures/flow';

const MONTHS = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'nov', 'dec'];

test('reports dashboard shows real KPIs, keyboard-explorable SVG charts and switches to Financiar', async ({
  page,
}) => {
  await onboard(page);
  await button(page, '+ Client nou').click();
  await field(page, 'Cod client').fill('RP');
  await field(page, 'Tarif / ședință (RON)').fill('300');
  await button(page, 'Creează dosarul').click();
  await expect(page.getByRole('heading', { name: /Dosar .*RP/ })).toBeVisible();

  await page.getByRole('tab', { name: /Programări/ }).click();
  await button(page, '+ Programare').click();
  await button(page, 'Salvează').click();
  await expect(page.locator('.dc-dossier-appt-card')).toHaveCount(1);

  await button(page, '+ Ședință nouă').click();
  await expect(protocolNumber(page)).toHaveValue('0001');
  await q1(page).fill('Ședință raport');
  await button(page, 'Plătită').click();
  await field(page, 'Metodă plată').selectOption('card');
  await synced(page);

  await page.getByRole('link', { name: 'Rapoarte', exact: true }).first().click();
  await expect(page).toHaveURL(/rapoarte$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Rapoarte' })).toBeVisible();
  const kpi = (label: string) =>
    page.locator('.dc-kpi', { hasText: label }).locator('.dc-kpi-value');
  await expect(kpi('Ședințe luna curentă')).toHaveText('1');
  await expect(kpi('Programări următoarele 7 zile')).toHaveText('1');
  await expect(kpi('Dosare pe status')).toContainText('1');

  const now = new Date();
  const label = `${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
  const sessions = page.getByRole('region', { name: 'Ședințe în ultimele 12 luni' });
  const bar = sessions.getByRole('button', { name: `${label}: 1 ședință` });
  await bar.focus();
  await expect(bar).toHaveAttribute('aria-pressed', 'true');
  await expect(sessions.locator('.dc-chart-tooltip')).toContainText(label);

  // Axis text is measured on screen: a scaled-down SVG must not shrink it below 12 px.
  const axis = await page
    .locator('.dc-chart-axis-label')
    .evaluateAll((labels) =>
      labels.map(
        (label) =>
          parseFloat(getComputedStyle(label).fontSize) *
          ((label as SVGTextElement).getScreenCTM()?.a ?? 0),
      ),
    );
  expect(axis.length).toBeGreaterThan(0);
  expect(Math.min(...axis)).toBeGreaterThanOrEqual(11.9);

  // The current month is the one people look for: it must be inside the frame without scrolling.
  const cut = await sessions.locator('.dc-chart-svg-wrap').evaluate((frame) => {
    const month = [...frame.querySelectorAll('.dc-bar')].at(-1);
    if (!month) throw Error('No months');
    return month.getBoundingClientRect().right - frame.getBoundingClientRect().right;
  });
  expect(cut).toBeLessThanOrEqual(1);

  const revenue = page.getByRole('region', { name: 'Venituri încasate în ultimele 12 luni' });
  await expect(revenue).toContainText('Total 12 luni: 300 RON');
  await page.keyboard.press('Tab');
  await revenue.getByRole('button', { name: new RegExp(`^${label}: 300 RON`) }).click();
  await expect(revenue.locator('.dc-chart-tooltip')).toContainText('Card');

  await page.getByRole('link', { name: 'Financiar', exact: true }).click();
  await expect(page).toHaveURL(/rapoarte\/financiar$/);
  await expect(page.locator('[data-kpi="paid"]')).toContainText('300 RON');
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await expect(page).toHaveURL(/rapoarte$/);
  await expect(page.locator('svg.dc-chart-svg')).toHaveCount(2);
});
