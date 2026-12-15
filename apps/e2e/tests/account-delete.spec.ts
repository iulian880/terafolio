import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/csp';
import {
  button,
  createClient,
  digits,
  field,
  login,
  onboard,
  pin,
  submit,
  signInOnNewDevice,
} from '../fixtures/flow';
import { totpFresh } from '../fixtures/totp';

/** Total rows across every object store of the local database (0 when it was never created). */
function localRows(page: Page) {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('dosare-clienti');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const names = Array.from(db.objectStoreNames);
          if (names.length === 0) {
            db.close();
            resolve(0);
            return;
          }
          const tx = db.transaction(names);
          let total = 0;
          for (const name of names) {
            const count = tx.objectStore(name).count();
            count.onsuccess = () => (total += count.result);
          }
          tx.oncomplete = () => {
            db.close();
            resolve(total);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
}

async function securitySettings(page: Page) {
  await page.getByRole('link', { name: 'Setări', exact: true }).click();
  await page
    .getByRole('link', { name: /^Securitate/ })
    .first()
    .click();
}

test('revoking a session signs the other device out, and deleting the account wipes it', async ({
  page: a,
  browser,
  csp,
}, info) => {
  test.setTimeout(150000);
  const account = await onboard(a);
  await createClient(a, 'DL07');

  const deviceB = await browser.newContext({
    baseURL: info.project.use.baseURL,
    viewport: a.viewportSize(),
  });
  const b = await deviceB.newPage();
  await csp(b);
  try {
    await signInOnNewDevice(b);
    await login(b, account.email, account.password);
    await digits(b, await totpFresh(account.totpSecret));
    await submit(b);
    await pin(b);

    await securitySettings(a);
    const revoke = a.getByRole('button', { name: /^Revocă sesiunea/ });
    await expect(revoke).toHaveCount(1);
    await revoke.click();
    await a.getByRole('dialog').getByRole('button', { name: 'Revocă', exact: true }).click();
    await expect(a.getByText('Sesiunea a fost revocată.')).toBeVisible();
    await expect(revoke).toHaveCount(0);

    // The revoked device learns it on its next request.
    await securitySettings(b);
    await expect(b).toHaveURL(/autentificare$/, { timeout: 20000 });
  } finally {
    await deviceB.close();
  }

  await a.getByRole('link', { name: 'Setări', exact: true }).click();
  await a
    .getByRole('link', { name: /^(Cont|Ștergerea contului)/ })
    .first()
    .click();
  const remove = button(a, 'Șterge definitiv contul');
  await field(a, 'Parola contului').fill(account.password);
  await field(a, 'Confirmare').fill('STERGE');
  await expect(remove).toBeDisabled();
  await field(a, 'Confirmare').fill('sterg');
  await remove.click();
  await expect(a).toHaveURL(/bun-venit$/, { timeout: 20000 });
  await expect.poll(() => localRows(a)).toBe(0);

  await a.getByRole('link', { name: 'Am deja cont' }).first().click();
  await login(a, account.email, account.password);
  await expect(a.getByRole('alert')).toBeVisible();
  await expect(a).toHaveURL(/autentificare$/);
});

test('deleting the account wipes a second device that is open at the same time', async ({
  page: a,
  browser,
  csp,
}, info) => {
  test.setTimeout(150000);
  const account = await onboard(a);
  await createClient(a, 'DL08');

  const deviceB = await browser.newContext({
    baseURL: info.project.use.baseURL,
    viewport: a.viewportSize(),
  });
  const b = await deviceB.newPage();
  await csp(b);
  try {
    await signInOnNewDevice(b);
    await login(b, account.email, account.password);
    await digits(b, await totpFresh(account.totpSecret));
    await submit(b);
    await pin(b);
    await expect(b.getByText('DL08').first()).toBeVisible({ timeout: 20000 });
    expect(await localRows(b)).toBeGreaterThan(0);

    await a.getByRole('link', { name: 'Setări', exact: true }).click();
    await a
      .getByRole('link', { name: /^(Cont|Ștergerea contului)/ })
      .first()
      .click();
    await field(a, 'Parola contului').fill(account.password);
    await field(a, 'Confirmare').fill('ȘTERG');
    await button(a, 'Șterge definitiv contul').click();
    await expect(a).toHaveURL(/bun-venit$/, { timeout: 20000 });

    // Device B is left alone: it must notice by itself, without a reload or a click.
    await expect(b).toHaveURL(/bun-venit$/, { timeout: 20000 });
    await expect.poll(() => localRows(b), { timeout: 10000 }).toBe(0);
  } finally {
    await deviceB.close();
  }
});
