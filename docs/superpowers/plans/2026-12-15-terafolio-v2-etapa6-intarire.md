# Terafolio v2 — Etapa 6 (Întărire înainte de date reale) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Închide constatările minore amânate din Etapa 5 (`docs/SECURITY-NOTES.md` §8 și ledger-ul Etapei 5), ca aplicația să fie pregătită pentru primele conturi reale.

**Architecture:**
- **`@terafolio/api`:** cheile de limitare legate de email devin `hmac(serverHmacSecret, email)`; emailul nu mai apare în clar în `rate_limits`.
- **`@terafolio/web`:**
  - clientul API trimite `X-Terafolio-User` și pe rutele de sesiuni, jurnal și cont;
  - `accountDeleted()` rulează o singură dată, chiar dacă evenimentul vine de două ori;
  - `lastBackupAt` devine câmp sincronizat al profilului (§8 din specificație), nu valoare locală;
  - backup: id-uri UUID validate, indicator de putere pentru parola de backup, faza „se criptează” în progres.
- **Infrastructură:** rețea Docker internă pentru Postgres/migrare/API; logurile Caddy maschează IP-ul (/24, /48) și nu păstrează `Referer`/`Origin`.

**Tech Stack:** Hono, Drizzle/Postgres 17, Zod 3, React 19 + React Aria, Dexie, Playwright, Docker Compose, Caddy 2.

**Spec:** `docs/superpowers/specs/2026-12-13-terafolio-v2-design.md`. Relevante:
- §8 (profil: `lastBackupAt`);
- §10.9 (backup și banner la peste 30 de zile);
- §13 (securitate, IP trunchiat, loguri fără date sensibile).

Constatările sursă: `docs/SECURITY-NOTES.md` §8 („Constatări minore, amânate” M-1…M-6 și „Minorele rămase”).

**Decizii luate la planificare (Rulings):**
- **M-2 (înregistrarea arată dacă emailul are cont) rămâne compromis asumat.** `POST /auth/register` creează imediat sesiunea de onboarding și cere codul de verificare. Un răspuns fals de succes ar cere o sesiune pentru un cont inexistent și un tabel de înregistrări în așteptare, adică un redesign al onboarding-ului. Limita per IP rămâne. Cost dacă e greșit: un atacator poate verifica, lent, dacă o adresă are cont.
- **Dispozitivul cu sesiunea deja purjată de pe server** nu află de ștergerea contului. Datele lui locale rămân criptate cu cheia derivată din parolă, iar contul nu mai poate fi deblocat. Se documentează, nu se schimbă (ar cere păstrarea pe server a unui identificator al contului șters). Cost dacă e greșit: un dispozitiv vechi păstrează date criptate până la ștergerea manuală a datelor site-ului.

**Branch:** `feat/etapa6-intarire`, creat din `main`.

## Global Constraints

- Interfața e strict în română, cu `ș ț Ș Ț` (virgulă dedesubt). Garda: `node scripts/check-diacritics.mjs`. În sursă, la nevoie, `ș`/`ț`.
- Zero-knowledge: serverul nu primește niciodată text clar, parola de backup sau DEK-ul.
- Nicio dată clinică, niciun secret, cod, token sau email în clar în loguri, chei de limitare sau URL.
- CSP exact `EXACT_CSP`, fără relaxare: fără `style=` inline, fără `<style>` injectat, fără scripturi inline.
- Fără `alert`/`confirm`/`prompt` nativ.
- WCAG 2.2 AA: ținte de cel puțin 44 px pe mobil, fără overflow orizontal; informația nu se transmite doar prin culoare.
- Comenzi: `pnpm verify`, `pnpm build`, `pnpm -F @terafolio/e2e test`. Folosește `pnpm exec`, nu `npx`. Rulează `prettier --write` doar pe fișierele task-ului.

## Review Focus

1. **Două taburi, conturi diferite:** tabul vechi al contului A nu poate lista sau revoca sesiunile contului B autentificat apoi în alt tab; primește 401 și se blochează. Test în Task 2.
2. **`lastBackupAt` și importul unui backup vechi:** după „Înlocuiește tot” cu un backup mai vechi, data ultimului backup nu coboară sub valoarea curentă. Test în Task 3.
3. **Export pe A, banner pe B:** după exportul de pe A și sincronizare, bannerul nu mai apare pe B. Test (unitar, pe store) în Task 3.
4. **Fișier de backup cu id-uri care nu sunt UUID:** importul îl respinge ca `backup_invalid` înainte de orice scriere. Test în Task 4.
5. **Rețeaua internă Docker:** API-ul ajunge la Postgres și la SMTP; Postgres nu are ieșire în afară. Verificare reală în Task 5.

---

