import { test, expect } from '../fixtures/csp';
import { button, createClient, field, onboard, synced, more, calendarTool } from '../fixtures/flow';
import type { Page } from '@playwright/test';

const width = async (page: Page) => {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
    .toBeLessThanOrEqual(1);
};
async function schedule(page: Page) {
  await page.getByRole('link', { name: 'Calendar', exact: true }).click();
  await button(page, '+ Programare').first().click();
  await field(page, 'Client').selectOption({ label: '#001 · AX7' });
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Bucharest',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(Date.now() + 86400000);
  await page.getByRole('dialog').locator('input[type=date]').first().fill(day);
  await field(page, 'Ora de început').fill('10:00');
  await field(page, 'Notițe programare').fill('Exemplu privat din calendar');
  await button(page, 'Salvează').click();
  await expect(page.locator('.tf-agenda-day').first()).toContainText('10:00');
  await synced(page);
}
/** The clipboard is not readable in every browser, so what the app copies is kept on the page. */
const keepCopied = (page: Page) =>
  page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value: string) => {
          (window as Window & { sample?: string }).sample = value;
        },
      },
    }),
  );
/** Creates the invitation from the open portal and returns what the patient receives. */
async function invite(page: Page) {
  await button(page, 'Creează invitația').click();
  await button(page, 'Copiază linkul').click();
  await button(page, 'Arată codul de acces').click();
  const link = await page.evaluate(() => (window as Window & { sample?: string }).sample);
  if (!link) throw Error('Missing local invitation');
  return { link, code: await page.getByRole('dialog').locator('output').innerText() };
}
async function capture(page: Page, name: string) {
  if (process.env.TERAFOLIO_CP_PREVIEW && test.info().project.name.startsWith('chromium')) {
    await page.waitForTimeout(300);
    await page.screenshot({
      path: '../../.data/cp-' + name + '-' + test.info().project.name + '.png',
    });
  }
}
test('patient opens only published data, replies, therapist confirms and revokes across browsers', async ({
  page,
  browser,
  baseURL,
}) => {
  const requests: string[] = [];
  await keepCopied(page);
  await onboard(page);
  await createClient(page, 'AX7');
  await field(page, 'Observații din dosar').fill('Observație privată din dosar');
  await more(page, 'Fișe de lucru');
  await button(page, 'Jurnal de observație').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Închide', exact: true }).click();
  await schedule(page);
  await page.getByRole('link', { name: 'Bibliotecă', exact: true }).click();
  await page.getByTestId('binder-shelf').getByRole('link').first().click();
  page.on('request', (req) => {
    if (req.url().includes('/api/portal/')) requests.push(req.postData() ?? '');
  });
  await more(page, 'Portal pacient');
  const pane = page.getByRole('dialog');
  await pane.getByRole('checkbox', { name: /10:00/ }).check();
  await pane.getByRole('checkbox', { name: /Include fișa/ }).check();
  await field(page, 'Mesaj pentru pacient').fill('Exemplu de mesaj partajat');
  await width(page);
  await capture(page, 'owner');
  const { link, code } = await invite(page);
  expect(link.startsWith(baseURL + '/portal#v1.')).toBe(true);
  expect(code).toMatch(/^\d{8}$/);
  const guest = await browser.newPage({
    baseURL,
    ignoreHTTPSErrors: true,
    viewport: page.viewportSize(),
  });
  const endpoints = new Set<string>();
  guest.on('request', (req) => {
    const url = new URL(req.url());
    if (url.pathname.startsWith('/api/')) {
      endpoints.add(url.pathname);
      requests.push(req.postData() ?? '');
    }
  });
  try {
    await guest.goto(link);
    await expect(guest).toHaveURL(/\/portal$/);
    await width(guest);
    await capture(guest, 'login');
    // Who can read the answers is said before anything is asked, without losing the invitation.
    const [privacy] = await Promise.all([
      guest.waitForEvent('popup'),
      guest.getByRole('link', { name: 'Cum sunt folosite datele tale' }).click(),
    ]);
    await expect(
      privacy.getByRole('heading', { name: 'Dacă ai primit un link de la terapeutul tău' }),
    ).toBeInViewport();
    await privacy.close();
    const enter = async (value: string) => {
      await field(guest, 'Cod de acces').fill(value);
      await button(guest, 'Deschide portalul').click();
    };
    await enter(code === '12345678' ? '87654321' : '12345678');
    await expect(guest.getByRole('alert')).toContainText('Verifică linkul');
    await enter(code);
    await expect(guest.getByText('Exemplu de mesaj partajat')).toBeVisible();
    await expect(guest.locator('body')).not.toContainText('privat');
    await expect(guest.locator('body')).not.toContainText('AX7');
    await button(guest, 'Confirm').click();
    await width(guest);
    await capture(guest, 'guest');
    await field(guest, 'Răspuns la fișă').fill('Răspuns din fișa pacientului');
    await field(guest, 'Mesaj pentru terapeut').fill('Am confirmat vizita');
    await button(guest, 'Trimite răspunsul').click();
    await expect(button(guest, 'Actualizează răspunsul')).toBeVisible();
    await button(page, 'Reîncarcă').click();
    await expect(pane).toContainText('Răspuns din fișa pacientului');
    await expect(pane).toContainText('Am confirmat vizita');
    await button(page, 'Confirmă în calendar').click();
    // Said over the open sheet, which is still there.
    await expect(page.getByText(/^Calendar actualizat\. Publică modificările/)).toBeVisible();
    await expect(button(page, 'Confirmă în calendar')).toHaveCount(0);
    await button(page, 'Retrage accesul').click();
    await button(page, 'Confirmă retragerea').click();
    await expect(button(page, 'Creează invitația')).toBeVisible();
    await guest.goto('about:blank');
    await guest.goto(link);
    await expect(guest).toHaveURL(/\/portal$/);
    await enter(code);
    await expect(guest.getByRole('alert')).toContainText('Verifică linkul');
    expect([...endpoints]).toEqual(['/api/portal/guest']);
    for (const text of [
      'Exemplu de mesaj partajat',
      'Răspuns din fișa pacientului',
      'Am confirmat vizita',
      'privat',
      new URL(link).hash.slice(1),
      code,
    ]) {
      expect(requests.some((req) => req.includes(text))).toBe(false);
    }
  } finally {
    await guest.close();
  }
});

