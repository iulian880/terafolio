import { test, expect } from '../fixtures/csp';
import {
  field,
  button,
  onboard,
  createClient,
  profile,
  q1,
  synced,
  more,
  leaveSession,
  resize,
} from '../fixtures/flow';
import { measureFields } from '../capture/field-layout';

test('daily overview, discreet display, notes and non-destructive protocol template', async ({
  page,
}) => {
  await onboard(page);
  const library = page.getByRole('link', { name: 'Bibliotecă', exact: true });
  await profile(page);
  await page.getByText('Șablon pentru protocoale', { exact: true }).click();
  await q1(page).fill('Reper de început');
  await page.locator('.protocol-template textarea').nth(1).fill('Tema ședinței');
  await library.click();
  await createClient(page, 'Z84');
  const name = 'Exemplu Ștefania';
  await field(page, 'Observații din dosar').fill('Reper sintetic');
  await more(page, 'Date generale');
  await field(page, 'Nume pacient').fill(name);
  await expect(field(page, 'Observații generale')).toHaveValue('Reper sintetic');
  await button(page, 'Ascunde numele pacienților').click();
  await expect(field(page, 'Nume pacient')).toHaveCount(0);
  await expect(page.locator('.tf-dossier-header')).not.toContainText(name);
  await library.click();
  await button(page, 'Raft').click();
  const binder = page.getByTestId('binder-shelf').getByRole('link').first();
  await expect(binder).not.toContainText(name);
  await expect(binder).not.toHaveAttribute('title', /Ștefania/);
  await button(page, 'Arată numele pacienților').click();
  await expect(binder).toContainText(name);
  await binder.click();
  await button(page, '+ Ședință nouă').click();
  await q1(page).fill('De păstrat');
  await button(page, 'Aplică șablonul').click();
  await expect(q1(page)).toHaveValue('De păstrat');
  await expect(page.getByRole('article').locator('textarea').nth(1)).toHaveValue('Tema ședinței');
  await leaveSession(page);
  await library.click();
  await synced(page);
  for (const [screen, width] of ['Astăzi', 'Bibliotecă'].flatMap((name) =>
    [320, 375, 430, 768, 1024, 1440].map((size) => [name, size] as const),
  )) {
    const link = page.getByRole('link', { name: screen, exact: true });
    await link.click();
    await expect(link).toHaveAttribute('aria-current', 'page');
    await resize(page, width);
    await page.evaluate(() => document.fonts.ready);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
      .toBeLessThanOrEqual(1);
    expect((await page.evaluate(measureFields)).fieldIssues).toEqual([]);
  }
});
