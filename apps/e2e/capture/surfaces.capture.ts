import { writeFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import { test, expect } from '../fixtures/csp';
import {
  acceptLegal,
  button,
  createClient,
  onboard,
  profile,
  q1,
  synced,
  openProtocol,
  digits,
  emailAddress,
  field,
  kit,
  login,
  logout,
  pin,
  submit,
  signInOnNewDevice,
  more,
  calendarTool,
} from '../fixtures/flow';
import { codeFrom, readMail, recoveryCodeFrom } from '../fixtures/mail';
import { totpFresh } from '../fixtures/totp';
import { measureFields } from './field-layout';

function reviewer(page: Page, info: TestInfo, phase = '') {
  const dir = '../web/.impeccable/review/' + phase + info.project.name + '/';
  let n = 0;
  const audit: Record<string, unknown>[] = [];
  // DC_AUDIT=1: WCAG 2.2 AA (axe) and touch-target sizes at every captured state.
  const check = async (name: string, p: Page) => {
    if (!process.env.DC_AUDIT) return;
    const axe = await new AxeBuilder({ page: p })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const targets = await p.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>(
          'button, a[href], input, textarea, select, [role="option"], [role="button"], label:has(input)',
        ),
      ]
        // A native radio/checkbox wrapped in a <label> is hit through the label, which is measured itself.
        .filter((el) => el.offsetParent !== null && !el.closest('.sr-only'))
        .filter((el) => !(el.tagName === 'INPUT' && el.closest('label')))
        .map((el) => {
          const r = el.getBoundingClientRect();
          return {
            // Dense SVG chart marks are held to WCAG 2.2 AA 2.5.8 (24 px), everything else to 44 px.
            min: el.closest('svg') ? 24 : 44,
            tag: el.tagName.toLowerCase(),
            text: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40),
            w: Math.round(r.width),
            h: Math.round(r.height),
          };
        })
        .filter((t) => t.w > 0 && (t.w < t.min || t.h < t.min)),
    );
    const overflow = await p.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    audit.push({
      state: name,
      ...(await p.evaluate(measureFields)),
      overflow,
      violations: axe.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes
          .slice(0, 4)
          .map((x) => x.target.join(' ') + ' :: ' + (x.failureSummary ?? '').slice(0, 160)),
      })),
      smallTargets: targets,
    });
  };
  const shot = async (name: string, p: Page = page) => {
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(250);
    await check(name, p);
    // Grow the viewport to the content so fixed bars sit at the true bottom, not over fields.
    const size = p.viewportSize();
    const height = await p.evaluate(() => document.documentElement.scrollHeight);
    if (!phase && size && height > size.height)
      await p.setViewportSize({ width: size.width, height });
    await p.screenshot({ path: dir + String(++n).padStart(2, '0') + '-' + name + '.png' });
    if (!phase && size && height > size.height) await p.setViewportSize(size);
  };
  const finish = () => {
    if (!process.env.DC_AUDIT) return;
    writeFileSync(
      dir + '../audit-' + phase + info.project.name + '.json',
      JSON.stringify(audit, null, 1),
    );
    for (const state of audit) {
      expect
        .soft(state, String(state.state))
        .toMatchObject({ overflow: false, violations: [], smallTargets: [], fieldIssues: [] });
    }
  };
  return { shot, finish, dir };
}