test('a reply reaches the first screen by itself and is settled there', async ({
  page,
  browser,
  baseURL,
}) => {
  await keepCopied(page);
  await onboard(page);
  await createClient(page, 'AX7');
  await schedule(page);
  await page.getByRole('link', { name: 'Bibliotecă', exact: true }).click();
  await page.getByTestId('binder-shelf').getByRole('link').first().click();
  await more(page, 'Portal pacient');
  const pane = page.getByRole('dialog');
  await pane.getByRole('checkbox', { name: /10:00/ }).check();
  const { link, code } = await invite(page);
  await pane.getByRole('button', { name: 'Închide', exact: true }).click();
  await page.getByRole('link', { name: 'Astăzi', exact: true }).click();
  const waiting = page.getByRole('region', { name: 'Răspunsuri de la pacienți (1)' });
  await expect(page.getByRole('region', { name: 'Astăzi' })).toBeVisible();
  await expect(waiting).toHaveCount(0);
  const guest = await browser.newPage({
    baseURL,
    ignoreHTTPSErrors: true,
    viewport: page.viewportSize(),
  });
  try {
    await guest.goto(link);
    await field(guest, 'Cod de acces').fill(code);
    await button(guest, 'Deschide portalul').click();
    await button(guest, 'Confirm').click();
    const listed = page.waitForResponse(
      async (res) =>
        res.url().endsWith('/api/portal/replies') && (await res.text()).includes('recordId'),
      { timeout: 45_000 },
    );
    await button(guest, 'Trimite răspunsul').click();
    // The server only says which dossier has an answer, never what the answer is.
    const { replies } = await (await listed).json();
    expect(replies.map((row: object) => Object.keys(row).sort())).toEqual([
      ['expiresAt', 'iv', 'recordId'],
    ]);
    await expect(waiting).toBeVisible();
    await width(page);
    await capture(page, 'first-screen');
    await waiting.getByRole('button', { name: /AX7.*Confirmă programarea/ }).click();
    await button(page, 'Confirmă în calendar').click();
    // Nothing else to read, so the row leaves with the confirmation.
    await button(page, 'Gata').click();
    await expect(waiting).toHaveCount(0);
    const reminders = page.getByRole('region', { name: 'Mementouri pentru mâine' });
    await expect(reminders).toContainText('confirmată');
    await page
      .context()
      .route('https://wa.me/**', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<title>WhatsApp</title>' }),
      );
    const opened = page.waitForEvent('popup');
    await reminders.getByRole('link', { name: /WhatsApp · AX7, 10:00/ }).click();
    const target = new URL((await opened).url());
    expect(target.searchParams.get('text')).toMatch(/^Bună ziua! .* la ora 10:00\.$/);
    expect(target.href).not.toContain('AX7');
    await (await opened).close();
    await expect(reminders).toContainText('1 din 1');
    await field(guest, 'Mesaj pentru terapeut').fill('Ajung cu zece minute mai târziu');
    await button(guest, 'Actualizează răspunsul').click();
    await expect(waiting).toBeVisible({ timeout: 45_000 });
    await expect(waiting).not.toContainText('zece minute');
    await waiting.getByRole('button', { name: /AX7/ }).click();
    await expect(page.getByRole('dialog')).toContainText('Ajung cu zece minute mai târziu');
    await width(page);
    await capture(page, 'first-screen-reply');
    await button(page, 'Am citit').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(waiting).toHaveCount(0);
  } finally {
    await guest.close();
  }
});

