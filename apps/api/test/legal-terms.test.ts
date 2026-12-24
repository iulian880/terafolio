import { LEGAL_VERSION, MeResponse, type RegisterBody } from '@terafolio/shared';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { users } from '../src/db/schema.js';
import { fakeAccount } from './helpers/fixtures.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

describe('Legal documents: acceptance at sign-up and after an update', () => {
  const apps: TestApp[] = [];

  async function makeApp(): Promise<TestApp> {
    const t = await createTestApp();
    apps.push(t);
    return t;
  }

  async function me(t: TestApp): Promise<MeResponse> {
    return MeResponse.parse(await (await t.get('/api/auth/me')).json());
  }

  afterEach(async () => {
    while (apps.length > 0) await apps.pop()?.close();
  });

  it('records the accepted version and the time when the account is created', async () => {
    const t = await makeApp();
    const body = fakeAccount('legal@example.com');
    expect((await t.post('/api/auth/register', body)).status).toBe(201);

    expect((await me(t)).termsVersion).toBe(LEGAL_VERSION);
    const [row] = await t.db
      .select({ version: users.termsVersion, at: users.termsAcceptedAt })
      .from(users)
      .where(eq(users.id, body.userId));
    expect(row?.version).toBe(LEGAL_VERSION);
    expect(row?.at).toBeInstanceOf(Date);
  });

  it('refuses an account that did not accept the documents in force', async () => {
    const t = await makeApp();
    const withoutTerms: Partial<RegisterBody> = fakeAccount('none@example.com');
    delete withoutTerms.termsVersion;
    expect((await t.post('/api/auth/register', withoutTerms)).status).toBe(400);

    const outdated = await t.post(
      '/api/auth/register',
      fakeAccount('old@example.com', { termsVersion: '2000-01-01' }),
    );
    expect(outdated.status).toBe(409);
    expect(await outdated.json()).toMatchObject({ error: 'terms_outdated' });
  });

  it('records the acceptance of updated documents for an existing account', async () => {
    const t = await makeApp();
    const body = fakeAccount('update@example.com');
    await t.post('/api/auth/register', body);
    await t.db
      .update(users)
      .set({ termsVersion: '2000-01-01', termsAcceptedAt: new Date(0) })
      .where(eq(users.id, body.userId));
    expect((await me(t)).termsVersion).toBe('2000-01-01');

    const other = await t.post('/api/auth/terms', { version: '2000-01-02' });
    expect(other.status).toBe(409);
    expect(await other.json()).toMatchObject({ error: 'terms_outdated' });

    expect((await t.post('/api/auth/terms', { version: LEGAL_VERSION })).status).toBe(204);
    expect((await me(t)).termsVersion).toBe(LEGAL_VERSION);
    const [row] = await t.db
      .select({ at: users.termsAcceptedAt })
      .from(users)
      .where(eq(users.id, body.userId));
    expect(row?.at?.getTime()).toBeGreaterThan(0);
  });

  it('takes the acceptance of updated documents only from a signed-in account', async () => {
    const t = await makeApp();
    expect((await t.post('/api/auth/terms', { version: LEGAL_VERSION })).status).toBe(401);
  });
});
