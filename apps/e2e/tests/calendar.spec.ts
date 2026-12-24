import { readFile } from 'node:fs/promises';
import { test, expect } from '../fixtures/csp';
import {
  button,
  field,
  onboard,
  protocolNumber,
  still,
  submit,
  synced,
  calendarTool,
} from '../fixtures/flow';

function bucharestTodayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Bucharest',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

test('recurring calendar, library today counter, view persistence, single override, protocol link and anonymized .ics', async ({
  page,
}) => {
  await onboard(page);

  // 1. Create dossier #001 · CL31 with fee 250 RON
  await button(page, '+ Client nou').click();
  await field(page, 'Cod client').fill('CL31');
  await field(page, 'Tarif / ședință (RON)').fill('250');
  await button(page, 'Creează dosarul').click();
  await expect(page.getByRole('heading', { name: /Dosar .*#001 · CL31/ })).toBeVisible();

  // 2. Navigate to Calendar and create a weekly recurring appointment today at 10:00
  await page.getByRole('link', { name: 'Calendar', exact: true }).click();
  await expect(page).toHaveURL(/calendar$/);

  await button(page, '+ Programare').first().click();
  await field(page, 'Client').selectOption({ label: '#001 · CL31' });
  await field(page, 'Ora de început').fill('10:00');
  await field(page, 'Recurență').selectOption('weekly');
  await field(page, 'Notițe programare').fill('Notă confidențială programare');
  await button(page, 'Salvează').click();

  // 3a. Agenda shows the Azi marker and #001 · CL31
  const todaySection = page.locator('.tf-agenda-day[data-today="true"]');
  await expect(todaySection).toContainText('Azi');
  await expect(todaySection).toContainText('#001 · CL31');
  await expect(todaySection).toContainText('10:00');
  await expect(page.locator('.tf-agenda-day')).toHaveCount(5);

  // 3b. Library header shows "1 dosar • 1 cu programare azi"
  await page.getByRole('link', { name: 'Bibliotecă', exact: true }).click();
  await expect(page).toHaveURL(/biblioteca$/);
  await expect(page.locator('.tf-library-stats')).toHaveText('1 dosar • 1 cu programare azi');

  // 3c. Calendar view switching Agendă ↔ Săptămână ↔ Lună persists across reload
  await page.getByRole('link', { name: 'Calendar', exact: true }).click();
  await expect(page).toHaveURL(/calendar$/);

  await button(page, 'Săptămână').click();
  await expect(button(page, 'Săptămână')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => localStorage.getItem('terafolio.calendar.view'))).toBe(
    'saptamana',
  );

  await button(page, 'Lună').click();
  await expect(button(page, 'Lună')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => localStorage.getItem('terafolio.calendar.view'))).toBe('luna');

  await synced(page);
  await page.reload();
  await field(page, 'PIN de deblocare').fill('124678');
  await submit(page);
  await page.getByRole('link', { name: 'Calendar', exact: true }).click();
  await expect(button(page, 'Lună')).toHaveAttribute('aria-pressed', 'true');

  await button(page, 'Agendă').click();
  await expect(button(page, 'Agendă')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => localStorage.getItem('terafolio.calendar.view'))).toBe('agenda');

  // 3d. Edit ONLY the current occurrence to 11:30 — next week remains 10:00
  await todaySection.locator('.tf-appt-card').first().click();
  await expect(page.getByRole('radio', { name: 'Doar această ocurență' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await field(page, 'Ora de început').fill('11:30');
  await button(page, 'Salvează').click();

  await expect(todaySection.locator('.tf-appt-card')).toContainText('11:30');
  const nextWeekSection = page.locator('.tf-agenda-day').nth(1);
  await expect(nextWeekSection.locator('.tf-appt-card')).toContainText('10:00');
  await expect(nextWeekSection.locator('.tf-appt-card')).not.toContainText('11:30');

  // 3e. Mark completed & open protocol -> creates 0001 with appointment date, reopening does not create 0002
  await todaySection.locator('.tf-appt-card').first().click();
  await button(page, 'Marchează efectuată și deschide protocolul').click();
  await expect(protocolNumber(page)).toHaveValue('0001');
  const firstProtocolUrl = page.url();
  await expect(page.locator('.tf-accpi-meta input[type="date"]')).toHaveValue(bucharestTodayIso());

  await page.getByRole('link', { name: 'Calendar', exact: true }).click();
  await expect(todaySection).toContainText('Efectuată');
  // A locator that retries during the transition scrolls the row sideways, like a swipe.
  await still(page);
  await todaySection.getByRole('button', { name: 'Deschide protocolul' }).click();
  await expect(protocolNumber(page)).toHaveValue('0001');
  expect(page.url()).toBe(firstProtocolUrl);

  // 3f. Export .ics: privacy warning banner + real downloaded .ics content check
  await page.getByRole('link', { name: 'Calendar', exact: true }).click();
  await calendarTool(page, 'Exportă .ics');
  const icsDialog = page.getByRole('dialog');
  await expect(icsDialog).toBeVisible();
  await expect(icsDialog).toContainText('Fișierul .ics nu este criptat');

  const download = page.waitForEvent('download');
  await button(page, 'Descarcă .ics').click();
  const icsText = await readFile(await (await download).path(), 'utf8');
  expect(icsText).toContain('BEGIN:VCALENDAR');
  expect(icsText).toContain('VTIMEZONE');
  expect(icsText).toContain('TZID=Europe/Bucharest');
  expect(icsText).toContain('SUMMARY:Ședință #001');
  expect(icsText).not.toContain('CL31');
  expect(icsText).not.toContain('Notă confidențială programare');
});