test('PHQ-9 and GAD-7 filled in by the patient: help on question 9, first on the list, then filed', async ({
  page,
  browser,
  baseURL,
}) => {
  const requests: string[] = [];
  const record = (from: Page) =>
    from.on('request', (req) => {
      if (new URL(req.url()).pathname.startsWith('/api/')) requests.push(req.postData() ?? '');
    });
  await keepCopied(page);
  await onboard(page);
  await createClient(page, 'AX7');
  // A portal is opened for a dossier that the server already keeps.
  await synced(page);
  record(page);
  await more(page, 'Portal pacient');
  const pane = page.getByRole('dialog');
  await pane.getByRole('checkbox', { name: /^PHQ-9/ }).check();
  await pane.getByRole('checkbox', { name: /^GAD-7/ }).check();
  await expect(pane).toContainText('Nu primești o alertă');
  await width(page);
  const { link, code } = await invite(page);
  await pane.getByRole('button', { name: 'Închide', exact: true }).click();
  const guest = await browser.newPage({
    baseURL,
    ignoreHTTPSErrors: true,
    viewport: page.viewportSize(),
  });
  record(guest);
  const answer = async (scale: string, answers: string[], first = 1) => {
    const list = guest.getByRole('region', { name: 'Chestionar ' + scale });
    for (const [index, name] of answers.entries())
      await list
        .getByRole('group', { name: new RegExp('^' + (first + index) + '\\. ') })
        .getByRole('radio', { name, exact: true })
        .check();
  };
  try {
    await guest.goto(link);
    await field(guest, 'Cod de acces').fill(code);
    await button(guest, 'Deschide portalul').click();
    // Every patient reads this before answering anything.
    await expect(guest.getByText('nu imediat')).toBeVisible();
    await button(guest, 'Completează PHQ-9').click();
    await answer('PHQ-9', ['Peste jumătate din zile', ...Array<string>(7).fill('Câteva zile')]);
    const help = guest.getByRole('group', { name: /vorbește cu cineva acum/ });
    await expect(help).toHaveCount(0);
    await button(guest, 'Trimite răspunsul').click();
    await expect(guest.getByRole('alert')).toContainText('PHQ-9');
    const ninth = guest.getByRole('group', { name: /^9\. / });
    await expect(ninth.getByRole('radio', { name: 'Deloc' })).toBeFocused();
    await expect(ninth.getByRole('radio', { name: 'Deloc' })).toBeInViewport();
    await answer('PHQ-9', ['Câteva zile'], 9);
    await expect(help.getByRole('link', { name: /^112/ })).toHaveAttribute('href', 'tel:112');
    await width(guest);
    await capture(guest, 'scale');
    await button(guest, 'Completează GAD-7').click();
    await answer('GAD-7', Array<string>(7).fill('Câteva zile'));
    await button(guest, 'Trimite răspunsul').click();
    await expect(button(guest, 'Actualizează răspunsul')).toBeVisible();
    // The help stays on the page, the scores are never on it.
    await expect(help).toBeVisible();
    await expect(guest.locator('body')).not.toContainText('Moderată');
    // The dot on the navigation leads to the first screen, where the risk is named.
    const today = page.getByRole('link', { name: 'Astăzi', exact: true });
    await expect(today).toHaveAccessibleDescription(/1 răspuns de la pacienți/, {
      timeout: 45_000,
    });
    await today.click();
    const waiting = page.getByRole('region', { name: 'Răspunsuri de la pacienți (1)' });
    await width(page);
    await waiting.getByRole('button', { name: /AX7.*Semnal de risc la întrebarea 9/ }).click();
    await expect(pane).toContainText('10 / 27');
    await expect(pane).toContainText('7 / 21');
    await width(page);
    await capture(page, 'scale-reply');
    await pane.getByRole('button', { name: 'Adaugă în dosar' }).first().click();
    await expect(pane.getByRole('button', { name: 'Adaugă în dosar' })).toHaveCount(1);
    await pane.getByRole('button', { name: 'Adaugă în dosar' }).click();
    await expect(pane.getByText(/^În dosar, cu data/)).toHaveCount(2);
    await button(page, 'Am citit').click();
    await expect(waiting).toHaveCount(0);
    await page.getByRole('link', { name: 'Bibliotecă', exact: true }).click();
    await page.getByTestId('binder-shelf').getByRole('link').first().click();
    await more(page, /Scale & Evoluție/);
    await expect(page.getByText('Completat în portal', { exact: true })).toHaveCount(2);
    await expect(page.locator('.tf-dossier-header')).toContainText(
      'Alertă clinică — PHQ-9 item 9 pozitiv',
    );
    await synced(page);
    for (const text of ['phq9', 'gad7', 'answers', 'Câteva zile', code])
      expect(requests.some((req) => req.includes(text))).toBe(false);
  } finally {
    await guest.close();
  }
});