### Task 1: API — chei de limitare fără email în clar (M-1)

**Files:**
- Modify: `apps/api/src/security/rate-limit.ts` (helper nou), `apps/api/src/auth/login.ts`, `apps/api/src/auth/recovery.ts`, `apps/api/src/auth/totp-lost.ts`
- Test: `apps/api/test/rate-limit-keys.test.ts` (nou)

**Interfaces:**
- Produces: `emailRateKey(secret: Uint8Array, prefix: string, email: string): string` → `` `${prefix}:${hmac(secret, `rl-email|${email}`)}` `` codat base64url (sau hex, după ce întoarce `hmac`). Emailul primit e deja normalizat.

- [ ] **Step 1: Scrie testul care pică** `rate-limit-keys.test.ts`, cu aplicația de test existentă:
  - un login eșuat pentru `ana@example.com`, o cerere de recuperare (`recovery-req`, `recovery-start-email`) și o cerere „2FA pierdut” pentru aceeași adresă;
  - apoi `SELECT key FROM rate_limits`: niciun rând nu conține `ana@example.com` sau `example.com`;
  - limita per email încă funcționează: după `LOGIN_EMAIL_FAIL_LIMIT` eșecuri, încă un login pentru aceeași adresă primește `429`.
- [ ] **Step 2:** `pnpm -F @terafolio/api test -- rate-limit-keys`. Așteptat: FAIL (cheile conțin emailul).
- [ ] **Step 3:** Implementează `emailRateKey` și înlocuiește toate cele 6 chei `` `…:${email}` `` (login-fail, recovery-req, recovery-start-email, recovery-complete-email, totp-lost-req, totp-lost-confirm-email). Citirea directă din `login.ts` (rândul `rateLimits` după `key`) folosește aceeași cheie.
- [ ] **Step 4:** `pnpm -F @terafolio/api test`. Așteptat: PASS, inclusiv testele existente de login/recuperare/2FA pierdut.
- [ ] **Step 5:** Commit `fix(securitate): cheile de limitare nu mai conțin emailul în clar`.

---

### Task 2: Web — `X-Terafolio-User` pe rutele de cont și o singură ștergere locală

**Files:**
- Modify: `apps/web/src/api/client.ts` (regex-ul de rute cu `X-Terafolio-User`), `apps/web/src/features/auth/auth-state.ts` (`accountDeleted`), `apps/web/src/features/auth/AuthGate.tsx`
- Test: `apps/web/src/api/client.test.ts`, `apps/web/src/features/auth/auth.test.tsx` (sau testul existent al `auth-state`)

**Interfaces:**
- Produces: `accountDeleted(): Promise<boolean>` — `true` doar pentru apelul care a făcut ștergerea; apelurile concurente primesc aceeași promisiune de lucru și întorc `false`. După terminare, un apel nou poate rula din nou.

- [ ] **Step 1: Scrie testele care pică**
  - `client.test.ts`: cu un proprietar setat (`scope()` = `'u-a'`), cererile către `/auth/sessions`, `/auth/sessions/x/revoke`, `/auth/sessions/revoke-others`, `/audit` și `DELETE /account` trimit `X-Terafolio-User: u-a`.
  - testul auth: două apeluri `accountDeleted()` în paralel → `wipeLocal` rulează o dată; rezultatele sunt `[true, false]`; `AuthGate` arată toast-ul „cont șters” o singură dată la două evenimente `tf-account-deleted` consecutive.
- [ ] **Step 2:** `pnpm -F @terafolio/web test -- client auth`. Așteptat: FAIL.
- [ ] **Step 3:** Extinde regex-ul cu `auth\/sessions`, `audit` și `account` (ancorat, ca `/accounting` să nu se potrivească). Implementează garda din `accountDeleted` cu o promisiune la nivel de modul. `AuthGate` arată toast-ul doar când rezultatul e `true`.
- [ ] **Step 4:** `pnpm -F @terafolio/web test`. Așteptat: PASS.
- [ ] **Step 5:** Commit `fix(web): X-Terafolio-User pe rutele de cont și o singură ștergere locală la cont șters`.

---

### Task 3: `lastBackupAt` sincronizat în profil

**Files:**
- Modify: `packages/shared/src/domain/profile.ts`, `apps/web/src/local/backup.ts` (`markBackupSaved`, `getLastBackupAt`, importul profilului), `apps/web/src/features/settings/BackupBanner.tsx`, `apps/web/src/features/settings/BackupScreen.tsx`
- Test: `packages/shared/test/` (testul existent al profilului sau `account-backup.test.ts`), `apps/web/src/local/backup.test.ts`, testul bannerului (`backup-banner.test.tsx` sau cel existent)