test('capture populated shelf and verify navigation at narrow widths', async ({ page }, info) => {
  const { shot, dir, finish } = reviewer(page, info, 'shelf-');
  await onboard(page);
  const back = page.getByRole('link', { name: 'Înapoi la bibliotecă' });
  for (const code of 'ABCDEFGHIJKLMNOP') {
    await createClient(page, code);
    const name = [
      'Ana Pop',
      'Mihai Radu',
      'Ștefania Dumitrescu',
      'Maria Stan',
      'Andrei Ionescu',
      'Ioana Mureșan',
      'Daniel Marin',
      'Elena Popa',
      'Vlad Ene',
      'Daria Petrescu',
      'Irina Pavel',
      'Rareș Matei',
      'Paul Luca',
      'Ana-Maria Constantinescu',
      'Alex Nistor',
      '',
    ][code.charCodeAt(0) - 65];
    await more(page, 'Date generale');
    if (name) await field(page, 'Nume pacient').fill(name);
    if (code === 'A') await button(page, 'Amână').click();
    if ('CEHL'.includes(code)) await field(page, 'Status').selectOption('pauza');
    await back.click();
  }
  await button(page, 'Mod Listă').click();
  await button(page, 'Marchează dosarul B').click();
  await synced(page);
  await button(page, 'Mod Raft').click();
  await expect(page.locator('.dc-toast')).toHaveCount(0, { timeout: 10000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  const shelf = page.getByTestId('binder-shelf');
  const folders = shelf.getByRole('link');
  await expect(folders).toHaveCount(16);
  await expect(folders.first()).toHaveAttribute('data-pinned', 'true');
  await shot('library');
  await button(page, 'Sortare și filtre').click();
  await shot('sort');
  await button(page, 'Aplică').click();
  const size = page.viewportSize();
  if (!info.project.use.isMobile && size) {
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: size.width, height });
    await page.screenshot({ path: dir + 'full.png' });
    await page.setViewportSize(size);
  }
  await folders.last().click();
  await expect(back).toBeVisible();
  await expect(page.getByRole('heading', { name: /Rareș Matei #012 · L/ })).toBeFocused();
  if (!info.project.use.isMobile) await expect(folders.last()).toBeInViewport();
  await shot('selected');
  await back.click();
  await expect(folders.last()).toBeFocused();
  await expect(folders.last()).toBeInViewport();
  for (const width of info.project.use.isMobile ? [320, 768] : [1024]) {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot('width-' + width);
    await folders.first().click();
    await shot('selected-' + width);
    await back.click();
  }
  finish();
});

test('capture every Phase 1 surface', async ({ page, context }, info) => {
  const { shot, finish } = reviewer(page, info);
  const email = emailAddress();
  const password = 'parola-de-test-' + Date.now();

  await page.goto('/inregistrare');
  await shot('register');
  await field(page, 'Adresă de email').fill(email);
  await field(page, 'Parolă nouă').fill('scurt');
  await field(page, 'Confirmă parola').fill('altceva');
  await page.keyboard.press('Tab');
  await shot('register-errors');
  await field(page, 'Parolă nouă').fill(password);
  await field(page, 'Confirmă parola').fill(password);
  await acceptLegal(page);
  await submit(page);
  await expect(page).toHaveURL(/verificare$/);
  await shot('verify-email');
  await field(page, 'Activează autentificarea în doi pași').check();
  await digits(page, codeFrom((await readMail('verify', email)).text, 8));
  await submit(page);
  const secret = await page.getByTestId('totp-secret').innerText();
  await expect(page.locator('img.qr')).toBeVisible();
  await shot('setup-2fa');
  await digits(page, await totpFresh(secret));
  await submit(page);
  await expect(page.locator('.codes code')).toHaveCount(10);
  await shot('backup-codes');
  const downloaded = page.waitForEvent('download');
  await button(page, 'Descarcă fișierul TXT').click();
  await downloaded;
  await field(page, 'Le-am salvat').check();
  await submit(page);
  await shot('kit-intro');
  await button(page, 'Generează kitul de recuperare').click();
  await expect(page.locator('code.secret')).toBeVisible();
  await shot('kit-code');
  await kit(page);
  await shot('pin-setup');
  await pin(page);
  await profile(page);
  await field(page, 'Nume psihoterapeut').fill('Ioana Pop');
  await field(page, 'Denumire cabinet').fill('Cabinet Pânza');
  await page.waitForTimeout(1200);
  await shot('profile');
  const duration = field(page, 'Durată (minute)');
  const currentDuration = await duration.inputValue();
  await duration.fill('5');
  await expect(duration).toHaveAttribute('aria-invalid', 'true');
  await shot('profile-duration-error');
  await duration.fill(currentDuration);
  await page.getByRole('link', { name: /^Securitate/ }).click();
  await shot('security');
  await page.getByRole('button', { name: /^Schimbă PIN-ul/ }).click();
  await shot('security-change-pin-sheet');
  await page.keyboard.press('Escape');

  await page.getByRole('link', { name: /^Profil/ }).click();
  await context.setOffline(true);
  await field(page, 'Denumire cabinet').fill('Cabinet Pânza offline');
  await expect(page.getByRole('button', { name: /Offline · 1 modificare/ }).first()).toBeAttached({
    timeout: 15000,
  });
  await shot('profile-offline-pending');
  await context.setOffline(false);
  await expect(page.getByRole('button', { name: 'Sincronizat' }).first()).toBeAttached({
    timeout: 15000,
  });

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Seif blocat' })).toBeVisible();
  await shot('unlock-pin');
  await field(page, 'PIN de deblocare').fill('0000');
  await submit(page);
  await expect(page.getByRole('alert')).toBeVisible();
  await shot('unlock-pin-wrong');
  await button(page, 'Deblochează cu parola contului').click();
  await shot('unlock-password');
  await field(page, 'Parolă').fill(password);
  await button(page, 'Deblochează').click();
  await button(page, 'Continuă fără PIN').click();
  await button(page, 'Blochează acum').click();
  await expect(button(page, 'Deschide seiful')).toBeVisible();
  await shot('unlock-device');
  await button(page, 'Deschide seiful').click();

  await profile(page);
  await logout(page);
  await shot('login');
  await field(page, 'Ține minte acest dispozitiv').check();
  await page.getByRole('combobox', { name: 'Durată' }).selectOption('always');
  await shot('remember-device');
  await login(page, email, password);
  await expect(page.getByRole('heading', { name: 'Confirmă autentificarea' })).toBeVisible();
  await shot('login-totp');
  await button(page, 'Folosește un cod de rezervă').click();
  await shot('login-backup');

  await page.goto('/recuperare');
  await shot('recovery-request');
  const since = Date.now();
  await field(page, 'Adresă de email').fill(email);
  await button(page, 'Trimite cod pe email').click();
  await readMail('recovery_code', email, since);
  await shot('recovery-verify');
  await field(page, 'Cod de recuperare').fill('AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA');
  await shot('recovery-verify-filled');

  await page.goto('/2fa-pierdut');
  await shot('lost-2fa');
  const lostSince = Date.now();
  await field(page, 'Adresă de email').fill(email);
  await button(page, 'Trimite cod pe email').click();
  await digits(page, codeFrom((await readMail('totp_lost_code', email, lostSince)).text, 8));
  await shot('lost-2fa-code');
  await submit(page);
  await expect(page.getByText(/7 zile/).first()).toBeVisible();
  await shot('lost-2fa-confirmed');

  await page.goto('/autentificare');
  await login(page, email, password);
  await digits(page, await totpFresh(secret));
  await submit(page);
  await pin(page);
  await expect(page.getByText(/A fost cerută dezactivarea 2FA/)).toBeVisible();
  await shot('profile-pending-2fa-reset-banner');
  void recoveryCodeFrom;
  finish();
});

test('capture every Phase 2 surface', async ({ page, browser, baseURL, csp }, info) => {
  const { shot, finish } = reviewer(page, info, 'phase2-');
  const account = await onboard(page);
  const back = page.getByRole('link', { name: 'Bibliotecă', exact: true });
  await expect(back).toBeVisible();
  await shot('empty');
  await button(page, '+ Client nou').click();
  await shot('new-client');
  await page.keyboard.press('Escape');
  for (const code of ['MN21', 'XZ63', 'HV72']) {
    await createClient(page, code);
    if (code === 'XZ63') {
      await more(page, 'Date generale');
      await field(page, 'Status').selectOption('pauza');
    }
    await back.click();
  }
  await button(page, 'Mod Listă').click();
  await button(page, 'Marchează dosarul XZ63').click();
  await synced(page);
  await button(page, 'Mod Raft').click();
  await shot('shelf');
  await button(page, 'Mod Listă').click();
  await shot('list');
  await page.getByRole('table').getByRole('link', { name: /MN21/ }).click();
  await more(page, 'Date generale');
  await field(page, 'Motivul prezentării').fill('Gestionarea schimbărilor de rutină.');
  await page.locator('.dc-dossier').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot('dossier-details');
  await page.getByRole('tab', { name: 'Rezumat', exact: true }).click();
  await shot('dossier');
  await more(page);
  await shot('dossier-more');
  const plan = page.getByRole('tab', { name: 'Plan terapeutic' });
  await plan.click();
  await field(page, 'Obiective').fill('Exercițiu de respirație');
  await shot('plan');
  await more(page, 'Șterge dosarul');
  await shot('delete');
  await page.keyboard.press('Escape');
  const start = button(page, '+ Ședință nouă');
  await start.click();
  await q1(page).fill('Clientul descrie o săptămână liniștită.');
  await synced(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('protocol');
  await button(page, 'Mod Focus').click();
  await q1(page).evaluate((el) => el.closest('.dc-accpi-box')?.scrollIntoView());
  await shot('focus');
  await page.keyboard.press('Escape');
  await button(page, 'Finalizează și deschide ședința următoare').click();
  await expect(page.getByLabel('Număr protocol', { exact: true })).toHaveValue('0002');
  await button(page, 'Salvează și închide').click();
  await expect(page.getByRole('tab', { name: 'Ședințe (1)' })).toBeVisible();
  await page.getByRole('tab', { name: 'Ședințe (1)' }).click();
  await shot('sessions');
  await openProtocol(page, '0001');
  await q1(page).fill('O săptămână liniștită, cu o rutină nouă.');
  await button(page, 'Versiuni anterioare (1)').click();
  await shot('revisions');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('listbox')).toBeVisible();
  await shot('palette');
  await page.keyboard.press('Escape');
  await synced(page);

  // Diverge from the same saved revision on two authenticated devices.
  const device = await browser.newContext({ baseURL, viewport: page.viewportSize() });
  try {
    const second = await device.newPage();
    await csp(second);
    await signInOnNewDevice(second);
    await login(second, account.email, account.password);
    await digits(second, await totpFresh(account.totpSecret));
    await submit(second);
    await pin(second);
    await button(second, 'Mod Listă').click();
    await second.getByRole('link', { name: 'MN21' }).click();
    await openProtocol(second, '0001');
    await expect(q1(second)).toHaveValue(await q1(page).inputValue());
    await page.context().setOffline(true);
    await q1(page).fill('Clientul a început o rutină de dimineață.');
    await expect(
      page.getByRole('button', { name: 'Offline · 1 modificare în așteptare' }).first(),
    ).toBeAttached();
    await q1(second).fill('Clientul a început o rutină de seară.');
    await synced(second);
    await page.context().setOffline(false);
    const compare = button(page, 'Compară și rezolvă');
    await expect(compare).toBeVisible({ timeout: 15000 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot('conflict-banner');
    await compare.click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toContainText('dimineață');
    await expect(sheet).toContainText('seară');
    await shot('conflict-sheet');
  } finally {
    await device.close();
  }
  finish();
});

test('capture every Phase 3 surface', async ({ page }, info) => {
  const { shot, finish } = reviewer(page, info, 'phase3-');
  await onboard(page);

  await button(page, '+ Client nou').click();
  await field(page, 'Cod client').fill('CL31');
  await field(page, 'Tarif / ședință (RON)').fill('250');
  await button(page, 'Creează dosarul').click();
  await expect(page.getByRole('heading', { name: /Dosar .*#001 · CL31/ })).toBeVisible();

  await page.getByRole('link', { name: 'Calendar', exact: true }).click();
  await expect(page).toHaveURL(/calendar$/);

  await button(page, '+ Programare').first().click();
  await field(page, 'Client').selectOption({ label: '#001 · CL31' });
  await field(page, 'Ora de început').fill('10:00');
  await field(page, 'Recurență').selectOption('weekly');
  await field(page, 'Notițe programare').fill('Ședință săptămânală de monitorizare.');
  await button(page, 'Salvează').click();

  const todaySection = page.locator('.dc-agenda-day[data-today="true"]');
  await expect(todaySection).toContainText('· Azi');
  await expect(todaySection).toContainText('#001 · CL31');
  await shot('calendar-agenda');

  await button(page, 'Săptămână').click();
  await expect(button(page, 'Săptămână')).toHaveAttribute('aria-pressed', 'true');
  await shot('calendar-week');

  await button(page, 'Lună').click();
  await expect(button(page, 'Lună')).toHaveAttribute('aria-pressed', 'true');
  await shot('calendar-month');

  await button(page, 'Agendă').click();
  await expect(todaySection.locator('.dc-appt-card').first()).toBeVisible();
  await todaySection.locator('.dc-appt-card').first().click();
  await expect(page.getByRole('radio', { name: 'Doar această ocurență' })).toBeVisible();
  await shot('appointment-sheet');
  await page.keyboard.press('Escape');

  await calendarTool(page, 'Exportă .ics');
  await expect(page.getByRole('dialog')).toContainText('Fișierul .ics nu este criptat');
  await shot('ics-export');
  await page.keyboard.press('Escape');

  await todaySection.locator('.dc-appt-card').first().click();
  await button(page, 'Marchează efectuată și deschide protocolul').click();
  await expect(page.getByLabel('Număr protocol', { exact: true })).toHaveValue('0001');
  await q1(page).fill('Clientul descrie o săptămână echilibrată.');
  await button(page, 'Plătită').click();
  await field(page, 'Metodă plată').selectOption('card');
  await synced(page);
  await page
    .locator('.dc-protocol-payment')
    .evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot('protocol-payment');

  await button(page, 'Finalizează și deschide ședința următoare').click();
  await expect(page.getByLabel('Număr protocol', { exact: true })).toHaveValue('0002');
  await q1(page).fill('Observații pentru ședința curentă.');
  await button(page, 'Salvează și închide').click();
  await more(page, /Programări/);
  await expect(page.locator('.dc-dossier-appt-card').first()).toBeVisible();
  await shot('dossier-appointments');

  await page.getByRole('link', { name: 'Rapoarte', exact: true }).first().click();
  await page.getByRole('link', { name: 'Financiar', exact: true }).click();
  await expect(page).toHaveURL(/rapoarte\/financiar$/);
  await expect(page.locator('[data-kpi="paid"]')).toContainText('250 RON');
  await expect(page.locator('[data-kpi="unpaid"]')).toContainText('250 RON');
  await shot('financial');

  finish();
});

const PNG_LOGO = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

test('capture every Phase 4 surface', async ({ page }, info) => {
  const { shot, finish } = reviewer(page, info, 'phase4-');
  await onboard(page);
  await button(page, '+ Client nou').click();
  await field(page, 'Cod client').fill('SC4');
  await field(page, 'Tarif / ședință (RON)').fill('300');
  await button(page, 'Creează dosarul').click();
  await expect(page.getByRole('heading', { name: /Dosar .*SC4/ })).toBeVisible();

  await button(page, '+ Ședință nouă').click();
  await q1(page).fill('Clientul aduce o temă de lucru pentru supervizare.');
  await button(page, 'Plătită').click();
  await button(page, 'Marchează ședința pentru supervizare').click();
  await button(page, 'Finalizează și deschide ședința următoare').click();
  await expect(page.getByLabel('Număr protocol', { exact: true })).toHaveValue('0002');
  await button(page, 'Salvează și închide').click();

  await more(page, /Scale & Evoluție/);
  await button(page, '+ Aplică scală').first().click();
  const sheet = page.getByRole('dialog');
  const items = sheet.locator('.dc-scale-item');
  for (const [index, value] of [1, 2, 1, 1, 2, 1, 1, 0, 1].entries())
    await items.nth(index).locator('.dc-scale-option-btn').nth(value).click();
  await shot('phq9-form-item9-alert');
  await button(page, 'Salvează evaluarea').click();
  await button(page, '+ Aplică scală').first().click();
  await sheet
    .getByRole('group', { name: 'Selectează scala' })
    .getByRole('button', { name: 'GAD-7' })
    .click();
  for (let index = 0; index < 7; index++)
    await sheet.locator('.dc-scale-item').nth(index).locator('.dc-scale-option-btn').nth(1).click();
  await button(page, 'Salvează evaluarea').click();
  await expect(page.locator('svg.dc-chart-svg')).toBeVisible();
  await shot('scales-tab');

  await more(page, /^Documente/);
  await page.getByLabel('Încarcă document').setInputFiles({
    name: 'Consimtamant-informat.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n%%EOF\n'),
  });
  await expect(page.getByText('Consimtamant-informat.pdf')).toBeVisible();
  await shot('documents-tab');

  await more(page, 'Marchează dosarul pentru supervizare');
  await more(page, 'Rezumat de caz PDF');
  await expect(page.getByRole('dialog')).toContainText('Protocoale incluse');
  await shot('supervision-dialog');
  await page.keyboard.press('Escape');

  await page.getByRole('link', { name: 'Setări', exact: true }).click();
  await page
    .getByRole('link', { name: /^Profil/ })
    .first()
    .click();
  await page.getByLabel('Încarcă logo').setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: PNG_LOGO,
  });
  await expect(page.getByRole('img', { name: 'Previzualizare logo cabinet' })).toBeVisible();
  await shot('profile-logo');

  await page.getByRole('link', { name: 'Rapoarte', exact: true }).first().click();
  await expect(page.locator('.dc-kpi').first()).toBeVisible();
  await shot('reports-dashboard');

  finish();
});

test('capture every Phase 5 surface', async ({ page }, info) => {
  const { shot, finish } = reviewer(page, info, 'phase5-');
  const account = await onboard(page);
  await createClient(page, 'BK5');
  await page.getByRole('link', { name: 'Bibliotecă', exact: true }).click();
  await expect(page.getByText('Nu ai încă niciun backup al dosarelor.')).toBeVisible();
  await shot('backup-banner');

  const settings = async (name: RegExp) => {
    await page.getByRole('link', { name: 'Setări', exact: true }).click();
    await page.getByRole('link', { name }).first().click();
  };
  await settings(/^Securitate/);
  await expect(page.getByRole('list', { name: 'Sesiuni active' })).toBeVisible();
  await shot('security-sessions');
  await page.getByText('Jurnal și detalii de securitate').click();
  const journal = page.getByRole('region', { name: 'Jurnal de securitate' });
  await journal.scrollIntoViewIfNeeded();
  await expect(journal.getByRole('listitem').first()).toBeVisible();
  await shot('security-audit');

  await settings(/^Backup/);
  await expect(page.getByRole('heading', { name: 'Importă backup' })).toBeVisible();
  await field(page, 'Parola de backup').fill('parola-scurta');
  await shot('backup-screen');

  await settings(/^(Cont|Ștergerea contului)/);
  await field(page, 'Parola contului').fill(account.password);
  await field(page, 'Confirmare').fill('ȘTERG');
  await shot('delete-account');

  await page.getByRole('link', { name: 'Ce vede serverul', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ce nu vede niciodată' })).toBeVisible();
  await shot('server-view');

  finish();
});

test('capture the legal documents', async ({ page }, info) => {
  const { shot, finish, dir } = reviewer(page, info, 'legal-');
  const full = (name: string) =>
    page.screenshot({ path: dir + 'full-' + name + '.png', fullPage: true });
  for (const [path, title] of [
    ['/termeni', 'Termeni și condiții'],
    ['/confidentialitate', 'Politica de confidențialitate'],
    ['/acord-prelucrare', 'Acordul de prelucrare a datelor'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await shot(path.slice(1));
    await full(path.slice(1));
  }
  if (info.project.use.isMobile) {
    await page.getByText('Cuprins', { exact: true }).click();
    await expect(page.getByRole('navigation', { name: 'Cuprins' })).toBeVisible();
    await shot('acord-prelucrare-cuprins');
  }
  await page.goto('/inregistrare');
  await shot('register-consent');
  await full('register-consent');

  // An account that accepted an older version meets the new-documents screen when it unlocks.
  await onboard(page);
  await page.route('**/api/auth/me', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), termsVersion: null } });
  });
  await page.reload();
  await field(page, 'PIN de deblocare').fill('124678');
  await submit(page);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Am actualizat documentele legale' }),
  ).toBeVisible();
  await shot('terms-update');
  await full('terms-update');
  await page.unroute('**/api/auth/me');
  await acceptLegal(page);
  await button(page, 'Accept și continui').click();
  await expect(page).toHaveURL(/astazi$/);

  finish();
});

test('capture the landing surface', async ({ page }, info) => {
  const { shot, finish } = reviewer(page, info, 'landing-');
  await page.goto('/');
  await expect(page).toHaveURL(/bun-venit$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await shot('landing');
  await page.getByRole('tab', { name: 'Plăți' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Plăți' })).toBeVisible();
  await shot('landing-plati');
  await page.getByRole('link', { name: 'Vezi cum îți protejează datele' }).click();
  await expect(
    page.getByRole('heading', { name: 'Ce scrii în cabinet rămâne al tău' }),
  ).toBeInViewport();
  await shot('landing-protectie');
  if (!info.project.use.isMobile) {
    const size = page.viewportSize();
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/bun-venit');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await shot('landing-320');
    if (size) await page.setViewportSize(size);
  }

  finish();
});

test('capture palette and style previews with the matching library', async ({ page }, info) => {
  const { shot, finish } = reviewer(page, info, 'appearance-');
  await onboard(page);
  for (const [code, name] of [
    ['AM', 'Ana Matei'],
    ['BD', 'Bianca Dinu'],
    ['CC', 'Carmen Constantin'],
    ['DM', 'Daniel Marin'],
    ['EV', 'Elena Vasile'],
    ['IM12', 'Ioana Mureșan'],
  ] as const) {
    await createClient(page, code);
    await more(page, 'Date generale');
    await field(page, 'Nume pacient').fill(name);
    if (code === 'AM') await button(page, 'Amână').click();
    if (code === 'CC') await field(page, 'Status').selectOption('pauza');
    await page.getByRole('link', { name: 'Înapoi la bibliotecă' }).click();
  }
  await button(page, 'Mod Listă').click();
  await button(page, 'Marchează dosarul BD').click();
  await button(page, 'Mod Raft').click();
  await synced(page);
  await expect(page.locator('.dc-toast')).toHaveCount(0, { timeout: 10000 });
  for (const [palette, style] of [
    ['Trandafir', 'Petale'],
    ['Lavandă', 'Atelier'],
    ['Ocean', 'Studio'],
  ] as const) {
    await profile(page);
    await page.getByRole('radio', { name: palette, exact: true }).check();
    await page.getByRole('radio', { name: style, exact: true }).check();
    await page.locator('.dc-appearance').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await shot('profile-' + style);
    await page.getByRole('link', { name: 'Bibliotecă', exact: true }).click();
    await expect(page.getByTestId('binder-shelf').getByRole('link')).toHaveCount(6);
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot('library-' + style);
  }
  await page.getByRole('link', { name: 'Calendar', exact: true }).click();
  await button(page, '+ Programare').first().click();
  await field(page, 'Client').selectOption({ label: 'Ana Matei · #001 · AM' });
  await button(page, 'Salvează').click();
  await expect(page.locator('.dc-appt-client').first()).toContainText('Ana Matei');
  await shot('calendar-studio');
  await page.locator('.dc-appt-card').first().click();
  await button(page, 'Marchează efectuată și deschide protocolul').click();
  await expect(page.locator('.dc-accpi-box-1')).toHaveCSS('background-color', 'rgb(232, 245, 242)');
  await shot('protocol-studio');
  finish();
});