test('scales chosen for the case: printed points, help under its own question, history in the dossier', async ({
  page,
  browser,
  baseURL,
}) => {
  await keepCopied(page);
  await onboard(page);
  await createClient(page, 'AX7');
  await synced(page);
  await more(page, 'Portal pacient');
  const pane = page.getByRole('dialog');
  await pane.getByRole('checkbox', { name: /^WHO-5/ }).check();
  await pane.getByRole('checkbox', { name: /^CORE-10/ }).check();
  await expect(pane).toContainText('CORE-10 întreabă despre suicid sau auto-vătămare');
  await width(page);
  await capture(page, 'scales-choose');
  const { link, code } = await invite(page);
  await pane.getByRole('button', { name: 'Închide', exact: true }).click();
  const guest = await browser.newPage({
    baseURL,
    ignoreHTTPSErrors: true,
    viewport: page.viewportSize(),
  });
  const answerAll = async (scale: string, count: number, name: string) => {
    const list = guest.getByRole('region', { name: 'Chestionar ' + scale });
    for (let no = 1; no <= count; no++)
      await list
        .getByRole('group', { name: new RegExp('^' + no + '\\. ') })
        .getByRole('radio', { name, exact: true })
        .check();
  };
  try {
    await guest.goto(link);
    await field(guest, 'Cod de acces').fill(code);
    await button(guest, 'Deschide portalul').click();
    await button(guest, 'Completează WHO-5').click();
    await answerAll('WHO-5', 5, 'Majoritatea timpului');
    await width(guest);
    await capture(guest, 'who5');
    await button(guest, 'Ascunde WHO-5').click();
    await button(guest, 'Completează CORE-10').click();
    await answerAll('CORE-10', 10, 'deloc');
    const help = guest.getByRole('group', { name: /vorbește cu cineva acum/ });
    await expect(help).toHaveCount(0);
    await guest
      .getByRole('group', { name: /capăt zilelor/ })
      .getByRole('radio', { name: 'rar', exact: true })
      .check();
    await expect(help).toBeInViewport();
    await width(guest);
    await capture(guest, 'core10');
    await button(guest, 'Trimite răspunsul').click();
    await expect(button(guest, 'Actualizează răspunsul')).toBeVisible();
    await page.getByRole('link', { name: 'Astăzi', exact: true }).click();
    await page
      .getByRole('button', { name: /AX7.*Semnal de risc la întrebarea 6 din CORE-10/ })
      .click({ timeout: 45_000 });
    await expect(pane).toContainText('80 / 100');
    await expect(pane).toContainText('9 / 40');
    await width(page);
    await capture(page, 'scales-reply');
    for (let left = 2; left > 0; left--) {
      await pane.getByRole('button', { name: 'Adaugă în dosar' }).first().click();
      await expect(pane.getByRole('button', { name: 'Adaugă în dosar' })).toHaveCount(left - 1);
    }
    await button(page, 'Am citit').click();
    await page.getByRole('link', { name: 'Bibliotecă', exact: true }).click();
    await page.getByTestId('binder-shelf').getByRole('link').first().click();
    await expect(page.locator('.tf-dossier-header')).toContainText(
      'Alertă clinică — CORE-10 item 6 pozitiv',
    );
    await more(page, /Scale & Evoluție/);
    await button(page, 'WHO-5').click();
    await expect(page.getByText('Scorul mai mare înseamnă o stare mai bună.')).toBeVisible();
    await width(page);
    await capture(page, 'who5-trend');
    await button(page, '+ Aplică scală').click();
    await width(page);
    await capture(page, 'who5-form');
  } finally {
    await guest.close();
  }
});