**Interfaces:**
- Produces:
  - `ProfileDataSchema.lastBackupAt: z.string().datetime().nullable().optional()`.
  - `markBackupSaved(): Promise<void>` scrie `useEntities.getState().put('profile', PROFILE_ID, { lastBackupAt: <ISO acum> })` (se sincronizează ca orice câmp de profil).
  - `getLastBackupAt(): Promise<string | undefined>` întoarce cea mai recentă dintre valoarea din profil și vechea valoare locală `meta.lastBackupAt` (compatibilitate cu dispozitivele din Etapa 5).
  - `useLastBackupAt(): string | undefined` (hook) pentru banner și ecran, reactiv la schimbările profilului.

- [ ] **Step 1: Scrie testele care pică**
  - shared: profilul acceptă `lastBackupAt` ISO și `null`; respinge `'ieri'`.
  - `backup.test.ts`:
    - după `markBackupSaved()`, înregistrarea de profil din `useEntities` are `lastBackupAt` și un `fields.lastBackupAt` (HLC), deci intră în sincronizare;
    - o înregistrare de profil primită (simulând sincronizarea de pe A) cu `lastBackupAt` recent face `getLastBackupAt()` să o întoarcă;
    - „Înlocuiește tot” cu un backup al cărui profil are `lastBackupAt` mai vechi păstrează valoarea curentă mai nouă; cu una mai nouă, o preia.
  - banner: cu un profil care are `lastBackupAt` de azi, bannerul nu apare; după actualizarea profilului în store dintr-o valoare veche într-una nouă, bannerul dispare fără remontare.
- [ ] **Step 2:** `pnpm -F @terafolio/shared test && pnpm -F @terafolio/web test -- backup`. Așteptat: FAIL.
- [ ] **Step 3:** Implementează. Importul profilului calculează `lastBackupAt = max(curent, importat)` pe toate ramurile (merge și replace).
- [ ] **Step 4:** `pnpm -F @terafolio/shared test && pnpm -F @terafolio/web test`. Așteptat: PASS.
- [ ] **Step 5:** Commit `feat(backup): data ultimului backup se sincronizează între dispozitive prin profil`.

---

### Task 4: Backup — id-uri UUID, parola de backup, progres la criptare, eșec în mijlocul exportului

**Files:**
- Modify: `packages/shared/src/domain/backup.ts`, `apps/web/src/local/backup.ts`, `apps/web/src/features/settings/BackupScreen.tsx`, `apps/web/src/text/ro.ts`, eventual `apps/web/src/styles/workspace.css`
- Create: `apps/web/src/features/settings/backup-password.ts`
- Test: `packages/shared/test/account-backup.test.ts`, `apps/web/src/local/backup.test.ts`, `apps/web/src/features/settings/backup-password.test.ts`, `apps/web/src/features/settings/backup-screen.test.tsx`

**Interfaces:**
- Produces:
  - `BackupPayloadSchema.records[].id: z.string().uuid()` (doar în schema backup-ului; schema generică a înregistrărilor rămâne neschimbată). `PROFILE_ID` trece validarea.
  - `type BackupProgress = (done: number, total: number, phase?: 'encrypting') => void`; exportul cheamă `onProgress(total - 1, total, 'encrypting')` înainte de KDF.
  - `backupPasswordStrength(pw: string): 'slaba' | 'acceptabila' | 'buna'`: sub 10 caractere → `slaba`; 10–15 caractere cu cel mult două tipuri de caractere (litere mici, mari, cifre, simboluri/spații) → `acceptabila`; altfel, de la 16 caractere sau 10+ cu trei tipuri → `buna`. Minimul de 10 rămâne.
- Text nou în `t.backup` (formulare finală de constructor, în ton cu restul):
  - nivelurile: „Parolă slabă”, „Parolă acceptabilă”, „Parolă bună”;
  - indiciu permanent: „Folosește o frază lungă, diferită de parola contului. Fără ea, backup-ul nu se poate deschide.”;
  - faza: „Se criptează backup-ul…”; la import, înainte de `readBackup`: „Se verifică parola și fișierul…”.

- [ ] **Step 1: Scrie testele care pică**
  - shared: `BackupPayloadSchema` respinge o înregistrare cu `id: 'abc'`; acceptă `PROFILE_ID`.
  - `backup.test.ts`:
    - `readBackup` pe un fișier valid criptat, dar cu un `id` non-UUID → `backup_invalid`, iar snapshotul local e neschimbat;
    - export cu trei documente, al doilea eșuează la `downloadEncryptedBlob` → `backup_document_unavailable`, nu se întoarce niciun Blob, iar al treilea document nu se mai descarcă;
    - progresul primește `(total - 1, total, 'encrypting')` înainte de `(total, total)`.
  - `backup-password.test.ts`: `'scurta'` → `slaba`; `'parolacuzece'` → `acceptabila`; `'Cal-Verde-Pe-Deal-7'` → `buna`; `'aaaaaaaaaaaaaaaa'` (16) → `buna`.
  - `backup-screen.test.tsx`: indicatorul are text (nu doar culoare) și e legat de câmpul parolei prin `aria-describedby`; faza „Se criptează backup-ul…” apare în regiunea de progres (`aria-live`).
