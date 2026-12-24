import { test, expect } from '../fixtures/csp';
import { onboard, profile } from '../fixtures/flow';
import { readFile } from 'node:fs/promises';

test('public HTML, robots, social preview and sitemap work without JavaScript', async ({
  request,
  baseURL,
}) => {
  const xml = await (await request.get('/sitemap.xml')).text();
  const links = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => String(m[1]));
  expect(new Set(links).size).toBe(14);
  for (const slug of [
    'demo',
    'ajutor',
    'noutati',
    'stare-serviciu',
    'evidenta-plati-psihoterapie',
    'scale-clinice-phq-9-gad-7',
    'supervizare-psihoterapie',
  ]) {
    expect(links).toContain(baseURL + '/ghid/' + slug);
  }
  for (const link of links) {
    expect(link.startsWith(baseURL + '/')).toBeTruthy();
    const res = await request.get(link);
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).toContain('rel="canonical" href="' + link + '"');
    expect(html).toContain('<h1');
    expect(html).not.toContain('noindex');
    expect(html).not.toContain('terafolio.invalid');
    expect(
      JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)?.[1] ?? 'null'),
    ).toHaveProperty('@graph');
  }
  expect((await request.get('/preview.png')).headers()['content-type']).toContain('image/png');
  expect(await (await request.get('/llms.txt')).text()).toContain('/ghid/protocol-accpi');
  expect(await (await request.get('/robots.txt')).text()).toContain('OAI-SearchBot');
  for (const path of [
    '/setari/statistici',
    '/setari/conturi-online',
    '/autentificare',
    '/biblioteca/demo',
    '/protocoale/demo',
    '/api/analytics',
    '/api/analytics/live',
    '/api/admin/online-accounts',
  ]) {
    expect((await request.get(path)).headers()['x-robots-tag']).toContain('noindex');
  }
  for (const path of ['/ghid/absent', '/.vite/terafolio.json', '/cale-inexistenta']) {
    expect((await request.get(path)).status()).toBe(404);
  }
});
test('public navigation reports only the current screen and clears it on pagehide', async ({
  page,
}) => {
  const events: string[] = [];
  const pages: Array<string | null> = [];
  const accepted = new Set<string>();
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname;
    if (path === '/api/presence' || path === '/api/site-event') {
      expect(response.status()).toBe(204);
      accepted.add(path);
    }
  });
  page.on('request', (req) => {
    if (req.url().endsWith('/api/presence')) {
      expect(req.headers()['referer']).toBeFalsy();
      expect(req.headers()['x-terafolio-user']).toBeUndefined();
      const body = req.postDataJSON();
      expect(Object.keys(body).sort()).toEqual(['page', 'seq', 'tab']);
      expect(body.tab).toMatch(/^[a-f0-9-]{36}$/);
      pages.push(body.page);
    }
    if (req.url().endsWith('/api/site-event')) {
      events.push(req.postData() ?? '');
      expect(req.headers()['referer']).toBeFalsy();
      expect(req.headers()['x-terafolio-user']).toBeUndefined();
    }
  });
  await page.goto('/bun-venit?utm_source=private');
  await page.getByRole('link', { name: /Cum completezi/ }).click();
  await expect(page).toHaveTitle(/ACCPI de ședință/);
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
    'href',
    /ghid\/protocol-accpi$/,
  );
  await expect.poll(() => events).toContain('view_protocol');
  await expect.poll(() => pages.at(-1)).toBe('protocolGuide');
  expect(pages).toContain('a');
  await expect.poll(() => accepted.size).toBe(2);
  await page.getByRole('link', { name: 'Am deja cont' }).click();
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
  await expect(page.locator('link[rel=canonical]')).toHaveCount(0);
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);
  await expect.poll(() => events).toContain('flow_abd');
  await expect.poll(() => pages.at(-1)).toBe('d');
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await expect.poll(() => pages.at(-1)).toBeNull();
  const hiddenCount = pages.length;
  await page.evaluate(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
    await fetch('/api/healthz');
  });
  expect(pages).toHaveLength(hiddenCount);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow')));
  await expect.poll(() => pages.at(-1)).toBe('d');
  expect(events.join(',')).not.toContain('private');
});
test('privacy controls stop live updates and navigation metrics', async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true }),
  );
  const hits: string[] = [];
  page.on('request', (req) => {
    if (/\/api\/(site-event|presence)$/.test(req.url())) hits.push(req.url());
  });
  await page.goto('/bun-venit');
  await page.getByRole('link', { name: /Cum completezi/ }).click();
  await expect(page).toHaveTitle(/ACCPI de ședință/);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  expect(hits).toEqual([]);
});
test('the stats link is private and the owner can inspect paths and download a report', async ({
  page,
}, testInfo) => {
  const signedSignals: Array<string | null> = [];
  page.on('request', (request) => {
    if (!request.url().endsWith('/api/presence')) return;
    const body = request.postDataJSON();
    expect(Object.keys(body).sort()).toEqual(['page', 'seq', 'tab']);
    signedSignals.push(body.page);
  });
  const { email: ownerEmail } = await onboard(page);
  await expect.poll(() => signedSignals.at(-1)).toBe('i');
  await expect(page.locator('.tf-shell-banner')).toBeEmpty();
  await profile(page);
  await expect.poll(() => signedSignals.at(-1)).toBe('profile');
  await expect(page.getByRole('button', { name: 'Oprește raportarea', exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByRole('link', { name: 'Statistici Terafolio' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Conturi online' })).toHaveCount(0);
  // Simulate only the view. Owner authorization is tested separately against PostgreSQL.
  await page.route('**/api/auth/me', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), canViewAnalytics: true } });
  });
  await page.route('**/api/analytics', (route) =>
    route.fulfill({
      json: {
        today: '2026-12-21',
        olderFlows: { flow_ijk: 3 },
        accounts: { total: 42, verified: 39, secured: 31, day: 7, week: 21, month: 31 },
        days: Array.from({ length: 30 }, (_, i) => ({
          day: new Date(Date.UTC(2026, 11, 21 - i)).toISOString().slice(0, 10),
          metrics: {
            view_home: ((i * 17) % 53) + 12,
            view_calendar: 2,
            source_google: 10,
            source_chatgpt: 2,
            source_direct: 9,
            source_social: 5,
            source_perplexity: 1,
            source_github: 2,
            start_top: 4,
            registered: 2,
            verified: 1,
            flow_ijk: 2,
            flow_ijilo: 1,
            flow_ae: 1,
            flow_abh: 1,
            flow_hijikj: 1,
          },
        })).reverse(),
      },
    }),
  );
  let changed = false;
  const peer = 'Utilizator 2';
  const address = 'psihoterapeut.cu.adresa.foarte.lunga.pentru.telefon@example.test';
  const pending = 'inscriere.fara.confirmare@example.test';
  await page.route('**/api/admin/registered-accounts', (route) => {
    const request = route.request();
    expect(request.method()).toBe('POST');
    expect(request.headers()['x-terafolio-user']).toBeTruthy();
    const { query, page: current, sort } = request.postDataJSON();
    const createdAt = '2026-06-02T22:15:00.000Z';
    const lastSeenAt = '2026-12-20T23:04:00.000Z';
    const rows = [
      {
        email: pending,
        createdAt,
        lastSeenAt: null,
        emailVerified: false,
        loginCount: 0,
        visibleSeconds: 0,
      },
      {
        email: address,
        createdAt,
        lastSeenAt,
        emailVerified: true,
        loginCount: 17,
        visibleSeconds: 97265,
      },
      ...Array.from({ length: 9 }, (_, i) => ({
        email: 'cabinet' + i + '@example.test',
        createdAt,
        lastSeenAt,
        emailVerified: true,
        loginCount: 100 - i,
        visibleSeconds: i,
      })),
    ].filter((r) => r.email.includes(query.toLowerCase()));
    if (sort === 'active') rows.sort((a, b) => Number(!!b.lastSeenAt) - Number(!!a.lastSeenAt));
    if (sort === 'logins') rows.sort((a, b) => b.loginCount - a.loginCount);
    if (sort === 'duration') rows.sort((a, b) => b.visibleSeconds - a.visibleSeconds);
    return route.fulfill({
      json: {
        accounts: rows.slice((current - 1) * 10, current * 10),
        total: rows.length,
        timingSince: '2026-12-21',
        page: current,
      },
    });
  });
  await page.route('**/api/admin/online-accounts', (route) =>
    route.fulfill({
      json: {
        accounts: [
          { email: ownerEmail, sessions: 1 },
          ...(changed ? [] : [{ email: address, sessions: 2 }]),
        ],
      },
    }),
  );
  const screen = (page: string, currentSeconds: number | null, totalSeconds = currentSeconds) => ({
    page,
    currentSeconds,
    totalSeconds,
  });
  await page.route('**/api/analytics/live', (route) =>
    route.fulfill({
      json: {
        online: [
          {
            kind: 'self',
            number: 1,
            pages: ['analytics'],
            durations: [screen('analytics', 12)],
          },
          {
            kind: 'account',
            number: 2,
            pages: changed ? ['k'] : ['i', 'l'],
            durations: changed
              ? [screen('k', 3), screen('i', null, 3712), screen('l', null, 65)]
              : [screen('i', 47, 3710), screen('l', 61)],
          },
          ...(changed
            ? []
            : [
                {
                  kind: 'guest',
                  number: 3,
                  pages: ['protocolGuide'],
                  durations: [screen('protocolGuide', 7)],
                },
              ]),
        ],
      },
    }),
  );
  await page.context().setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.getByRole('link', { name: 'Statistici Terafolio' }).click();
  await expect(page).toHaveURL(/setari\/statistici$/);
  await expect(page.getByRole('heading', { name: 'Surse de trafic' })).toBeVisible();
  const live = page.locator('.stats-live');
  const accounts = page.locator('.stats-live + .stats-accounts');
  const accountHeader = accounts.locator(':scope > summary');
  await expect(accountHeader).toContainText('Conturi online');
  await expect(accountHeader).toContainText('3 sesiuni active');
  await expect(accounts.getByRole('listitem')).toHaveCount(2);
  await expect(accounts.getByText(address, { exact: true })).toBeVisible();
  await expect(accounts.getByText(ownerEmail, { exact: true })).toBeVisible();
  const registered = page.locator('.stats-accounts + .stats-registered');
  await expect(registered.locator('summary')).toContainText('11 conturi');
  await expect(registered.getByRole('listitem')).toHaveCount(10);
  const dates = registered.getByRole('listitem').filter({ hasText: address });
  await expect(dates.locator('time')).toHaveText([
    '03.06.2026, 01:15',
    '21.12.2026, 01:04',
    '27:01:05',
  ]);
  await expect(dates.getByText('Confirmat', { exact: true })).toBeVisible();
  await expect(dates.getByText('17', { exact: true })).toBeVisible();
  await expect(registered.getByText('Neconfirmat', { exact: true })).toBeVisible();
  await expect(registered.locator('footer')).toContainText('21.12.2026');
  await expect(registered.getByRole('listitem').filter({ hasText: pending })).toContainText(
    'Fără date',
  );
  expect(await registered.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  await expect(registered.locator('.live-user, .live-screen')).toHaveCount(0);
  await expect(accounts.getByText('Tu', { exact: true })).toBeVisible();
  await expect(accounts.locator('time, .live-user, .live-screen')).toHaveCount(0);
  expect(await accounts.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  const counts = live.locator(':scope > summary');
  await expect(counts).toContainText('2 conturi · 1 filă publică');
  await expect(live.getByRole('listitem')).toHaveCount(3);
  const row = live.getByRole('listitem').filter({ hasText: peer });
  await expect(row.getByText(peer)).toBeVisible();
  await expect(live).not.toContainText('@');
  await expect(row.locator('.live-current')).toContainText('Bibliotecă');
  await expect(row.locator('.live-current')).toContainText('Calendar');
  await expect(live.locator('.live-current').getByText('Ghid ACCPI')).toBeVisible();
  await expect(live.getByText('Tu', { exact: true })).toBeVisible();
  if (process.env.TERAFOLIO_ANALYTICS_PREVIEW)
    await page.screenshot({ path: '../../.data/inline-' + testInfo.project.name + '.png' });
  await accountHeader.click();
  await expect(accounts.getByRole('list')).toBeHidden();
  await expect(live.getByRole('list')).toBeVisible();
  await accountHeader.click();
  await row.locator('summary').click();
  await expect(row.locator('dd').first()).toHaveText(/^01:01:5\d$/);
  expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  await expect(page.getByRole('button', { name: /Din asistenți AI/ })).toContainText('90');
  await page.getByRole('button', { name: '7 zile' }).click();
  await expect(page.getByRole('button', { name: /Din asistenți AI/ })).toContainText('21');
  if (process.env.TERAFOLIO_ANALYTICS_PREVIEW)
    await page.screenshot({ path: '../../.data/panel-' + testInfo.project.name + '.png' });
  changed = true;
  await expect(row.locator('.live-current').getByText('Protocol', { exact: true })).toBeVisible();
  await expect(row.locator('.live-totals')).toBeVisible();
  await expect(row.locator('dd').last()).toHaveText('01:05');
  const timer = row.locator('.live-current time');
  const before = await timer.innerText();
  await expect(timer).not.toHaveText(before);
  await expect(row.locator('dd').last()).toHaveText('01:05');
  await expect(counts).toContainText('2 conturi · 0 file publice');
  await expect(live.getByRole('listitem')).toHaveCount(2);
  await expect(accounts.getByRole('listitem')).toHaveCount(1);
  await expect(accounts.getByText(address)).toHaveCount(0);
  await counts.click();
  await expect(live.getByRole('list')).toBeHidden();
  await expect(accounts.getByText(ownerEmail, { exact: true })).toBeVisible();
  await registered.scrollIntoViewIfNeeded();
  if (process.env.TERAFOLIO_ANALYTICS_PREVIEW)
    await registered.screenshot({
      path: '../../.data/registered-' + testInfo.project.name + '.png',
    });
  await registered.getByRole('button', { name: 'Pagina următoare' }).click();
  await expect(registered.getByText('cabinet8@example.test')).toBeVisible();
  await expect(registered.getByRole('button', { name: 'Pagina următoare' })).toBeDisabled();
  await registered.getByRole('combobox').selectOption('active');
  await expect(registered.getByRole('listitem').first()).toContainText(address);
  await registered.getByRole('combobox').selectOption('logins');
  await expect(registered.getByRole('listitem').first()).toContainText('cabinet0@example.test');
  await registered.getByRole('combobox').selectOption('duration');
  await expect(registered.getByRole('listitem').first()).toContainText(address);
  const search = registered.getByRole('searchbox');
  await search.fill('fara.confirmare');
  await expect(registered.getByRole('listitem')).toHaveCount(1);
  await expect(registered.getByText(pending)).toBeVisible();
  await search.fill('inexistent');
  await expect(registered.getByText('Niciun cont nu corespunde căutării.')).toBeVisible();
  await search.clear();
  await expect(registered.getByRole('listitem')).toHaveCount(10);
  await registered.locator('summary').click();
  await expect(registered.getByRole('list')).toBeHidden();
  await expect(accounts.getByText(ownerEmail, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Trasee' }).click();
  await expect(page.getByRole('heading', { name: 'Ordinea ecranelor' })).toBeVisible();
  await page.locator('.stats-paths select').selectOption('k');
  await expect(page.locator('.stats-paths li')).toHaveCount(2);
  if (process.env.TERAFOLIO_ANALYTICS_PREVIEW)
    await page.screenshot({
      path: '../../.data/paths-' + testInfo.project.name + '.png',
      fullPage: true,
    });
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV trasee' }).click();
  const csv = await downloaded;
  expect(csv.suggestedFilename()).toContain('7-zile');
  expect(await readFile(await csv.path(), 'utf8')).not.toContain('@');
  await page.getByRole('button', { name: 'Toată perioada' }).click();
  await expect(page.getByRole('button', { name: /Din asistenți AI/ })).toContainText('90');
  await expect(page.locator('.stats-paths li').first()).toContainText('63×');
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBeTruthy();
  for (const tab of ['Conturi', 'Interes', 'Serviciu', 'Trafic']) {
    await page.getByRole('button', { name: tab, exact: true }).click();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBeTruthy();
  }
});
test('the owner can search connected accounts without joining emails to activity', async ({
  page,
}, testInfo) => {
  const { email } = await onboard(page);
  await profile(page);
  const peer = 'psihoterapeut.cu.adresa.foarte.lunga.pentru.telefon@example.test';
  let connected = true;
  await page.route('**/api/auth/me', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), canViewAnalytics: true } });
  });
  await page.route('**/api/admin/online-accounts', (route) => {
    expect(route.request().headers()['x-terafolio-user']).toBeTruthy();
    return route.fulfill({
      json: {
        accounts: [
          { email, sessions: 1 },
          ...Array.from({ length: 6 }, (_, i) => ({
            email: 'cabinet' + (i + 1) + '@example.test',
            sessions: 1,
          })),
          ...(connected ? [{ email: peer, sessions: 2 }] : []),
        ],
      },
    });
  });
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.getByRole('link', { name: 'Conturi online' }).click();
  await expect(page).toHaveURL(/setari\/conturi-online$/);
  const list = page.locator('.connected-list');
  await expect(list.getByRole('listitem')).toHaveCount(8);
  await expect(list.getByText('9 sesiuni active')).toBeVisible();
  await expect(list.getByText('Tu', { exact: true })).toBeVisible();
  await expect(list.getByText(email, { exact: true })).toBeVisible();
  await expect(page.locator('.stats-live')).toHaveCount(0);
  expect(await list.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  if (process.env.TERAFOLIO_ANALYTICS_PREVIEW)
    await page.screenshot({
      path: '../../.data/accounts-' + testInfo.project.name + '.png',
      fullPage: true,
    });
  const search = list.getByRole('searchbox');
  await search.fill('PSIHOTERAPEUT');
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list.getByText(peer)).toBeVisible();
  await expect(list.getByText('2 sesiuni', { exact: true })).toBeVisible();
  connected = false;
  await expect(list.getByText('Niciun email nu corespunde căutării.')).toBeVisible();
  await search.clear();
  await expect(list.getByRole('listitem')).toHaveCount(7);
  await page.context().setOffline(true);
  await expect(page.getByText('Conexiune întreruptă. Reîncercăm automat…')).toBeVisible();
  await expect(list).toHaveCount(0);
  await page.context().setOffline(false);
  await expect(page.locator('.connected-list').getByRole('listitem')).toHaveCount(7);
  await page.getByRole('link', { name: 'Profil', exact: true }).click();
  await expect(page.locator('.connected-accounts')).toHaveCount(0);
});