test('patient asks for one of the offered times, the therapist adds it and shares it back', async ({
  page,
  browser,
  baseURL,
}) => {
  await keepCopied(page);
  await onboard(page);
  await createClient(page, 'AX7');
  await synced(page);
  await more(page, 'Portal pacient');
  const pane = page.getByRole('dialog');
  await pane.getByRole('checkbox', { name: 'Pacientul poate cere o programare' }).check();
  // Next week, so every day that is offered is ahead.
  const from = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  await pane.getByLabel('Începând cu').fill(from);
  const times = pane
    .getByRole('group', {
      name: /decembrie|ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie/,
    })
    .last();
  await times.getByRole('button', { name: '10:00', exact: true }).click();
  await times.getByRole('button', { name: '12:00', exact: true }).click();
  await expect(pane.getByRole('list', { name: 'Ore propuse' }).getByRole('listitem')).toHaveCount(
    2,
  );
  await width(page);
  await capture(page, 'times-offer');
  const { link, code } = await invite(page);
  await pane.getByRole('button', { name: 'Închide', exact: true }).click();
  const guest = await browser.newPage({
    baseURL,
    ignoreHTTPSErrors: true,
    viewport: page.viewportSize(),
  });
  const enter = async () => {
    await guest.goto(link);
    await field(guest, 'Cod de acces').fill(code);
    await button(guest, 'Deschide portalul').click();
  };
  try {
    await enter();
    await button(guest, '12:00').click();
    await width(guest);
    await capture(guest, 'times-guest');
    await button(guest, 'Trimite răspunsul').click();
    await expect(button(guest, 'Actualizează răspunsul')).toBeVisible();
    await page.getByRole('link', { name: 'Astăzi', exact: true }).click();
    await page.getByRole('button', { name: /AX7.*Cere o programare/ }).click({ timeout: 45_000 });
    await capture(page, 'times-reply');
    await button(page, 'Adaugă în calendar').click();
    await expect(pane.getByText('În calendar', { exact: true })).toBeVisible();
    await synced(page);
    await button(page, 'Tot portalul').click();
    await button(page, 'Actualizează conținutul').click();
    await expect(pane.getByRole('checkbox', { name: /12:00/ })).toBeChecked();
    await button(page, 'Publică modificările').click();
    await expect(button(page, 'Actualizează conținutul')).toBeVisible();
    await guest.reload();
    await enter();
    await expect(guest.getByText('Confirmată')).toBeVisible();
    await expect(guest.getByRole('heading', { name: 'Cere o programare' })).toHaveCount(0);
  } finally {
    await guest.close();
  }
});