- [ ] **Step 2:** `pnpm -F @terafolio/shared test && pnpm -F @terafolio/web test -- backup`. Așteptat: FAIL.
- [ ] **Step 3:** Implementează. Indicatorul folosește clasele existente de text/ton (fără `style=` inline).
- [ ] **Step 4:** `pnpm verify`. Așteptat: PASS.
- [ ] **Step 5:** Commit `feat(backup): validare UUID, indicator pentru parola de backup și progres la criptare`.

---

### Task 5: Producție — rețea internă și loguri Caddy fără IP complet (M-3, M-4)

**Files:**
- Modify: `docker-compose.prod.yml`, `deploy/Caddyfile`, `docs/SECURITY-CHECKLIST.md`, README (secțiunea Docker/producție, doar dacă descrie rețeaua)

**Interfaces:**
- Rețele: `backend` cu `internal: true` (postgres, migrate, api) și `edge` (api, caddy). API-ul are ieșire prin `edge` (SMTP).
- Caddy, în `format filter`:
  - `request>remote_ip ip_mask 24 48`, `request>client_ip ip_mask 24 48`;
  - `request>headers>Referer delete`, `request>headers>Origin delete`, `request>headers>X-Forwarded-For delete`, `request>headers>X-Real-Ip delete`.

- [ ] **Step 1:** Verifică întâi starea actuală (RED): `docker compose -f docker-compose.prod.yml --env-file <prod.env de test> config` arată o singură rețea `default`. Așteptat: nicio rețea `internal`.
- [ ] **Step 2:** Implementează rețelele și filtrele.
- [ ] **Step 3: Verificare reală** (stack-ul de producție local, cu override-urile din scratchpad dacă montările din D: tot nu sunt partajate):
  - `caddy adapt` pe Caddyfile cu `TERAFOLIO_DOMAIN=localhost` reușește;
  - `node scripts/smoke-docker.mjs https://localhost` → OK;
  - din containerul `postgres`, o conexiune spre exterior (`wget -T 5 https://example.com`) eșuează; din `api`, `postgres:5432` e accesibil (smoke-ul trece) și rezolvarea DNS externă funcționează;
  - o linie din logul Caddy are `remote_ip`/`client_ip` cu ultimul octet `0` și nu conține `Referer`/`Origin`.
  - Oprire cu `down -v` la final.
- [ ] **Step 4:** Actualizează `SECURITY-CHECKLIST.md` (rețeaua internă, IP mascat în loguri).
- [ ] **Step 5:** Commit `chore(prod): rețea internă pentru Postgres și loguri Caddy cu IP mascat`.

---

### Task 6: E2E pe al doilea dispozitiv la ștergerea contului, verificare finală și documentație

**Files:**
- Modify: `apps/e2e/tests/account-delete.spec.ts`, `docs/SECURITY-NOTES.md` (§9 nou), README (dacă e cazul)

- [ ] **Step 1: Scrie testul E2E** în `account-delete.spec.ts`: contextele A și B, același cont, ambele deblocate în spațiul de lucru cu un dosar sincronizat. A șterge contul. B ajunge la `/autentificare` fără reîncărcare manuală (în cel mult 20 s), iar `localRows()` pe B dă 0 în toate store-urile.
  - Dacă B nu observă singur ștergerea (fluxul SSE e închis, dar nu se mai face nicio cerere), ruling: se reface conexiunea SSE / se face o cerere `/auth/me` la deconectarea fluxului, cu test unitar pe motorul de sincronizare înainte de reparație.
- [ ] **Step 2:** `pnpm -F @terafolio/e2e test -- account-delete`. Așteptat: PASS pe mobil și desktop (sau RED → reparație → PASS, cu ruling).
- [ ] **Step 3:** `pnpm verify && pnpm build && pnpm -F @terafolio/e2e test`. Așteptat: tot verde.
- [ ] **Step 4:** `docs/SECURITY-NOTES.md` §9 „Etapa 6”: ce s-a închis (M-1, M-3, M-4, M-5, M-6, minorele din revizia finală), ce rămâne asumat (M-2, dispozitivul purjat), cu testele aferente.
- [ ] **Step 5:** Commit `chore(etapa6): E2E pe al doilea dispozitiv, verificare finală și note de securitate`.
