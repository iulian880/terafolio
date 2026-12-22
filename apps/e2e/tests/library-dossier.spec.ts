import { test, expect } from '../fixtures/csp';
import {
  button,
  createClient,
  field,
  onboard,
  still,
  submit,
  synced,
  more,
} from '../fixtures/flow';

test('library views, status and pin, persisted dossier and confirmed deletion', async ({
  page,
}) => {
  await onboard(page);
  const back = page.getByRole('link', { name: 'Bibliotecă', exact: true });
  await createClient(page, 'MN21');
  await back.click();
  await createClient(page, 'XZ63');
  await more(page, 'Date generale');
  await field(page, 'Nume pacient').fill('Ștefania Pop');
  await field(page, 'Status').selectOption('pauza');
  await field(page, 'Observații generale').fill('Reper clinic individual');
  const plan = page.getByRole('tab', { name: 'Plan terapeutic' });
  await plan.click();
  await field(page, 'Obiective').fill('Exercițiu de respirație');
  await synced(page);
  await back.click();
  await button(page, 'Raft').click();
  await expect(page.getByTestId('binder-shelf').getByRole('link')).toHaveCount(2);
  await field(page, 'Caută dosare').fill('stefania');
  const shelf = page.getByTestId('binder-shelf');
  await expect(shelf.getByRole('link')).toHaveCount(1);
  await expect(shelf).toContainText('Ștefania Pop');
  await expect(shelf).not.toContainText('Dosar #');
  await button(page, 'Șterge căutarea').click();
  await button(page, 'Listă').click();
  const codes = page.getByRole('table').locator('.dc-table-code');
  await expect(codes).toHaveText(['MN21', 'XZ63']);
  await field(page, 'Caută dosare').fill('mn2');
  await expect(codes).toHaveText(['MN21']);
  await button(page, 'Șterge căutarea').click();
  await button(page, 'În pauză').click();
  await expect(codes).toHaveText(['XZ63']);
  await button(page, 'Toate').click();
  await button(page, 'Marchează dosarul XZ63').click();
  await expect(codes).toHaveText(['XZ63', 'MN21']);
  await synced(page);
  await page.reload();
  await field(page, 'PIN de deblocare').fill('124678');
  await submit(page);
  await back.click();
  await expect(button(page, 'Scoate marcajul XZ63')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('table').getByRole('link').first().click();
  await more(page, 'Date generale');
  await expect(field(page, 'Nume pacient')).toHaveValue('Ștefania Pop');
  await expect(field(page, 'Observații generale')).toHaveValue('Reper clinic individual');
  await plan.click();
  await expect(field(page, 'Obiective')).toHaveValue('Exercițiu de respirație');
  await more(page, 'Șterge dosarul');
  const confirm = button(page, 'Șterge definitiv');
  await expect(confirm).toBeDisabled();
  const code = field(page, 'Tastează codul XZ63 pentru a confirma');
  await code.fill('MN21');
  await expect(confirm).toBeDisabled();
  await code.fill('XZ63');
  await confirm.click();
  await expect(page).toHaveURL(/biblioteca$/);
  await expect(codes).toHaveText(['MN21']);
});

test('hold to move a folder, persist the order, then combine sorting and filters', async ({
  page,
}, info) => {
  await onboard(page);
  const back = page.getByRole('link', { name: 'Bibliotecă', exact: true });
  for (const code of ['ZO', 'AA', 'ML']) {
    await createClient(page, code);
    await back.click();
  }
  const codes = page.locator('.dc-binder-code');
  await expect(codes).toHaveText(['ZO', 'AA', 'ML']);
  // Raw touches reach a folder only after the screen has settled.
  await still(page);
  const point = (i: number) =>
    codes.nth(i).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
  const start = await point(0),
    target = await point(2);
  if (info.project.use.hasTouch) {
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    await expect(page.locator('[data-held=true]')).toHaveCount(1);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [target] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
  } else {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await expect(page.locator('[data-held=true]')).toHaveCount(1);
    await page.mouse.move(target.x, target.y);
    await page.mouse.up();
  }
  await expect(codes).toHaveText(['AA', 'ML', 'ZO']);
  await expect(page).toHaveURL(/biblioteca$/);
  await synced(page);
  await page.reload();
  await field(page, 'PIN de deblocare').fill('124678');
  await submit(page);
  await back.click();
  await expect(codes).toHaveText(['AA', 'ML', 'ZO']);
  await page.locator('.dc-binder').nth(1).press('Alt+ArrowLeft');
  await expect(codes).toHaveText(['ML', 'AA', 'ZO']);
  const sort = button(page, 'Sortare și filtre');
  await sort.click();
  await page.getByRole('combobox', { name: 'Ordonează după' }).selectOption('code');
  await page.getByRole('combobox', { name: 'Programări' }).selectOption('none');
  await button(page, 'Aplică').click();
  await expect(codes).toHaveText(['AA', 'ML', 'ZO']);
  await sort.click();
  await field(page, 'Doar dosare marcate').check();
  await button(page, 'Aplică').click();
  await expect(codes).toHaveCount(0);
  await sort.click();
  await button(page, 'Resetează').click();
  await page.getByRole('combobox', { name: 'Ordonează după' }).selectOption('manual');
  await button(page, 'Aplică').click();
  await expect(codes).toHaveText(['ML', 'AA', 'ZO']);
  const folders = page.locator('.dc-binder');
  await folders.first().press('Space');
  await expect(page.getByText('Alege noua poziție')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Alege noua poziție')).toHaveCount(0);
  await folders.first().press('Space');
  await folders.last().click();
  await expect(codes).toHaveText(['AA', 'ZO', 'ML']);
});