test('calendar sync sends only code and time, previews incoming moves before accepting', async ({
  page,
}) => {
  await onboard(page);
  await createClient(page, 'AX7');
  await schedule(page);
  // Mock before requests reach a service worker, even when WebKit controls the page.
  await page.evaluate(() => {
    const original = window.fetch.bind(window);
    const events: Array<{ key: string; start: string; end: string; etag: string }> = [];
    window.fetch = async (input, init) => {
      if (!String(input).includes('/api/calendar/sync')) return original(input, init);
      const data = JSON.parse(String(init?.body));
      const a = data.action;
      if (data.op === 'connect') return Response.json({ kind: 'connected', calendar: 'dedicated' });
      if (a.op === 'list') return Response.json({ kind: 'list', events, busy: [] });
      if (
        Object.keys(a).sort().join(',') !== 'clientCode,end,etag,key,op,start' ||
        a.clientCode !== 'AX7' ||
        events.length
      )
        throw Error('invalid outbound event');
      const event = { key: a.key, start: a.start, end: a.end, etag: '"version1"' };
      events.push(event);
      const result = Response.json({ kind: 'put', event });
      event.start = new Date(Date.parse(event.start) + 3600000).toISOString();
      event.end = new Date(Date.parse(event.end) + 3600000).toISOString();
      event.etag = '"version2"';
      document.body.dataset.pushed = a.clientCode;
      return result;
    };
  });
  await calendarTool(page, 'Sincronizare Google și Apple');
  await button(page, 'Apple').click();
  await field(page, 'Adresa contului Apple').fill('exemplu@example.test');
  await field(page, 'Parolă specifică aplicației').fill('aaaa-bbbb-cccc-dddd');
  await width(page);
  await capture(page, 'calendar');
  await button(page, 'Conectează iCloud').click();
  await expect(page.locator('body')).toHaveAttribute('data-pushed', 'AX7');
  await button(page, 'Sincronizează acum').click();
  await expect(page.getByRole('dialog')).toContainText('11:00');
  await width(page);
  await capture(page, 'review');
  await expect(page.locator('.tf-agenda-day').first()).toContainText('10:00');
  await button(page, 'Aplică ora propusă').click();
  await expect(page.locator('.tf-agenda-day').first()).toContainText('11:00');
});

test('Google connection returns through the isolated callback tab and stops on revoked access', async ({
  page,
}) => {
  await onboard(page);
  await page.getByRole('link', { name: 'Calendar', exact: true }).click();
  await page.evaluate(() => {
    const clientId = '123-test.apps.googleusercontent.com';
    const original = window.fetch.bind(window);
    const open = window.open.bind(window);
    let challenge = '';
    window.open = () => {
      const popup = open('about:blank', '_blank');
      if (!popup) return null;
      return {
        set opener(value: null) {
          popup.opener = value;
        },
        close: () => popup.close(),
        location: {
          replace: (target: string) => {
            const url = new URL(target);
            const p = url.searchParams;
            if (
              url.origin !== 'https://accounts.google.com' ||
              p.get('client_id') !== clientId ||
              p.get('scope') !== 'https://www.googleapis.com/auth/calendar.app.created' ||
              p.get('redirect_uri') !== location.origin + '/calendar/google' ||
              p.get('code_challenge_method') !== 'S256'
            )
              throw Error('OAuth');
            challenge = p.get('code_challenge') ?? '';
            popup.location.replace(
              '/calendar/google?state=' + p.get('state') + '&code=test-authorization',
            );
          },
        },
      } as unknown as Window;
    };
    window.fetch = async (input, init) => {
      if (String(input).includes('/api/calendar/config')) return Response.json({ clientId });
      if (!String(input).includes('/api/calendar/sync')) return original(input, init);
      const data = JSON.parse(String(init?.body));
      if (data.provider !== 'google') throw Error('provider');
      if (data.op === 'connect') {
        const digest = await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(data.verifier),
        );
        const proof = btoa(String.fromCharCode(...new Uint8Array(digest)))
          .replaceAll('+', '-')
          .replaceAll('/', '_')
          .replaceAll('=', '');
        if (proof !== challenge || data.code !== 'test-authorization') throw Error('proof');
        return Response.json({
          kind: 'connected',
          calendar: 'dedicated',
          refreshToken: 'test-refresh-token',
        });
      }
      if (data.refreshToken !== 'test-refresh-token' || data.action.op !== 'list')
        throw Error('grant');
      if (document.body.dataset.revoked) return Response.json({ kind: 'failure', reason: 'auth' });
      return Response.json({ kind: 'list', events: [], busy: [] });
    };
  });
  await calendarTool(page, 'Sincronizare Google și Apple');
  await button(page, 'Continuă cu Google').click();
  await expect(page.getByRole('dialog')).toContainText('Ultima sincronizare', { timeout: 15000 });
  await page.evaluate(() => {
    document.body.dataset.revoked = 'true';
  });
  await button(page, 'Sincronizează acum').click();
  await expect(page.getByRole('dialog')).toContainText('Acces suspendat');
  await expect(button(page, 'Sincronizează acum')).toHaveCount(0);
});
