# Terafolio v2 — Etapa 1 (Fundația) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un terapeut își poate crea contul complet: email verificat, 2FA obligatoriu, coduri de rezervă, kit de recuperare PDF și PIN. Apoi se autentifică, deblochează și blochează aplicația, își recuperează contul pe email cu codul R și își editează profilul. Profilul se sincronizează criptat între dispozitive și funcționează offline, ca PWA instalabil, în designul nou aprobat.

**Architecture:**
- Monorepo pnpm cu trei pachete: `packages/shared` (contracte Zod, constante criptografice), `apps/api` (Hono pe Node 26, Drizzle, PostgreSQL 17 cu RLS) și `apps/web` (Vite + React + TS PWA).
- Toată criptarea se face în browser: Argon2id (WASM), HKDF, AES-GCM-256, cu o cheie DEK împachetată de KEK-uri.
- Serverul stochează doar plicuri criptate, cu `seq` monoton per cont. Clientul ține o replică criptată în IndexedDB, o decriptează în memorie la deblocare și îmbină conflictele pe trei căi, cu HLC per câmp.

**Tech Stack:** Node 26 LTS, pnpm, TypeScript strict, Hono + `@hono/node-server`, Drizzle ORM + drizzle-kit + `pg`, `@node-rs/argon2`, `otpauth`, `nodemailer`, Zod, `embedded-postgres` (teste/dev), Vite, React, React Router, Tailwind CSS v4 (`@tailwindcss/vite`), React Aria Components, Dexie, Zustand, `hash-wasm`, `@react-pdf/renderer`, `qrcode`, `vite-plugin-pwa`, Vitest, Testing Library, `fake-indexeddb`, Playwright. Skill-uri: **impeccable**, **ui-ux-pro-max**.

**Spec:**
- `docs/superpowers/specs/2026-12-13-terafolio-v2-design.md` (design aprobat; **are prioritate**)
- `docs/superpowers/specs/2026-12-13-terafolio-v2-requirements.md` (cerința originală)

**Etape:** acesta e planul **etapei 1** din §15. Etapele 2–5 primesc fiecare planul lor după ce etapa 1 e livrată și verificată:
- etapa 2: bibliotecă, dosar, protocol;
- etapa 3: calendar și financiar;
- etapa 4: scale, supervizare, documente, rapoarte;
- etapa 5: setări complete, backup, întărire, producție.

**Abateri față de design, decise la planificare** (cu motivul):
- **Node 26 LTS** în loc de 22: 26 e Active LTS din oct. 2026 și e versiunea instalată local.
- **Teste și dezvoltare cu `embedded-postgres`** (Postgres 17 real, pornit din Node). Docker nu e instalat pe mașina de dezvoltare. Docker Compose rămâne calea de rulare livrată (Task 20).
- **Cookie `__Host-terafolio_session` cu `Path=/`** în loc de `Path=/api`: prefixul `__Host-` cere `Path=/` și dă protecție mai bună.
- **Kitul de recuperare se creează după 2FA.** `register` urcă doar `wrappedDekPassword`. R se generează la pasul de kit și se urcă prin `recovery-code/rotate`. Așa R pleacă doar după verificarea emailului, cum cere §5.4.
- **Sesiune cu `stage`** (`onboarding` | `full`). Până la confirmarea 2FA, sesiunea poate doar finaliza înregistrarea.
- **Endpoint nou `POST /api/auth/unlock {authKey}`** (sesiune `full`): întoarce `wrappedDekPassword` fără un nou TOTP. Se folosește după 10 PIN-uri greșite sau când stocarea locală a fost ștearsă.
- **`POST /api/auth/recovery/complete` e idempotent** prin `requestId`: dacă se pierde conexiunea după commit, reîncercarea nu blochează contul.

## Global Constraints

- **Limbă și text:**
  - Interfața e doar în română, cu toate textele centralizate în `apps/web/src/text/ro.ts`.
  - Diacriticele sunt cu virgulă: ș ț Ș Ț (U+0219, U+021B, U+0218, U+021A). **Interzis** în sursă: ş ţ Ş Ţ (U+015F, U+0163, U+015E, U+0162). Garda e `pnpm check:diacritics`.
- **Fără dialoguri native:** fără `alert`, `confirm`, `prompt` (regula ESLint `no-alert: error`). Toate dialogurile sunt componente accesibile.
- **Accesibilitate:** WCAG 2.2 AA, focus vizibil, `prefers-reduced-motion` respectat.
- **Platformă:** Node `>=26`, TypeScript `strict: true`, module ESM.
- **Argon2id (parola):** `KDF_DEFAULT = { alg: 'argon2id', m: 65536, t: 3, p: 1 }`, 32 octeți, salt de 16 octeți. Serverul refuză `m < config.minKdfMemory` (implicit 65536).
- **Argon2id (PIN):** `PIN_KDF = { alg: 'argon2id', m: 32768, t: 2, p: 1 }`.
- **HKDF-SHA256:** info `dc/v1/auth`, `dc/v1/kek`, `dc/v1/recovery`, `dc/v1/pin`, `dc/v1/dek-proof`.
- **AES-GCM-256:** IV aleator de 12 octeți **nou la fiecare criptare**.
- **AAD:**
  - pentru plicuri: `dc/v1|{userId}|wrap|{password|recovery|pin}|{keyVersion}`;
  - pentru înregistrări: `dc/v1|{userId}|rec|{recordId}|{keyVersion}`;
  - `keyVersion = 1`.
- **Cod de recuperare R:** 20 de octeți aleatori, afișați în Crockford base32 ca 8 grupuri de câte 4 caractere, separate prin `-`.
- **PIN:**
  - 4–12 cifre;
  - 5 greșeli → blocare 30 s;
  - 10 greșeli consecutive → se șterg `wrappedDekPin` și `deviceSecret`.
- **Auto-blocare și salvare:**
  - auto-blocare la 1, 2, 5 sau 10 minute, implicit 2;
  - debounce la salvare: 400 ms;
  - flush la `visibilitychange` (hidden), `pagehide` și înainte de blocare.
- **Coduri pe email:** 8 cifre, valabile 15 minute, maximum 5 încercări, unică folosință, stocate ca `HMAC-SHA256(SERVER_HMAC_SECRET, purpose|userId|code)`.
- **Coduri de rezervă 2FA:** 10 bucăți, 10 caractere Crockford fiecare, afișate `XXXXX-XXXXX`, stocate ca HMAC.
- **Sesiuni:**
  - token de 32 de octeți aleatori; în DB se ține doar `sha256` lui;
  - cookie `__Host-terafolio_session; HttpOnly; Secure; SameSite=Strict; Path=/`;
  - expiră după 30 de zile de inactivitate sau 90 de zile absolut.
- **Cereri care modifică date** (non-GET pe `/api`): `Origin` trebuie să fie egal cu `config.publicOrigin`, altfel 403.
- **CSP exact**, pe toate răspunsurile: `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`.
  - Dacă o bibliotecă cere mai mult, se schimbă biblioteca, nu CSP-ul.
  - Asta exclude biblioteci care injectează `<style>` la rulare (de ex. sonner).
- **Ce nu ajunge niciodată în loguri, URL-uri sau emailuri:** conținut clinic, `authKey`, R, coduri, token-uri, cookie-uri, `dekProof` sau plicuri.
  - Excepție: R apare în emailul „Kitul tău de recuperare”, iar codurile de 8 cifre în emailurile lor.
  - Emailurile nu conțin linkuri de acțiune.
- **Ce stochează serverul:** doar metadatele din design §5.6.
- **Retenție:**
  - conturile neverificate se șterg după 7 zile;
  - `audit_events` se păstrează 90 de zile, cu IP trunchiat (IPv4 /24, IPv6 /48).
- **Fonturi și resurse:** totul e găzduit pe același origin, fără CDN și fără cereri către terți.

## Review Focus

1. **Tab închis în timpul debounce-ului de 400 ms.** Modificarea trebuie să ajungă în IndexedDB prin flush la `pagehide`. Testul e în Task 13.
2. **Două taburi deschise pe același dispozitiv.** Un singur tab sincronizează la un moment dat (`navigator.locks` cu numele `terafolio-sync`, Task 14). Blocarea într-un tab le blochează pe toate (`BroadcastChannel` `terafolio-lock`, Task 16).
3. **Ceasul unui dispozitiv e decalat cu ore.** HLC-ul preia maximul dintre ceasul local și ultimul timestamp remote văzut, deci o editare ulterioară sortează după cea remote. Testul e în Task 13.
4. **Emailul scris cu majuscule sau spații** (`' Ana@Example.com '`). Trebuie să ducă la același cont și la același salt la prelogin, iar o a doua înregistrare dă `email_taken`. Testul e în Task 7.
5. **Stocarea locală ștearsă de browser** (ITP pe iOS, evacuare, curățare manuală), cu sesiunea încă validă. Aplicația cere parola (`/auth/unlock`), refolosește sesiunea fără un nou TOTP și trage totul din nou. Testul e în Task 16.

---

### Task 1: Repository, toolchain și gărzi globale

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `eslint.config.js`, `.prettierrc.json`, `.editorconfig`, `.gitignore`, `.nvmrc` (`26`)
- Create: `scripts/check-diacritics.mjs`
- Create: `packages/shared/package.json` (`@terafolio/shared`), `packages/shared/tsconfig.json`, `packages/shared/vitest.config.ts`
- Create: `packages/shared/src/index.ts`, `packages/shared/src/bytes.ts`, `packages/shared/src/base32.ts`
- Test: `packages/shared/test/bytes.test.ts`, `packages/shared/test/base32.test.ts`, `scripts/check-diacritics.test.mjs`

**Interfaces:**
- Produces:
  - `b64u.encode(bytes: Uint8Array): string` și `b64u.decode(s: string): Uint8Array` (base64url fără padding; `decode` aruncă `TypeError` la caractere invalide).
  - `utf8(s: string): Uint8Array` și `concatBytes(...parts: Uint8Array[]): Uint8Array`.
  - `crockford.encode(bytes: Uint8Array): string` și `crockford.decode(s: string): Uint8Array`. `decode` ignoră spațiile și `-`, face majuscule, mapează `I`/`L`→`1` și `O`→`0`; aruncă `InvalidCodeError` la caractere în afara alfabetului.
  - `class InvalidCodeError extends Error`.
  - Scripturi root: `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm check:diacritics`, `pnpm verify` (toate patru).

- [ ] **Step 1: Instalează și inițializează uneltele**
  - `npm install -g pnpm@latest`. Node 26 nu mai are corepack; verificare: `pnpm -v` afișează o versiune.
  - `git init -b main`.
  - `.gitignore`: `node_modules/`, `dist/`, `.data/`, `.env*` (dar nu `.env.example`), `apps/e2e/.mail/`, `apps/e2e/test-results/`, `coverage/`, `.impeccable/config.local.json`.
- [ ] **Step 2: Scrie testele care pică**

```ts
// packages/shared/test/bytes.test.ts
it('b64u roundtrips arbitrary bytes without padding', () => {
  const b = new Uint8Array([0, 255, 62, 63, 1]);
  expect(b64u.encode(b)).not.toMatch(/[=+/]/);
  expect(b64u.decode(b64u.encode(b))).toEqual(b);
});
it('b64u.decode rejects invalid characters', () => expect(() => b64u.decode('ab$c')).toThrow(TypeError));
// packages/shared/test/base32.test.ts
it('crockford roundtrips 20 bytes into 32 chars', () => {
  const b = crypto.getRandomValues(new Uint8Array(20));
  const s = crockford.encode(b);
  expect(s).toMatch(/^[0-9A-HJKMNP-TV-Z]{32}$/);
  expect(crockford.decode(s)).toEqual(b);
});
it('crockford.decode normalizes case, dashes, spaces and I/L/O', () => {
  const s = crockford.encode(new Uint8Array([1, 2, 3, 4, 5]));
  const messy = s.toLowerCase().replace(/1/g, 'l').replace(/0/g, 'o').match(/.{1,4}/g)!.join('- ');
  expect(crockford.decode(messy)).toEqual(new Uint8Array([1, 2, 3, 4, 5]));
});
it('crockford.decode throws InvalidCodeError on U', () => expect(() => crockford.decode('UUUU')).toThrow(InvalidCodeError));
```

  `scripts/check-diacritics.test.mjs` (rulat cu `node --test`):
  - pune `ş` într-un fișier temporar din `packages/shared/src/__tmp__.ts`;
  - așteaptă codul de ieșire 1 și numele fișierului în stderr;
  - curăță fișierul.

- [ ] **Step 3: Rulează și confirmă că pică**
  - `pnpm -F @terafolio/shared test` → FAIL (module inexistente).
  - `node --test scripts/check-diacritics.test.mjs` → FAIL.
- [ ] **Step 4: Implementează**
  - `bytes.ts` și `base32.ts`, cu alfabetul Crockford `0123456789ABCDEFGHJKMNPQRSTVWXYZ`.
  - `check-diacritics.mjs` scanează recursiv `apps/*/src`, `packages/*/src` și `apps/*/index.html` după `[şţŞŢ]` și iese cu 1, listând `fișier:linie`.
  - ESLint flat config: `typescript-eslint` strict, `react-hooks`, `no-alert: 'error'`, `no-restricted-globals: ['error', 'confirm', 'prompt']`.
- [ ] **Step 5: Verifică**
  - `pnpm verify` → toate testele PASS; typecheck, lint și check:diacritics ies cu 0.
- [ ] **Step 6: Commit** (include și `docs/` existente)

```bash
git add -A && git commit -m "chore: monorepo, toolchain, bytes/base32 și garda de diacritice"
```

---

### Task 2: Direcția vizuală cu impeccable + ui-ux-pro-max (CHECKPOINT cu utilizatorul)

**Files:**
- Create (prin skill-uri):
  - `PRODUCT.md`;
  - artefactele `.impeccable/` și brief-ul de suprafață cu `## Direction contract`;
  - `docs/design/ui-ux-pro-max-recommendations.md`;
  - `docs/design/APPROVAL.md`.
- Create: fonturile UI `apps/web/src/assets/fonts/*.woff2` și fonturile PDF `apps/web/src/pdf/fonts/*.ttf`, ambele cu licență OFL sau echivalentă, plus `apps/web/src/assets/fonts/LICENSE*`.
- Create: `apps/web/public/icons/icon.svg`, `icon-192.png`, `icon-512.png`, `maskable-512.png`.
- Create: `scripts/check-font-glyphs.mjs`.

**Interfaces:**
- Produces:
  - direcția blocată: paleta light/dark, tipografia, limbajul componentelor;
  - machete aprobate pentru ecranele din design §9;
  - numele fișierelor de font, folosite în Task 12 (UI) și Task 15 (PDF).

- [ ] **Step 1:** Invocă skill-ul **ui-ux-pro-max** pentru recomandări de sistem de design.
  - Produs: „Terafolio — dosare clinice pentru psihoterapeuți, RO”.
  - Mod: aplicație de lucru (Operate).
  - Platforme: PWA mobil + desktop split-view.
  - Cuvinte-cheie: calm, clinic, de încredere, tactil.
  - Salvează rezultatul în `docs/design/ui-ux-pro-max-recommendations.md`. E input pentru impeccable, nu decizie.
- [ ] **Step 2:** Invocă skill-ul **impeccable** pentru design nou, cu lume vizuală nouă. Fluxul lui: `init` (scrie `PRODUCT.md`) → new-work „Create or replace the visual world”, urmat exact, inclusiv `concept-seed` și pagina de decizie. Ca input dă:
  - design §1–3 și §9;
  - cerința §2 („Tactile Editorial Calm”) — **punct de plecare, nu fixat**;
  - recomandările din Step 1.
  - **Constrângeri fixe:**
    - culorile de status și ale protocolului ACCPI din design §3;
    - dark mode în tonuri calde de antracit;
    - fonturi auto-găzduite cu glifele ș ț Ș Ț ă â î Ă Â Î;
    - CSP fără stiluri injectate.
- [ ] **Step 3:** Utilizatorul blochează o direcție pe pagina de decizie impeccable. Apoi produci machetele (comps sau schițe HTML, după calea de build aleasă de impeccable) pentru:
  - biblioteca (raft + listă);
  - dosarul;
  - protocolul ACCPI;
  - calendarul;
  - dashboard-ul;
  - ecranul de blocare/PIN;
  - layout-ul desktop split-view.
  - Fiecare în light și dark.
- [ ] **Step 4: CHECKPOINT — oprește-te și cere aprobarea explicită a utilizatorului** pentru machete.
  - Notează în `docs/design/APPROVAL.md` data, cuvintele utilizatorului și lista machetelor aprobate.
  - **Nu continua cu Task 12 fără aprobare.** Task-urile 3–11 nu au UI și pot continua.
- [ ] **Step 5:** Copiază fonturile alese în căile de mai sus și generează iconițele aplicației din direcția aprobată.
  - Implementează `scripts/check-font-glyphs.mjs`: deschide fiecare `.ttf`/`.woff2` cu pachetul `fontkit` și verifică `font.hasGlyphForCodePoint(cp)` pentru U+0219, U+021B, U+0218, U+021A, U+0103, U+00E2, U+00EE, U+0102, U+00C2, U+00CE.
  - Rulează `node scripts/check-font-glyphs.mjs` → afișează `OK` pentru fiecare font și iese cu 0.
- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "design: direcție vizuală aprobată (impeccable + ui-ux-pro-max), fonturi și iconițe"
```

---

### Task 3: Contracte partajate (constante criptografice, plicuri, API, domeniu)

**Files:**
- Create: `packages/shared/src/crypto-constants.ts`, `envelope.ts`, `errors.ts`, `api/auth.ts`, `api/sync.ts`, `domain/record.ts`, `domain/profile.ts`
- Modify: `packages/shared/src/index.ts` (re-exportă tot)
- Test: `packages/shared/test/contracts.test.ts`

**Interfaces:**
- Consumes: `b64u`, `crockford` (Task 1).
- Produces:
  - **Constante criptografice:**
    - `KDF_DEFAULT`, `PIN_KDF` (valorile din Global Constraints), `KdfParamsSchema` (`{alg:'argon2id', m:int, t:int, p:int}`), `type KdfParams`;
    - `HKDF_INFO = { auth, kek, recovery, pin, dekProof }`, cu șirurile exacte;
    - `KEY_VERSION = 1`;
    - `aadWrap(userId: string, kind: 'password'|'recovery'|'pin', keyVersion = 1): string` și `aadRecord(userId: string, recordId: string, keyVersion = 1): string`.
  - **Plicuri:** `EnvelopeSchema` = `{ v: 1, iv: b64u (16 caractere), ct: b64u }`, `type Envelope`. Schemele `B64u32` (exact 32 de octeți decodați) și `B64u16`.
  - **Erori:** `type ErrorCode` = `'invalid_input'|'unauthorized'|'forbidden'|'totp_required'|'invalid_credentials'|'invalid_code'|'code_expired'|'too_many_attempts'|'rate_limited'|'email_taken'|'onboarding_required'|'dek_proof_invalid'|'conflict'|'payload_too_large'|'not_found'|'internal'`. `ApiErrorSchema = { error: ErrorCode, retryAfterSec?: number }`.
  - **Scheme pentru autentificare** (`api/auth.ts`, câmp → schemă):
    - `PreloginBody {email}`; `PreloginResponse {kdfSalt: B64u16, kdfParams}`.
    - `RegisterBody {userId: uuid, email, authKey: B64u32, kdfSalt: B64u16, kdfParams, wrappedDekPassword: Envelope, dekProof: B64u32}`.
    - `VerifyEmailBody {code: /^\d{8}$/}`.
    - `TotpSetupBody {totp?: /^\d{6}$/, backupCode?: string}`; `TotpSetupResponse {secret: string, otpauthUri: string}`; `TotpConfirmBody {totp}`; `TotpConfirmResponse {backupCodes: string[10]}`.
    - `LoginBody {email, authKey, totp?, backupCode?}`; `LoginResponse {userId, stage: 'onboarding'|'full', wrappedDekPassword?: Envelope}`.
    - `UnlockBody {authKey}`; `UnlockResponse {userId, wrappedDekPassword}`.
    - `MeResponse {userId, email, stage, emailVerified, totpEnabled, recoverySet, kdfSalt, kdfParams, pendingTotpReset: {effectiveAt: string}|null}`.
    - `RecoveryRotateBody {dekProof, recoverySalt: B64u16, wrappedDekRecovery: Envelope, recoveryCode: /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){7}$/}`.
    - `PasswordChangeBody {currentAuthKey, newAuthKey, newKdfSalt, newKdfParams, newWrappedDekPassword, dekProof}`.
    - `RecoveryRequestBody {email}`; `RecoveryStartBody {email, code, totp?, backupCode?}`; `RecoveryStartResponse {userId, recoverySalt, wrappedDekRecovery}`.
    - `RecoveryCompleteBody {email, code, requestId: uuid, dekProof, newAuthKey, newKdfSalt, newKdfParams, newWrappedDekPassword, newRecoverySalt, newWrappedDekRecovery, newRecoveryCode}`.
    - `DeviceResetCompleteBody {code, dekProof, newAuthKey, newKdfSalt, newKdfParams, newWrappedDekPassword}`.
    - `TotpLostRequestBody {email}`; `TotpLostConfirmBody {email, code}`; `TotpLostConfirmResponse {effectiveAt: string}`.
    - `email` = `z.string().trim().toLowerCase().email().max(254)`.
  - **Scheme pentru sincronizare** (`api/sync.ts`):
    - `ChangeSchema {id: uuid, baseSeq: int≥0, envelope: Envelope|null, deleted: boolean}`. Regula: `envelope` e null **dacă și numai dacă** `deleted`. Plicul are maximum 262144 de caractere `ct`.
    - `PushBody {changes: Change[1..200]}`.
    - `PushResponse {results: ({id, status:'ok', seq} | {id, status:'conflict', current: {seq, envelope: Envelope|null, deleted}})[]}`.
    - `PullQuery {since: int≥0, limit: int 1..1000 = 500}`.
    - `PullResponse {records: {id, seq, envelope: Envelope|null, deleted}[], lastSeq: number, hasMore: boolean}`.
  - **Domeniu:**
    - `type EntityKind = 'profile'`. Etapele următoare extind uniunea.
    - `RecordPayload<D> = {kind: EntityKind, id: string, data: D, fields: Record<string, string>, conflicts: ConflictEntry[], deletedHlc: string|null, createdAt: number, updatedAt: number}`.
    - `ConflictEntry {field, value: unknown, hlc, detectedAt: number}`.
    - `LONG_TEXT_FIELDS: Record<EntityKind, readonly string[]>` (`profile: []`).
    - `ProfileDataSchema {therapistName: str≤120, practiceName: str≤120, autoLockMin: 1|2|5|10, theme: 'system'|'light'|'dark', defaultDurationMin: int 10..240, defaultFee: int 0..100000}`.
    - `PROFILE_DEFAULTS = {therapistName:'', practiceName:'', autoLockMin:2, theme:'system', defaultDurationMin:50, defaultFee:0}`.
    - `PROFILE_ID = '00000000-0000-7000-8000-000000000001'`.

- [ ] **Step 1: Scrie testele care pică**

```ts
it('aad strings are exact', () => {
  expect(aadWrap('u1', 'pin')).toBe('dc/v1|u1|wrap|pin|1');
  expect(aadRecord('u1', 'r1')).toBe('dc/v1|u1|rec|r1|1');
});
it('KDF constants are pinned', () => {
  expect(KDF_DEFAULT).toEqual({ alg: 'argon2id', m: 65536, t: 3, p: 1 });
  expect(PIN_KDF).toEqual({ alg: 'argon2id', m: 32768, t: 2, p: 1 });
  expect(HKDF_INFO).toEqual({ auth: 'dc/v1/auth', kek: 'dc/v1/kek', recovery: 'dc/v1/recovery', pin: 'dc/v1/pin', dekProof: 'dc/v1/dek-proof' });
});
it('email is trimmed and lowercased', () => expect(PreloginBody.parse({ email: ' Ana@Example.com ' }).email).toBe('ana@example.com'));
it('change: envelope null iff deleted', () => {
  expect(ChangeSchema.safeParse({ id: crypto.randomUUID(), baseSeq: 0, envelope: null, deleted: false }).success).toBe(false);
});
it('recovery code format is 8 groups of 4', () => {
  expect(RecoveryRotateBody.shape.recoveryCode.safeParse('ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-2345-6789').success).toBe(true);
});
it('profile defaults validate', () => expect(ProfileDataSchema.parse(PROFILE_DEFAULTS)).toEqual(PROFILE_DEFAULTS));
```

- [ ] **Step 2:** `pnpm -F @terafolio/shared test` → FAIL.
- [ ] **Step 3:** Implementează fișierele de mai sus, cu schemele exact cum sunt listate.
- [ ] **Step 4:** `pnpm -F @terafolio/shared test` → PASS; `pnpm typecheck` → 0.
- [ ] **Step 5: Commit** — `git commit -am "feat(shared): contracte API, plicuri, constante criptografice, profil"` (cu `git add packages/shared`).

---

### Task 4: Nucleul criptografic al clientului

**Files:**
- Create: `apps/web/package.json` (`@terafolio/web`; deocamdată doar dependențele pentru crypto și Vitest), `apps/web/tsconfig.json`, `apps/web/vitest.config.ts`
- Create în `apps/web/src/crypto/`: `kdf.ts`, `aead.ts`, `dek.ts`, `recovery.ts`, `pin.ts`, `account.ts`
- Test: `apps/web/src/crypto/crypto.test.ts` (mediu `node`; WebCrypto e global în Node 26)

**Interfaces:**
- Consumes: `@terafolio/shared` (constante, `Envelope`, `crockford`, `b64u`).
- Produces:
  - `deriveMasterKey(password: string, salt: Uint8Array, params: KdfParams): Promise<Uint8Array>` (hash-wasm `argon2id`, `outputType: 'binary'`, `hashLength: 32`, `memorySize: params.m`, `iterations: params.t`, `parallelism: params.p`).
  - `hkdf(ikm: Uint8Array, info: string, salt?: Uint8Array): Promise<Uint8Array>` (32 de octeți, salt implicit gol).
  - `passwordKeys(password, salt, params): Promise<{ authKey: Uint8Array; kek: CryptoKey }>`. KEK-ul e AES-GCM, neextractabil.
  - `seal(key: CryptoKey, plaintext: Uint8Array, aad: string): Promise<Envelope>` și `open(key: CryptoKey, env: Envelope, aad: string): Promise<Uint8Array>`. `open` aruncă `DecryptError` și nu expune detalii.
  - `generateDek(): Uint8Array` (32 de octeți), `importDek(raw): Promise<CryptoKey>` (neextractabil).
  - `wrapDek(kek, dekRaw, aad): Promise<Envelope>`, `unwrapDek(kek, env, aad): Promise<Uint8Array>`, `dekProof(dekRaw): Promise<Uint8Array>` (`hkdf(dekRaw, HKDF_INFO.dekProof)`).
  - `generateRecoveryCode(): { raw: Uint8Array; display: string }`, `parseRecoveryCode(input: string): Uint8Array` (aruncă `InvalidCodeError` dacă nu are 20 de octeți), `recoveryKek(raw, salt): Promise<CryptoKey>`.
  - `isValidPin(pin: string): boolean` (`/^\d{4,12}$/`), `pinKek(pin, pinSalt, deviceSecret): Promise<CryptoKey>` (`hkdf(concat(argon2id(pin, pinSalt, PIN_KDF), deviceSecret), HKDF_INFO.pin)`).
  - `createAccountKeys(password: string, params: KdfParams = KDF_DEFAULT): Promise<{ userId; kdfSalt; kdfParams; authKey; dekRaw; wrappedDekPassword; dekProof }>`. `userId` e generat cu `crypto.randomUUID()`.
  - `newRecoveryBundle(userId, dekRaw): Promise<{ display; recoverySalt; wrappedDekRecovery }>`.
  - `rewrapForPassword(userId, dekRaw, newPassword, params: KdfParams = KDF_DEFAULT): Promise<{ authKey; kdfSalt; kdfParams; wrappedDekPassword }>`.
  - Testele dau `KDF_TEST = { alg:'argon2id', m: 1024, t: 1, p: 1 }` ca parametru `params`, ca să ruleze repede. Producția folosește valoarea implicită `KDF_DEFAULT`. Același parametru opțional există pe `passwordKeys` și `pinKek`.

- [ ] **Step 1: Scrie testele care pică**

```ts
it('hkdf matches node:crypto hkdfSync oracle', async () => {
  const ikm = new Uint8Array(32).fill(7);
  const expected = new Uint8Array(hkdfSync('sha256', ikm, new Uint8Array(0), 'dc/v1/auth', 32));
  expect(await hkdf(ikm, HKDF_INFO.auth)).toEqual(expected);
});
it('open rejects wrong AAD and tampered ct', async () => {
  const k = await importDek(generateDek());
  const env = await seal(k, utf8('secret'), aadRecord('u', 'r1'));
  await expect(open(k, env, aadRecord('u', 'r2'))).rejects.toBeInstanceOf(DecryptError);
  await expect(open(k, { ...env, ct: env.ct.slice(0, -2) + 'AA' }, aadRecord('u', 'r1'))).rejects.toBeInstanceOf(DecryptError);
});
it('two seals of same plaintext use different IVs', async () => { /* env1.iv !== env2.iv */ });
it('password change rewraps without changing DEK', async () => {
  const acc = await createAccountKeys('parola veche lungă', KDF_TEST);
  const re = await rewrapForPassword(acc.userId, acc.dekRaw, 'parolă nouă și lungă', KDF_TEST);
  const { kek } = await passwordKeys('parolă nouă și lungă', re.kdfSalt, re.kdfParams);
  expect(await unwrapDek(kek, re.wrappedDekPassword, aadWrap(acc.userId, 'password'))).toEqual(acc.dekRaw);
});
it('recovery code display is 8x4 Crockford and parses back (lowercase, spaces)', () => {
  const { raw, display } = generateRecoveryCode();
  expect(display).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
  expect(parseRecoveryCode(display.toLowerCase().replace(/-/g, ' '))).toEqual(raw);
});
it('recovery bundle unwraps with parsed code', async () => { /* recoveryKek(parse(display), salt) → unwrapDek === dekRaw */ });
it('pin kek depends on deviceSecret', async () => { /* same pin, different deviceSecret → unwrap fails with DecryptError */ });
it('isValidPin', () => { expect(isValidPin('123')).toBe(false); expect(isValidPin('1234')).toBe(true); expect(isValidPin('1234567890123')).toBe(false); expect(isValidPin('12a4')).toBe(false); });
```

- [ ] **Step 2:** `pnpm -F @terafolio/web test src/crypto` → FAIL.
- [ ] **Step 3:** Implementează modulele. Pentru `wrapDek` se folosește `seal(kek, dekRaw, aad)`. După folosire, octeții intermediari (`masterKey`, `ikm` PIN) se suprascriu cu `.fill(0)`.
- [ ] **Step 4:** `pnpm -F @terafolio/web test src/crypto` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): nucleu criptografic (Argon2id, HKDF, AES-GCM, DEK/KEK, recuperare, PIN)"`.

---

### Task 5: Schema DB, migrații, RLS și harness Postgres pentru teste

**Files:**
- Create: `apps/api/package.json` (`@terafolio/api`), `apps/api/tsconfig.json`, `apps/api/vitest.config.ts`, `apps/api/drizzle.config.ts`
- Create: `apps/api/src/db/schema.ts`, `apps/api/src/db/client.ts`, `apps/api/src/db/bootstrap.ts`
- Create: `apps/api/drizzle/` (generat) și `apps/api/drizzle/*_rls.sql` (`drizzle-kit generate --custom --name=rls`)
- Create: `apps/api/test/setup/global-setup.ts`, `apps/api/test/helpers/db.ts`
- Test: `apps/api/test/db.rls.test.ts`

**Interfaces:**
- Produces:
  - Tabelele Drizzle `users`, `totpBackupCodes`, `sessions`, `emailCodes`, `records`, `auditEvents`, `rateLimits`, `totpResetRequests`, cu coloanele din design §8 plus:
    - `users`: `totp_pending_enc bytea null`, `totp_last_counter bigint null`, `recovery_set_at timestamptz null`, `recovery_salt bytea null`, `wrapped_dek_recovery jsonb null` (plic `{v,iv,ct}`). Plicurile se stochează ca `jsonb` cu forma `Envelope`, nu ca perechi `bytea`.
    - `sessions`: `stage text check (stage in ('onboarding','full'))`.
    - `email_codes`: `purpose` ∈ `verify|recovery|device_reset|totp_lost`, `verified_at timestamptz null`, `request_id uuid null`.
    - `records`: `envelope jsonb null`, `size int`.
    - `rate_limits`: `key text pk`, `window_start timestamptz`, `count int`.
    - Coloanele de tip timp sunt `timestamptz`.
  - `createDb(url: string): { db: Db; pool: pg.Pool }` (`drizzle({ client: pool, schema })`).
  - `withUser<T>(db: Db, userId: string, fn: (tx: Tx) => Promise<T>): Promise<T>`: rulează într-o tranzacție `select set_config('app.user_id', $1, true)`.
  - `bootstrapRoles(adminUrl: string, appPassword: string): Promise<void>`: creează rolul `terafolio_app` (LOGIN, NOSUPERUSER, NOBYPASSRLS), idempotent.
  - `runMigrations(migratorUrl: string): Promise<void>` (`migrate` din `drizzle-orm/node-postgres/migrator`).
  - Migrația RLS:
    - `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO terafolio_app`;
    - `ENABLE` + `FORCE ROW LEVEL SECURITY` pe `records` și `audit_events`;
    - politica `user_isolation USING (user_id = current_setting('app.user_id', true)::uuid) WITH CHECK (same)`.
  - Harness de test: `globalSetup` pornește `EmbeddedPostgres({ databaseDir: <tmp>, port: 54329, persistent: false })`, apoi `initialise()`, `start()`, `createDatabase('terafolio_test')`, `bootstrapRoles`, `runMigrations`. Expune `TEST_DATABASE_URL` (rolul `terafolio_app`) și `TEST_ADMIN_URL`. `teardown` face `stop()`.
  - Helper `truncateAll(adminUrl)`: `TRUNCATE ... RESTART IDENTITY CASCADE` pe toate tabelele.

- [ ] **Step 1: Scrie testele care pică**

```ts
it('records are invisible across users under RLS', async () => {
  const { db } = createDb(process.env.TEST_DATABASE_URL!);
  const [a, b] = [await insertUser(adminDb), await insertUser(adminDb)];
  await withUser(db, a, tx => tx.insert(records).values({ userId: a, id: randomUUID(), seq: 1, envelope: env, deleted: false, size: 10 }));
  expect(await withUser(db, b, tx => tx.select().from(records))).toHaveLength(0);
  expect(await withUser(db, a, tx => tx.select().from(records))).toHaveLength(1);
});
it('insert with foreign user_id is rejected by WITH CHECK', async () => {
  await expect(withUser(db, a, tx => tx.insert(records).values({ userId: b, /*...*/ }))).rejects.toThrow(/row-level security/);
});
it('without app.user_id no rows are visible', async () => { /* db.select().from(records) outside withUser → [] */ });
it('terafolio_app cannot bypass RLS', async () => { /* select rolbypassrls from pg_roles where rolname='terafolio_app' → false */ });
```

- [ ] **Step 2:** `pnpm -F @terafolio/api test db.rls` → FAIL.
- [ ] **Step 3:** Implementează schema.
  - `pnpm -F @terafolio/api drizzle-kit generate`, apoi `drizzle-kit generate --custom --name=rls` și completează SQL-ul RLS.
  - Implementează `client.ts`, `bootstrap.ts` și harness-ul.
- [ ] **Step 4:** `pnpm -F @terafolio/api test db.rls` → PASS. La prima rulare se descarcă binarul Postgres.
- [ ] **Step 5: Commit** — `git commit -m "feat(api): schema Postgres, migrații, RLS și harness embedded-postgres"`.

---

### Task 6: Scheletul API (config, aplicație, antete, loguri, rate limiting, mailer)

**Files:**
- Create în `apps/api/src/`: `config.ts`, `app.ts`, `log.ts`, `errors.ts`, `security/headers.ts`, `security/origin.ts`, `security/rate-limit.ts`, `security/server-crypto.ts`, `mail/mailer.ts`, `mail/templates.ts`, `clock.ts`
- Create: `apps/api/test/helpers/test-app.ts` (`createTestApp`, cookie jar, `MemoryMailer`, ceas controlabil)
- Test: `apps/api/test/skeleton.test.ts`, `apps/api/test/mail.test.ts`, `apps/api/test/log.test.ts`

**Interfaces:**
- Consumes: `createDb`, `withUser` (Task 5); `ApiErrorSchema` (Task 3).
- Produces:
  - `loadConfig(env: Record<string, string|undefined>): Config`. Aruncă `ConfigError` cu numele variabilelor lipsă.
    - `Config = { nodeEnv, port, publicOrigin, databaseUrl, migratorUrl, appEncryptionKey: Uint8Array(32), serverHmacSecret: Uint8Array(32), minKdfMemory: number, mail: { transport: 'smtp'|'file'|'memory', smtpUrl?, from, fileDir? }, webDist: string }`.
    - Variabile: `PORT`, `PUBLIC_ORIGIN`, `DATABASE_URL`, `DATABASE_URL_MIGRATOR`, `APP_ENCRYPTION_KEY`, `SERVER_HMAC_SECRET` (b64url, 32 de octeți), `MIN_KDF_MEMORY`, `MAIL_TRANSPORT`, `SMTP_URL`, `MAIL_FROM`, `MAIL_FILE_DIR`, `WEB_DIST`.
  - `type Clock = { now(): Date }`, `systemClock`.
  - `createApp(deps: AppDeps): Hono`, cu `AppDeps = { config, db, mailer: Mailer, clock: Clock, events: SyncEvents }`. `SyncEvents` e definit în Task 11; până atunci se folosește un stub cu aceeași interfață.
    - `/api/*`: `Cache-Control: no-store`, verificarea `Origin`, handler de erori JSON `{error}`, 404 JSON `{error:'not_found'}`.
    - `GET /api/healthz` → `{ok:true}`.
  - `securityHeaders(config): MiddlewareHandler` setează pe toate răspunsurile:
    - CSP-ul exact;
    - `Referrer-Policy: no-referrer`;
    - `X-Content-Type-Options: nosniff`;
    - `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`;
    - `Cross-Origin-Opener-Policy: same-origin`;
    - `X-Frame-Options: DENY`;
    - `Strict-Transport-Security: max-age=63072000; includeSubDomains`, doar când `publicOrigin` începe cu `https://`.
  - `class HttpError(status: number, code: ErrorCode, retryAfterSec?: number)`.
  - `rateLimit(db, key: string, limit: number, windowSec: number, now: Date): Promise<{ ok: boolean; retryAfterSec: number }>`: fereastră fixă, `INSERT ... ON CONFLICT DO UPDATE` atomic.
  - `server-crypto`:
    - `normalizeEmail(s): string` (trim, lowercase, NFC);
    - `randomDigits(n): string`, `randomToken(bytes = 32): string`;
    - `sha256(data): Buffer`, `hmac(key, data): Buffer`;
    - `sealServer(key, plaintext): Buffer` și `openServer(key, sealed): Buffer` (AES-256-GCM, `iv‖ct‖tag`);
    - `ipTrunc(ip): string` (IPv4 /24 → `a.b.c.0`; IPv6 /48 → `x:y:z::`);
    - `timingSafeEq(a, b): boolean`.
  - `log(event: string, fields?: Record<string, unknown>)`: o linie JSON pe stdout, trecută prin `redact(fields)`.
    - `redact` elimină recursiv cheile care se potrivesc cu `/authkey|recovery|code|token|password|secret|cookie|dekproof|wrapped|envelope|totp/i`.
    - Middleware de acces: loghează doar metoda, ruta, status și durata, fără corp și fără query.
  - `interface Mailer { send(m: MailMessage): Promise<void> }`, `MailMessage = { to, subject, text, html, tag: MailTag }`.
    - `MailTag` = `'verify'|'recovery_kit'|'recovery_code'|'device_reset_code'|'password_changed'|'new_device'|'totp_lost_code'|'totp_lost_requested'|'totp_lost_reminder'|'totp_reset_done'`.
    - Implementări: `MemoryMailer` (cu `.sent`), `FileMailer(dir)` (scrie `{ts}-{tag}-{to}.json`) și `SmtpMailer(url, from)` (nodemailer).
  - Helper de test: `createTestApp(): Promise<TestApp>`, cu `TestApp = { app, db, mailer: MemoryMailer, clock: { now(): Date; advance(ms: number): void }, post(path, body?), get(path), withJar(): TestApp }`.
    - Are un cookie jar intern, iar `Origin` e setat automat la `config.publicOrigin`.
    - `withJar()` dă o a doua „persoană”, cu jar separat, peste aceeași aplicație.
    - Montează `GET /api/__test/full` cu `requireSession('full')`, folosit de testele din Task 7.
    - `config` de test: `minKdfMemory: 65536`, `mail.transport: 'memory'`.
    - Fiecare test începe cu `truncateAll`.
  - Șabloane, fiecare întoarce `{subject, text, html}` în română:
    - `tplVerify(code)`, `tplRecoveryKit(display)`, `tplRecoveryCode(code)`, `tplDeviceResetCode(code)`;
    - `tplPasswordChanged(at: Date)`, `tplNewDevice(at: Date, ua: string)`;
    - `tplTotpLostCode(code)`, `tplTotpLostRequested(effectiveAt)`, `tplTotpLostReminder(effectiveAt, daysLeft)`, `tplTotpResetDone()`.
    - Nu conțin URL-uri cu token-uri.

- [ ] **Step 1: Scrie testele care pică**

```ts
it('healthz returns ok with exact security headers', async () => {
  const res = await t.app.request('/api/healthz');
  expect(res.status).toBe(200);
  expect(res.headers.get('content-security-policy')).toBe("default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(res.headers.get('referrer-policy')).toBe('no-referrer');
});
it('POST with foreign Origin is 403', async () => { /* Origin: https://evil.example → 403 {error:'forbidden'} */ });
it('unknown api route is JSON 404', async () => { /* → 404 {error:'not_found'} */ });
it('loadConfig lists every missing secret', () => expect(() => loadConfig({})).toThrow(/APP_ENCRYPTION_KEY.*SERVER_HMAC_SECRET/s));
it('rateLimit allows N then blocks with retryAfter', async () => { /* limit 5 → 6th ok:false, retryAfterSec>0; after window → ok */ });
it('redact removes secrets at any depth', () => {
  expect(redact({ a: 1, authKey: 'x', nested: { recoveryCode: 'y', ok: 2 } })).toEqual({ a: 1, nested: { ok: 2 } });
});
it('templates are Romanian, contain the code and no http links with tokens', () => {
  const m = tplVerify('12345678');
  expect(m.text).toContain('12345678');
  expect(m.html).not.toMatch(/https?:\/\/[^\s"]*[?#][^\s"]*(token|code)=/i);
});
it('FileMailer writes one JSON per message', async () => { /* readdir length 1; JSON.parse has tag,to,text */ });
it('ipTrunc', () => { expect(ipTrunc('203.0.113.77')).toBe('203.0.113.0'); expect(ipTrunc('2001:db8:abcd:12::1')).toBe('2001:db8:abcd::'); });
```

- [ ] **Step 2:** `pnpm -F @terafolio/api test skeleton mail log` → FAIL.
- [ ] **Step 3:** Implementează modulele listate.
- [ ] **Step 4:** Rulează din nou → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(api): config, antete de securitate, loguri cu redactare, rate limit, mailer"`.

---

### Task 7: Înregistrare, verificare email, sesiuni, prelogin, `me`, logout

**Files:**
- Create în `apps/api/src/auth/`: `session.ts`, `email-codes.ts`, `prelogin.ts`, `register.ts`, `verify-email.ts`, `me.ts`, `routes.ts`
- Create: `apps/api/src/audit.ts`
- Create: `apps/api/test/helpers/fixtures.ts`
- Test: `apps/api/test/auth.register.test.ts`

**Interfaces:**
- Consumes: Task 3 (scheme), Task 5 (DB), Task 6 (`createApp`, `rateLimit`, `Mailer`, `server-crypto`, `Clock`).
- Produces:
  - **Sesiuni:**
    - `SESSION_COOKIE = '__Host-terafolio_session'`.
    - `createSession(db, userId, stage: 'onboarding'|'full', meta: {ip, ua}, now): Promise<string>` întoarce token-ul.
    - `requireSession(stage: 'onboarding'|'full'|'any'): MiddlewareHandler`:
      - setează `c.var.session = { id, userId, stage }` și actualizează `last_seen_at`;
      - 401 `unauthorized` dacă sesiunea lipsește, a expirat (`last_seen_at + 30 zile` sau `absolute_expires_at`) sau a fost revocată;
      - 403 `onboarding_required` dacă se cere `full` și sesiunea e `onboarding`.
    - `setSessionCookie(c, token)`, `clearSessionCookie(c)`.
    - `revokeSessions(db, userId, exceptId?)`, `upgradeSession(db, sessionId)` (→ `full`).
  - **Coduri pe email:**
    - `type EmailCodePurpose = 'verify'|'recovery'|'device_reset'|'totp_lost'`.
    - `issueCode(db, userId, purpose, now): Promise<string>`: invalidează codurile active anterioare de același tip și întoarce un cod nou de 8 cifre.
    - `checkCode(db, userId, purpose, code, now, { consume: boolean, requestId?: string }): Promise<'ok'|'invalid'|'expired'|'too_many'|'replay_ok'>`.
      - O greșeală incrementează `attempts`; de la 5 încolo întoarce `too_many`.
      - `consume:false` setează `verified_at`.
      - `consume:true` cere `verified_at` sau un cod corect și setează `used_at` + `request_id`.
      - Un cod deja folosit, cu același `requestId`, întoarce `replay_ok`.
  - **Audit:** `audit(db, userId, type: AuditType, meta: {ip, ua}, now)`.
    - `AuditType` = `'login'|'login_esuat'|'parola_schimbata'|'recuperare'|'2fa_configurat'|'coduri_rezerva_regenerate'|'2fa_pierdut_cerere'|'2fa_pierdut_anulat'|'2fa_resetat'|'cod_recuperare_regenerat'|'resetare_dispozitiv'|'sesiune_revocata'`.
  - **Rute:**
    - `POST /api/auth/prelogin`: rate limit 30 / 15 min per IP. Pentru un email necunoscut întoarce `kdfSalt = hmac(serverHmacSecret, 'kdf-salt|'+email)[0..16]` și `KDF_DEFAULT`.
    - `POST /api/auth/register`: rate limit 5 / oră per IP.
      - Verifică `kdfParams.m >= config.minKdfMemory`.
      - Stochează `auth_hash = argon2.hash(authKey)` (`@node-rs/argon2`, `Algorithm.Argon2id`), `dek_proof_hash = sha256(dekProof)` și plicul.
      - Răspunde 201 `{stage:'onboarding'}`, cu cookie de sesiune `onboarding`.
      - Trimite `tplVerify(code)`.
      - 409 `email_taken` dacă emailul există; 409 dacă `userId` există.
    - `POST /api/auth/verify-email` (sesiune `onboarding`): consumă codul `verify` și setează `email_verified_at`. Erorile pentru cod sunt 400 `invalid_code` / `code_expired` / `too_many_attempts`.
    - `POST /api/auth/verify-email/resend` (`onboarding`): rate limit 3 / oră per cont, răspunde 204.
    - `GET /api/auth/me` (`any`): întoarce `MeResponse`.
    - `POST /api/auth/logout` (`any`): revocă sesiunea curentă, șterge cookie-ul, răspunde 204.
  - **Fixtures pentru teste:**
    - `fakeAccount(email)` produce un corp `RegisterBody` cu octeți aleatori valizi și `kdfParams: { ..., m: 65536 }`. Serverul nu rulează KDF-ul clientului.
    - `lastCode(mailer: MemoryMailer, tag: MailTag): string`: primul șir de 8 cifre din ultimul mesaj cu tag-ul dat.
    - `registerAndVerify(t, email): Promise<{ body: RegisterBody }>`: citește codul cu `lastCode`.
    - `onboardFull(t, email): Promise<{ body; totpSecret; backupCodes }>`: înregistrare + verificare + 2FA (după Task 8).

- [ ] **Step 1: Scrie testele care pică**

```ts
it('register → onboarding session, verify email via code, me reflects it', async () => {
  const body = fakeAccount('ana@example.com');
  const r = await t.post('/api/auth/register', body);
  expect(r.status).toBe(201);
  const code = lastCode(t.mailer, 'verify');
  expect((await t.post('/api/auth/verify-email', { code })).status).toBe(200);
  const me = await (await t.get('/api/auth/me')).json();
  expect(me).toMatchObject({ stage: 'onboarding', emailVerified: true, totpEnabled: false, recoverySet: false });
});
it('normalizes email: prelogin salt identical and duplicate register is email_taken', async () => {
  await t.post('/api/auth/register', fakeAccount(' Ana@Example.com '));
  const s1 = await (await t.post('/api/auth/prelogin', { email: 'ana@example.com' })).json();
  const s2 = await (await t.post('/api/auth/prelogin', { email: 'ANA@example.com' })).json();
  expect(s1.kdfSalt).toBe(s2.kdfSalt);
  expect((await t2.post('/api/auth/register', fakeAccount('ana@example.com'))).status).toBe(409);
});
it('prelogin for unknown email is deterministic and indistinguishable in shape', async () => { /* same salt twice; kdfParams equals KDF_DEFAULT */ });
it('rejects weak kdfParams', async () => { /* m: 1024 → 400 invalid_input */ });
it('wrong code 5 times → too_many_attempts even with right code', async () => { /* ... */ });
it('code expires after 15 minutes', async () => { /* t.clock.advance(15*60_000+1) → code_expired */ });
it('onboarding session cannot call full-only routes', async () => { /* GET /api/sync/pull → 403 onboarding_required (rută adăugată în Task 11; aici folosește o rută test montată de helper) */ });
it('session idle expiry after 30 days', async () => { /* advance 30d+1 → me 401 */ });
it('logs never contain the verify code', async () => { /* capture stdout during register; expect not toContain(code) */ });
```

- [ ] **Step 2:** `pnpm -F @terafolio/api test auth.register` → FAIL.
- [ ] **Step 3:** Implementează.
- [ ] **Step 4:** Rulează din nou → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(api): înregistrare, verificare email cu cod, sesiuni, prelogin, me"`.

---

### Task 8: 2FA obligatoriu, coduri de rezervă, login, deblocare cu parola

**Files:**
- Create în `apps/api/src/auth/`: `totp.ts`, `backup-codes.ts`, `login.ts`, `unlock.ts`
- Modify: `apps/api/src/auth/routes.ts`
- Test: `apps/api/test/auth.totp-login.test.ts`

**Interfaces:**
- Consumes: Task 7 (sesiuni, coduri, audit, fixtures).
- Produces:
  - `totpFor(secretB32: string, email: string): OTPAuth.TOTP`, cu `issuer: 'Terafolio'`, `label: email`, SHA1, 6 cifre, 30 s.
  - `verifyTotp(db, userId, token, now): Promise<boolean>`: `validate({ token, timestamp: now.getTime(), window: 1, afterCounter: users.totp_last_counter })`; la succes salvează `counter + delta`.
  - `generateBackupCodes(): { display: string[]; hashes: Buffer[] }` și `useBackupCode(db, userId, code, now): Promise<boolean>`.
  - **Rute:**
    - `POST /api/auth/2fa/setup`:
      - în sesiune `onboarding`, cere emailul verificat;
      - în sesiune `full`, cere `totp` curent sau `backupCode` (reconfigurare);
      - generează `new OTPAuth.Secret({ size: 20 })` și îl stochează criptat în `totp_pending_enc`;
      - întoarce `{secret: base32, otpauthUri}`.
    - `POST /api/auth/2fa/confirm {totp}`:
      - validează contra secretului pending;
      - îl mută în `totp_secret_enc` și setează `totp_enabled_at`;
      - regenerează cele 10 coduri de rezervă;
      - trece sesiunea pe `full`;
      - audit `2fa_configurat`;
      - întoarce `{backupCodes}`.
    - `POST /api/auth/2fa/backup-codes/regenerate {totp}` (`full`) → `{backupCodes}`, audit.
    - `POST /api/auth/login`:
      - rate limit 10 / 15 min per IP și 5 eșecuri / 15 min per email (→ 429 `rate_limited` cu `retryAfterSec`);
      - utilizator inexistent: rulează `argon2.verify` pe un hash fictiv (timp egalizat) → 401 `invalid_credentials`;
      - parolă greșită → 401 `invalid_credentials`, audit `login_esuat`;
      - parolă corectă, 2FA activ, fără `totp`/`backupCode` → 401 `totp_required`;
      - TOTP sau cod de rezervă greșit → 401 `invalid_credentials`;
      - 2FA neconfigurat → 200 `{stage:'onboarding'}` + sesiune `onboarding`;
      - succes → 200 `{userId, stage:'full', wrappedDekPassword}` + sesiune `full`, audit `login`, email `tplNewDevice`.
    - `POST /api/auth/unlock {authKey}` (`full`): rate limit 10 / 15 min per sesiune → `{userId, wrappedDekPassword}`. Parolă greșită → 401 `invalid_credentials`.

- [ ] **Step 1: Scrie testele care pică**

```ts
it('full onboarding: setup → confirm upgrades session and returns 10 backup codes', async () => {
  const { secret } = await (await t.post('/api/auth/2fa/setup', {})).json();
  const totp = new OTPAuth.TOTP({ secret });
  const res = await (await t.post('/api/auth/2fa/confirm', { totp: totp.generate({ timestamp: t.clock.now().getTime() }) })).json();
  expect(res.backupCodes).toHaveLength(10);
  expect(res.backupCodes[0]).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
  expect((await (await t.get('/api/auth/me')).json()).stage).toBe('full');
});
it('login without TOTP is totp_required; with TOTP returns wrapped DEK', async () => { /* ... */ });
it('same TOTP token cannot be reused (afterCounter)', async () => { /* second login with same token → invalid_credentials */ });
it('backup code works once', async () => { /* login with backupCode ok; again → invalid_credentials */ });
it('5 failed logins for an email → 429 with retryAfterSec', async () => { /* ... */ });
it('account without 2FA configured logs into onboarding stage only', async () => { /* register+verify, logout, login → stage onboarding, no wrappedDekPassword */ });
it('unlock with valid full session returns wrapped DEK without TOTP', async () => { /* ... */ });
it('totp secret is stored encrypted (not base32 plaintext) in DB', async () => { /* admin select totp_secret_enc not containing secret bytes */ });
```

- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implementează.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(api): 2FA obligatoriu, coduri de rezervă, login, unlock"`.

---

### Task 9: Cod de recuperare, schimbare parolă, recuperare prin email, resetare de pe dispozitiv

**Files:**
- Create în `apps/api/src/auth/`: `recovery-code.ts`, `password-change.ts`, `recovery.ts`, `device-reset.ts`
- Modify: `apps/api/src/auth/routes.ts`
- Test: `apps/api/test/auth.recovery.test.ts`

**Interfaces:**
- Consumes: Task 7 și 8.
- Produces:
  - `verifyDekProof(db, userId, dekProof: Uint8Array): Promise<boolean>`: compară `sha256` în timp constant.
  - **Rute:**
    - `POST /api/recovery-code/rotate` (`full`): verifică `dekProof` (altfel 403 `dek_proof_invalid`), setează `recovery_salt`, `wrapped_dek_recovery`, `recovery_set_at`, trimite `tplRecoveryKit(recoveryCode)`, audit `cod_recuperare_regenerat`. Răspunde 204.
    - `POST /api/auth/password/change` (`full`): `currentAuthKey` trebuie să se verifice, apoi `dekProof`. Înlocuiește `auth_hash`, saltul, parametrii și plicul parolei; revocă celelalte sesiuni; trimite `tplPasswordChanged`; audit. Răspunde 204.
    - `POST /api/auth/recovery/request {email}`: răspunde mereu 204. Emite cod `recovery` doar dacă emailul e verificat și `recovery_set_at` nu e null. Rate limit 3 / oră per email.
    - `POST /api/auth/recovery/start {email, code, totp?|backupCode?}`:
      - `checkCode(consume:false)`;
      - dacă 2FA e activ, cere TOTP sau cod de rezervă (lipsă → 401 `totp_required`);
      - răspunde `{userId, recoverySalt, wrappedDekRecovery}`.
    - `POST /api/auth/recovery/complete`:
      - `checkCode(consume:true, requestId)`; `replay_ok` → 200 identic, fără efecte noi;
      - cere `dekProof` valid;
      - într-o singură tranzacție: parolă și plic noi, R′ (`newRecoverySalt`, `newWrappedDekRecovery`), revocarea **tuturor** sesiunilor, crearea unei sesiuni `full` noi;
      - trimite `tplRecoveryKit(newRecoveryCode)` + `tplPasswordChanged`; audit `recuperare`;
      - răspunde `{userId, stage:'full'}` + cookie.
    - `POST /api/auth/device-reset/request` (`full`): emite cod `device_reset`, rate limit 3 / oră. Răspunde 204.
    - `POST /api/auth/device-reset/complete` (`full`): consumă codul, cere `dekProof`, înlocuiește parola și plicul, revocă celelalte sesiuni, trimite `tplPasswordChanged`, audit `resetare_dispozitiv`. Răspunde 204.

- [ ] **Step 1: Scrie testele care pică**

```ts
it('recovery happy path rotates R, revokes all sessions, new password logs in', async () => { /* ... */ });
it('recovery/complete with wrong dekProof is 403 and changes nothing', async () => {
  /* auth_hash, wrapped_dek_password, wrapped_dek_recovery unchanged; code NOT consumed */
});
it('recovery/complete replay with same requestId returns 200 without second rotation', async () => {
  /* second call identical body → 200; mailer has exactly one recovery_kit mail for the rotation */
});
it('recovery/start requires TOTP when 2FA enabled', async () => { /* without → 401 totp_required */ });
it('recovery/request never reveals account existence', async () => { /* unknown email → 204, no mail */ });
it('recovery/request ignored when recovery not set yet', async () => { /* no mail */ });
it('rotate requires valid dekProof', async () => { /* ... 403 */ });
it('device reset requires email code and dekProof, not the old password', async () => { /* ... */ });
it('password change with wrong current password is 401 invalid_credentials', async () => { /* ... */ });
it('recovery code is not persisted anywhere in the DB', async () => {
  /* after rotate: pg_dump-like scan of users row as text must not contain recoveryCode */
});
```

- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implementează.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(api): cod de recuperare, recuperare prin email cu dekProof, resetare de pe dispozitiv"`.

---

### Task 10: Fluxul „Am pierdut 2FA” și joburile de întreținere

**Files:**
- Create: `apps/api/src/auth/totp-lost.ts`, `apps/api/src/jobs.ts`
- Modify: `apps/api/src/auth/routes.ts`, `apps/api/src/auth/me.ts`
- Test: `apps/api/test/auth.totp-lost.test.ts`, `apps/api/test/jobs.test.ts`

**Interfaces:**
- Consumes: Task 7–9.
- Produces:
  - **Rute:**
    - `POST /api/auth/2fa/lost/request {email}`: răspunde mereu 204. Pentru un cont cu 2FA activ emite cod `totp_lost` și trimite `tplTotpLostCode`. Rate limit 3 / oră.
    - `POST /api/auth/2fa/lost/confirm {email, code}`:
      - creează `totp_reset_requests` cu `effective_at = now + 7 zile`;
      - trimite `tplTotpLostRequested`; audit `2fa_pierdut_cerere`;
      - răspunde `{effectiveAt}`;
      - o cerere deja deschisă întoarce același `effectiveAt`.
    - `POST /api/auth/2fa/lost/cancel` (`full`): setează `cancelled_at`, audit `2fa_pierdut_anulat`. Răspunde 204.
    - `MeResponse.pendingTotpReset` reflectă cererea deschisă.
  - `runMaintenance(deps: AppDeps): Promise<MaintenanceReport>`, idempotent:
    - șterge utilizatorii cu `email_verified_at is null` și `created_at < now − 7 zile`;
    - șterge `email_codes` expirate de peste o zi și sesiunile expirate;
    - șterge `audit_events` mai vechi de 90 de zile;
    - pentru cererile `totp_lost` deschise: trimite `tplTotpLostReminder` o singură dată la ≥3 zile și o singură dată la ≥6 zile (marcate prin `reminder3_at`, `reminder6_at`, adăugate în `totp_reset_requests`);
    - la `effective_at`: golește `totp_secret_enc`, `totp_enabled_at`, codurile de rezervă și `totp_last_counter`; setează `completed_at`; trimite `tplTotpResetDone`; audit `2fa_resetat`; revocă toate sesiunile.
  - `startJobs(deps, intervalMs = 3_600_000): () => void`.

- [ ] **Step 1: Scrie testele care pică**

```ts
it('lost-2FA: request → confirm → 7 days → TOTP cleared, next login is onboarding stage', async () => { /* advance 7d, runMaintenance */ });
it('cancel from a logged-in device stops the reset', async () => { /* cancel, advance 7d, runMaintenance → totp still enabled */ });
it('reminders sent exactly once at day 3 and day 6', async () => { /* run maintenance at d1,d3,d3,d6,d6 → 2 reminder mails */ });
it('me.pendingTotpReset exposes effectiveAt', async () => { /* ... */ });
it('unverified accounts older than 7 days are deleted; verified kept', async () => { /* ... */ });
it('audit older than 90 days deleted', async () => { /* ... */ });
it('after reset, recovery/start works without TOTP (2FA not configured)', async () => { /* ... */ });
```

- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implementează. Migrația adaugă `reminder3_at` și `reminder6_at`.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(api): fluxul 2FA pierdut cu așteptare de 7 zile și joburi de întreținere"`.

---

### Task 11: API de sincronizare (push, pull, SSE)

**Files:**
- Create: `apps/api/src/sync/events.ts`, `apps/api/src/sync/service.ts`, `apps/api/src/sync/routes.ts`
- Modify: `apps/api/src/app.ts` (montează rutele și `SyncEvents` real)
- Test: `apps/api/test/sync.test.ts`

**Interfaces:**
- Consumes: `withUser` (Task 5), `requireSession('full')` (Task 7), schemele de sincronizare (Task 3).
- Produces:
  - `class SyncEvents { publish(userId: string, lastSeq: number): void; subscribe(userId: string, cb: (lastSeq: number) => void): () => void }`.
  - `pushChanges(db, userId, changes: Change[]): Promise<PushResponse>`:
    - într-o tranzacție `withUser`, cu `SELECT last_seq FROM users WHERE id=$1 FOR UPDATE`;
    - pentru fiecare schimbare: dacă seq-ul curent e egal cu `baseSeq` (sau rândul lipsește și `baseSeq = 0`), scrie cu `seq = ++last_seq` și `size = length(ct)`; altfel întoarce `conflict` cu versiunea curentă;
    - la final actualizează `users.last_seq` și apelează `events.publish`.
  - `pullChanges(db, userId, since, limit): Promise<PullResponse>`, ordonat după `seq`.
  - **Rute** (`full`):
    - `POST /api/sync/push`: rate limit 600 / min per utilizator; corp > 30 MB → 413 `payload_too_large`.
    - `GET /api/sync/pull?since&limit`.
    - `GET /api/sync/events`, prin `streamSSE`:
      - la conectare scrie `{event:'hello', data: String(lastSeq)}`;
      - la `publish` scrie `{event:'changed', data: String(lastSeq)}`;
      - la fiecare 25 s scrie `{event:'ping', data:''}`;
      - la `stream.onAbort` se dezabonează.

- [ ] **Step 1: Scrie testele care pică**

```ts
it('push new record → ok seq 1; pull since 0 returns it', async () => { /* ... */ });
it('stale baseSeq → conflict with current version, nothing written', async () => { /* ... */ });
it('seq is monotonic per user across pushes and independent between users', async () => { /* ... */ });
it('user B cannot pull or overwrite user A records (same id)', async () => {
  /* B pushes id of A's record with baseSeq 0 → creates B's own row; A's row unchanged */
});
it('tombstone: deleted true with null envelope', async () => { /* ... */ });
it('pull paginates with hasMore', async () => { /* 3 records, limit 2 → hasMore true, lastSeq 2 */ });
it('SyncEvents notifies subscribers of the same user only', () => { /* ... */ });
it('events endpoint responds text/event-stream with hello', async () => {
  /* read first chunk of res.body; expect 'event: hello' */
});
it('onboarding session gets 403 on sync routes', async () => { /* ... */ });
```

- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implementează.
- [ ] **Step 4:** `pnpm -F @terafolio/api test` (toată suita) → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(api): sincronizare push/pull cu conflicte și notificări SSE"`.

---

### Task 12: Scheletul aplicației web, tokenii de design, primitivele, shell-ul și textele

**Precondiție:** Task 2 aprobat (`docs/design/APPROVAL.md` există). Înainte de orice cod UI, citește `reference/craft-floor.md` din skill-ul impeccable, cum cere acesta.

**Files:**
- Create în `apps/web/`: `index.html` (`lang="ro"`, fără scripturi inline, meta `robots: noindex,nofollow`, `theme-color` din tokeni, `viewport-fit=cover`), `vite.config.ts` (proxy `/api` → `http://localhost:8787`)
- Create în `apps/web/src/`: `main.tsx`, `App.tsx`, `router.tsx`, `styles/tokens.css`, `styles/app.css`, `text/ro.ts`
- Create în `apps/web/src/ui/`: `Button.tsx`, `TextField.tsx`, `PasswordField.tsx`, `CodeInput.tsx`, `Dialog.tsx`, `Sheet.tsx`, `Toast.tsx`, `Banner.tsx`, `Spinner.tsx`
- Create în `apps/web/src/shell/`: `AppShell.tsx`, `nav.ts`, `useMediaQuery.ts`
- Test: `apps/web/src/ui/ui.test.tsx`, `apps/web/src/shell/shell.test.tsx`

**Interfaces:**
- Produces:
  - **Tokeni:** variabile CSS în `tokens.css`, din direcția aprobată (culori light/dark, spațieri, raze, umbre, tipografie, durate de mișcare). Tailwind v4 le preia prin `@theme`. Dark mode se activează cu `data-theme="dark"` pe `<html>`, iar valoarea `system` urmează `prefers-color-scheme`. Culorile fixe din design §3 sunt exportate ca tokeni `--status-*` și `--accpi-*`.
  - **Texte:** `t` din `text/ro.ts` (obiect imbricat de șiruri; funcțiile pentru plural și formatare sunt `fmtDate(d) → dd.mm.yyyy` și `fmtDateTime`).
  - **Primitive:**
    - `Button({variant:'primary'|'secondary'|'danger'|'ghost', ...})`;
    - `TextField`, `PasswordField` (comutator „Arată”);
    - `CodeInput({length: 6|8, onComplete(code)})` (acceptă paste, doar cifre, `inputMode="numeric"`, `autocomplete="one-time-code"`);
    - `Dialog`, `Sheet` (bottom sheet pe mobil, dialog pe desktop);
    - `toast(msg, {tone})` + `<ToastRegion/>` (`aria-live="polite"`);
    - `Banner({tone, action})`.
    - Toate sunt construite pe React Aria Components, cu `I18nProvider locale="ro-RO"`.
  - **Shell:**
    - `AppShell`: bară de navigare jos sub 1024px, cu safe-area (`env(safe-area-inset-bottom)`); sidebar colapsabil la ≥1024px (starea în `localStorage['terafolio.sidebar']`, doar boolean); zonă master-detail.
    - `nav.ts` exportă `NAV_ITEMS: {id, label, icon, to}[]`. **În etapa 1 conține doar `setari`.** Etapele următoare adaugă `biblioteca`, `calendar` și `rapoarte`, fără elemente „în curând”.

- [ ] **Step 1: Scrie testele care pică**

```tsx
it('CodeInput accepts pasted 8 digits and calls onComplete once', async () => { /* paste '12345678' → onComplete('12345678') */ });
it('CodeInput ignores non-digits', async () => { /* type 'a1b2' → value '12' */ });
it('Dialog traps focus and closes on Escape returning focus to trigger', async () => { /* ... */ });
it('toast renders in aria-live region', () => { /* ... */ });
it('AppShell renders bottom bar under 1024px and sidebar at >=1024px', () => { /* mock matchMedia */ });
it('ro.ts has no cedilla diacritics', () => expect(JSON.stringify(t)).not.toMatch(/[şţŞŢ]/));
```

- [ ] **Step 2:** `pnpm -F @terafolio/web test src/ui src/shell` → FAIL.
- [ ] **Step 3:** Implementează după direcția aprobată și craft-floor-ul impeccable. Folosește fonturile din Task 2 (`@font-face` cu `font-display: swap`, servite local).
- [ ] **Step 4:** Rulează → PASS.
  - `pnpm -F @terafolio/web build` → succes.
  - Verifică `dist/index.html`: nu conține `<script>` inline și nici `style=` inline.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): schelet, tokeni de design, primitive accesibile, shell responsive"`.

---

### Task 13: Stocarea locală (Dexie), seiful, HLC, coada de salvare, store-ul de entități

**Files:**
- Create în `apps/web/src/local/`: `db.ts`, `vault.ts`, `hlc.ts`, `save-queue.ts`, `entities.ts`, `device.ts`
- Test: `apps/web/src/local/local.test.ts` (`fake-indexeddb/auto`)

**Interfaces:**
- Consumes: Task 4 (`seal`, `open`, `importDek`, `dekProof`), Task 3 (`RecordPayload`, `aadRecord`, `PROFILE_*`).
- Produces:
  - **`db.ts`:** `localDb` (Dexie `terafolio`, v1), cu stocurile:
    - `records: 'id, dirty'`. Rând `RecordRow {id, seq: number, env: Envelope|null, deleted: boolean, dirty: 0|1, baseEnv: Envelope|null, baseSeq: number, baseDeleted: boolean}`;
    - `meta: 'key'` (`userId`, `email`, `deviceId`, `lastSeq`, `autoLockMin`);
    - `device: 'key'` (pachetul PIN, Task 16).
    - `wipeLocal(): Promise<void>` golește toate stocurile.
  - **`hlc.ts`:** `createHlc(deviceId: string, nowMs: () => number): { tick(): string; observe(remote: string): void }`.
    - Format: `${ms 15 cifre}-${counter 5 cifre}-${deviceId}`, comparabil lexicografic.
    - `observe` ridică ceasul intern la `max(local, remote)`.
  - **`vault.ts`:**
    - `vault.unlock({ userId, dekRaw }): Promise<void>`;
    - `vault.lock(): Promise<void>`: flush pe coada de salvare (timeout 2 s), `dekRaw.fill(0)`, eliberează cheia, golește store-ul de entități, crește `vault.epoch`, emite `onLock`;
    - `vault.isUnlocked()`, `vault.userId`;
    - `vault.encrypt(recordId, payload: RecordPayload): Promise<Envelope>` și `vault.decrypt(recordId, env): Promise<RecordPayload>`;
    - `vault.dekProof(): Promise<Uint8Array>`, `vault.withDekRaw<T>(fn: (raw) => Promise<T>): Promise<T>`;
    - `vault.onLock(cb): () => void`.
  - **`save-queue.ts`:** `saveQueue.schedule(payload: RecordPayload)` (debounce 400 ms per id) și `saveQueue.flush(): Promise<void>`.
    - Flush: criptează și scrie rândul cu `dirty: 1`. Dacă rândul existent nu era murdar, păstrează `env`-ul vechi ca `baseEnv`, plus `baseSeq` și `baseDeleted`. Apoi apelează `syncKick()`.
    - Listener-ele `visibilitychange` (hidden) și `pagehide` apelează `flush()`.
    - `setSyncKick(fn: () => void)` e setat de Task 14.
    - **Salvare eșuată** (excepție la criptare sau la scrierea în IndexedDB, de ex. `QuotaExceededError`):
      - payload-ul rămâne în coadă, în memorie, și se reîncearcă la următorul `flush` sau peste 5 s;
      - `useSaveStatus` (Zustand: `{ state: 'ok'|'error', message?: string }`) trece pe `error`;
      - shell-ul afișează un `Banner` persistent: „Modificările nu au putut fi salvate pe acest dispozitiv. Nu închide aplicația.”;
      - nu se scrie niciodată un rând gol sau trunchiat.
  - **`entities.ts`** (Zustand):
    - `useEntities` = `{ records: Map<string, RecordPayload>, put<D>(kind, id, patch: Partial<D>): void, remove(kind, id): void, hydrate(list: RecordPayload[]): void, reset(): void }`;
    - `put` ține la zi `fields[f] = hlc.tick()` pentru fiecare câmp schimbat, setează `updatedAt` și apelează `saveQueue.schedule`;
    - `selectProfile(state): ProfileData`, cu `PROFILE_DEFAULTS` când profilul lipsește.
  - **`device.ts`:** `getDeviceId(): Promise<string>` (creat o dată, în `meta`).
  - `loadAll(): Promise<void>` decriptează toate rândurile nedeleted în `useEntities.hydrate`.

- [ ] **Step 1: Scrie testele care pică**

```ts
it('put → 400ms debounce → one encrypted dirty row, no plaintext in IndexedDB', async () => {
  useEntities.getState().put('profile', PROFILE_ID, { therapistName: 'Ioana Pop' });
  await vi.advanceTimersByTimeAsync(399); expect(await localDb.records.count()).toBe(0);
  await vi.advanceTimersByTimeAsync(1);  await flushPromises();
  const row = await localDb.records.get(PROFILE_ID);
  expect(row!.dirty).toBe(1);
  expect(JSON.stringify(row)).not.toContain('Ioana');
});
it('flushes pending save on pagehide', async () => { /* put, dispatchEvent(new Event('pagehide')) before 400ms → row exists */ });
it('lock zeroes DEK, empties entity store and refuses decrypt', async () => {
  /* after lock: useEntities records.size 0; vault.decrypt rejects; captured dekRaw all zeros */
});
it('lock flushes queued edits before wiping', async () => { /* put then lock immediately → row exists */ });
it('decrypt with AAD of other record id fails', async () => { /* ... */ });
it('HLC: local edit after observing far-future remote sorts after it', () => {
  const h = createHlc('devA', () => 1_000);
  const remote = createHlc('devB', () => 9_999_999_999).tick();
  h.observe(remote);
  expect(h.tick() > remote).toBe(true);
});
it('HLC ticks are strictly increasing under a frozen clock', () => { /* 3 ticks same ms */ });
it('base snapshot kept only on first dirty write', async () => { /* synced row seq 5 → put twice → baseSeq 5, baseEnv = original env */ });
it('IndexedDB write failure keeps payload queued, reports error, retries and recovers', async () => {
  /* stub localDb.records.put to reject once with QuotaExceededError → useSaveStatus 'error', row unchanged;
     advance 5s → retry succeeds → useSaveStatus 'ok', row has new env */
});
```

- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implementează.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): stocare locală criptată, seif cu igienă de memorie, HLC, salvare cu debounce"`.

---

### Task 14: Motorul de sincronizare și îmbinarea pe trei căi

**Files:**
- Create în `apps/web/src/sync/`: `merge.ts`, `engine.ts`, `status.ts`
- Create: `apps/web/src/api/client.ts`
- Test: `apps/web/src/sync/merge.test.ts`, `apps/web/src/sync/engine.test.ts` (cu `FakeServer` care implementează contractul din Task 11 în memorie, în `apps/web/test/fake-server.ts`)

**Interfaces:**
- Consumes: Task 13 (`localDb`, `vault`, `useEntities`, `createHlc`, `setSyncKick`), Task 3 (scheme).
- Produces:
  - **`api/client.ts`:**
    - `api.post<T>(path, body, schema)`, `api.get<T>(path, schema)`: trimit `credentials: 'same-origin'`, validează cu Zod, aruncă `ApiError {status, code, retryAfterSec}` sau `NetworkError`;
    - `api.events(onChanged: (lastSeq: number) => void): () => void` (`EventSource('/api/sync/events')`).
  - **`merge3(base: RecordPayload|null, local: RecordPayload, remote: RecordPayload, longText: readonly string[], now: number): RecordPayload`.** Reguli pe câmp:
    - `local == base` → ia `remote`;
    - `remote == base` → ia `local`;
    - ambele schimbate și egale → valoarea comună;
    - ambele schimbate diferit → câștigă cel cu HLC mai mare. Dacă e un câmp din `longText`, pierzătorul intră în `conflicts` ca `{field, value, hlc, detectedAt: now}`.
    - `fields` = maximul HLC-urilor per câmp. `conflicts` = reuniunea, fără duplicate după `field|hlc`.
    - Ștergerea: `deletedHlc` câștigă doar dacă e mai mare decât toate HLC-urile câmpurilor editate de cealaltă parte.
    - Pentru `base == null` (ambele create offline): fiecare câmp diferit e tratat ca schimbat pe ambele părți.
  - **`SyncEngine`:** `new SyncEngine({ api, localDb, vault, entities, hlc })`.
    - `start()`: abonare SSE, interval de 60 s, `online`, `focus`, `setSyncKick(() => this.syncSoon())`.
    - `stop()`.
    - `syncNow(): Promise<void>`, rulat sub `navigator.locks.request('terafolio-sync', { ifAvailable: true })`; dacă alt tab ține lock-ul, iese imediat.
    - `syncSoon()`: debounce 1 s.
  - **Algoritmul `syncNow`:**
    1. **Pull** de la `meta.lastSeq`. Pentru fiecare înregistrare remote:
       - rând local curat → înlocuiește `env`, `seq` și `deleted`, apoi actualizează store-ul;
       - rând local murdar → `merge3(base, local, remote)` și scrie rezultatul tot murdar, cu `baseEnv = remote.envelope` și `baseSeq = remote.seq`;
       - `hlc.observe` pe toate HLC-urile remote.
    2. **Push** pe rândurile murdare (loturi de 200). `ok` → `seq`, `dirty: 0`, `baseEnv: null`. `conflict` → merge ca la pull și reîncearcă (cel mult 3 runde).
    3. Actualizează `meta.lastSeq`.
  - **`useSyncStatus`** (Zustand): `{ state: 'idle'|'syncing'|'offline'|'error', pending: number, lastSyncAt: number|null, error?: string }`.

- [ ] **Step 1: Scrie testele care pică**

```ts
// merge.test.ts — tabel de cazuri
it.each([
  ['remote-only change', { base: 'A', local: 'A', remote: 'B' }, 'B', 0],
  ['local-only change', { base: 'A', local: 'B', remote: 'A' }, 'B', 0],
  ['both same', { base: 'A', local: 'B', remote: 'B' }, 'B', 0],
  ['both differ short field → newer HLC wins, no conflict entry', { base: 'A', local: 'L', remote: 'R', remoteNewer: true, long: false }, 'R', 0],
  ['both differ long field → newer wins, loser in conflicts', { base: 'A', local: 'L', remote: 'R', remoteNewer: true, long: true }, 'R', 1],
])('%s', (_n, c, expected, conflicts) => { /* build payloads, merge3, assert */ });
it('edit after delete undeletes; delete after edit deletes', () => { /* ... */ });
it('conflicts are deduplicated on repeated merges', () => { /* ... */ });
// engine.test.ts
it('two devices offline edit different profile fields → both survive after sync', async () => { /* devices A,B with FakeServer */ });
it('same field edited on both → later HLC wins on both devices', async () => { /* ... */ });
it('server conflict on push is merged and re-pushed in same syncNow', async () => { /* ... */ });
it('network failure keeps rows dirty and sets state offline; next sync succeeds', async () => { /* ... */ });
it('only one tab syncs at a time (navigator.locks ifAvailable)', async () => {
  /* polyfill locks; two engines on same localDb; concurrent syncNow → FakeServer saw one push */
});
```

- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implementează.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): motor de sincronizare cu îmbinare pe trei căi, HLC și lock între taburi"`.

---

### Task 15: Interfața de înregistrare (cont → verificare → 2FA → coduri de rezervă → kit de recuperare PDF → PIN)

**Files:**
- Create în `apps/web/src/features/onboarding/`: `RegisterScreen.tsx`, `VerifyEmailScreen.tsx`, `Setup2faScreen.tsx`, `BackupCodesScreen.tsx`, `RecoveryKitScreen.tsx`, `SetPinScreen.tsx`, `onboarding-flow.ts`
- Create: `apps/web/src/local/pin.ts`, `apps/web/src/pdf/recovery-kit-pdf.tsx`, `apps/web/src/pdf/fonts.ts`, `apps/web/src/lib/download.ts`
- Test: `apps/web/src/features/onboarding/onboarding.test.tsx`, `apps/web/src/local/pin.test.ts`, `apps/web/src/pdf/recovery-kit-pdf.test.ts`

**Interfaces:**
- Consumes: Task 4 (`createAccountKeys`, `newRecoveryBundle`, `pinKek`, `wrapDek`, `unwrapDek`), Task 12 (UI), Task 13 (`vault`, `localDb`), `api`.
- Produces:
  - **`onboarding-flow.ts`:** `nextOnboardingStep(me: MeResponse, hasPin: boolean): '/inregistrare/verificare'|'/inregistrare/2fa'|'/inregistrare/kit-recuperare'|'/inregistrare/pin'|null`.
  - **Rute:** `/inregistrare`, `/inregistrare/verificare`, `/inregistrare/2fa` (după confirmare arată codurile de rezervă pe aceeași rută), `/inregistrare/kit-recuperare`, `/inregistrare/pin`.
  - **`pin.ts`:**
    - `setPin(pin: string): Promise<void>` cere seiful deblocat. Creează `pinSalt(16)` și, dacă lipsește, `deviceSecret(32)`. Scrie `device['pin'] = { wrappedDekPin, pinSalt, deviceSecret, failures: 0, lockedUntil: 0, userId }`.
    - `unlockWithPin(pin: string, now: number): Promise<{ status: 'ok' } | { status: 'wrong'; attemptsLeftBeforeCooldown: number } | { status: 'cooldown'; retryInMs: number } | { status: 'wiped' }>`.
      - La 5 și la 10 greșeli `failures` intră în cooldown de 30 s.
      - La 10 greșeli șterge pachetul și întoarce `wiped`.
      - Succesul resetează `failures` și apelează `vault.unlock`.
    - `hasPin(): Promise<boolean>`, `clearPin(): Promise<void>`.
  - **PDF-ul kitului:** `buildRecoveryKitPdf({ email, display, createdAt }): Promise<Blob>`.
    - Importă leneș `@react-pdf/renderer` (`pdf(<Doc/>).toBlob()`) și înregistrează fontul TTF din Task 2.
    - `fonts.ts` exportă `registerPdfFonts(src: { regular: string; bold: string }): void` (`Font.register`, idempotent). În browser, sursele vin din `import x from './fonts/….ttf?url'`; în testul Vitest (mediu `node`) se dau căi absolute de fișier.
    - Conținut: titlul „Kit de recuperare — Terafolio”, emailul, data (`dd.mm.yyyy`), codul în 8 grupuri mari, instrucțiunile de folosire și avertismentul „Fără parolă, fără acest cod și fără un dispozitiv autentificat, datele nu pot fi recuperate.”
  - **`download.ts`:** `downloadBlob(blob, filename)` (URL `blob:` + `<a download>`, revocat după folosire).
  - **Nume de fișiere:**
    - `Kit-recuperare-Terafolio-{yyyy-mm-dd}.pdf`;
    - `Coduri-rezerva-2FA-Terafolio.txt` (codurile, câte unul pe linie, plus antet explicativ).
  - **Fluxul:**
    1. **Înregistrare:** email, parolă (minimum 12 caractere, cu indicator de lungime, fără reguli de compoziție) și confirmarea parolei. Se apelează `createAccountKeys` (indicator „Se generează cheile…”), apoi `POST register`, apoi `vault.unlock`.
    2. **Verificare:** `CodeInput` de 8 cifre și „Retrimite codul” (cooldown de 60 s în UI).
    3. **2FA:** QR (`qrcode.toDataURL(otpauthUri)` într-un `<img>`), secretul afișat pentru introducere manuală și `CodeInput` de 6 cifre.
    4. **Coduri de rezervă:** descărcare `.txt` și buton de copiere. Bifa „Le-am salvat” activează „Continuă”.
    5. **Kit de recuperare:** se apelează `newRecoveryBundle`, apoi `POST recovery-code/rotate` (emailul trimite R). Butonul de descărcare PDF e obligatoriu, la fel bifa „Am salvat codul”.
    6. **PIN:** de două ori, 4–12 cifre, apoi `/setari/profil`.

- [ ] **Step 1: Scrie testele care pică**

```ts
it('nextOnboardingStep walks verify → 2fa → kit → pin → done', () => { /* table */ });
it('PIN: 5 wrong → cooldown 30s; 10 wrong → wiped', async () => {
  for (let i = 0; i < 5; i++) await unlockWithPin('0000', now);
  expect(await unlockWithPin('1234', now)).toMatchObject({ status: 'cooldown' });
  /* advance 30s, 5 more wrong → status 'wiped', hasPin() false */
});
it('PIN success resets failures and unlocks vault with same DEK', async () => { /* ... */ });
it('recovery kit PDF is a valid PDF and embeds the font file', async () => {
  const blob = await buildRecoveryKitPdf({ email: 'ana@example.com', display: 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-2345-6789', createdAt: new Date('2026-12-13') });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
  expect(new TextDecoder('latin1').decode(bytes)).toMatch(/\/FontFile2/);
});
it('recovery kit step cannot continue before download + checkbox', async () => { /* button disabled */ });
it('backup codes step cannot continue before checkbox', async () => { /* ... */ });
```

- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implementează după machetele aprobate, cu textele din `ro.ts`.
- [ ] **Step 4:** → PASS. Rulează `pnpm -F @terafolio/web build` și verifică că `@react-pdf/renderer` e într-un chunk separat, încărcat leneș.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): flux de înregistrare cu 2FA obligatoriu, coduri de rezervă, kit PDF și PIN"`.

---

### Task 16: Login, deblocare, poarta de autentificare, blocare și auto-blocare

**Files:**
- Create în `apps/web/src/features/auth/`: `LoginScreen.tsx`, `UnlockScreen.tsx`, `AuthGate.tsx`, `auth-state.ts`
- Create: `apps/web/src/lock/idle.ts`, `apps/web/src/lock/broadcast.ts`
- Test: `apps/web/src/features/auth/auth.test.tsx`, `apps/web/src/lock/lock.test.ts`

**Interfaces:**
- Consumes: Task 15 (`pin.ts`, `nextOnboardingStep`), Task 13 (`vault`, `localDb`, `wipeLocal`, `loadAll`), Task 14 (`SyncEngine`), Task 4 (`passwordKeys`, `unwrapDek`).
- Produces:
  - **`decideRoute(input: { online: boolean; me: MeResponse | 'unauthorized' | 'offline'; local: { userId?: string; hasPin: boolean } }): Route`.** Funcție pură, cu regulile:
    - `me === 'unauthorized'` → `/autentificare`;
    - `me.stage === 'onboarding'` → `nextOnboardingStep`;
    - `full` + `hasPin` + același `userId` → `/deblocare`;
    - `full` fără PIN, sau alt `userId` local → `/deblocare?mod=parola`;
    - offline cu PIN → `/deblocare`;
    - offline fără PIN → `/offline-prima-autentificare` (ecran cu mesajul „Ai nevoie de internet pentru prima autentificare pe acest dispozitiv.”).
  - **`LoginScreen`:**
    - pasul 1: email + parolă → `prelogin` → `passwordKeys` → `login` (fără TOTP);
    - la `totp_required`, pasul 2: TOTP de 6 cifre, cu link „Folosește un cod de rezervă”;
    - succes `full` → unwrap DEK, `vault.unlock`. Dacă `meta.userId` diferă de cel nou: `wipeLocal()` înainte. Apoi `loadAll`, `SyncEngine.start`, iar fără PIN → `/inregistrare/pin`;
    - erori afișate în română pentru `invalid_credentials` și `rate_limited` (cu minutele rămase).
  - **`UnlockScreen`:**
    - mod PIN: `unlockWithPin`, cu mesaje pentru `wrong`, `cooldown` (numărătoare inversă) și `wiped` (→ mod parolă);
    - mod parolă: `POST /auth/unlock` → unwrap. Dacă nu există PIN, urmează `/inregistrare/pin`.
    - Linkul „Am uitat parola” duce la `/recuperare`.
  - **`idle.ts`:** `startIdleLock({ minutes: () => number, onIdle: () => void, now?: () => number }): () => void`. Ascultă `pointerdown`, `keydown`, `touchstart`, `wheel`, `scroll`; verifică la fiecare 5 s; când `inactiv ≥ minutes * 60000`, apelează `onIdle`.
  - **`broadcast.ts`:** `broadcastLock()` și `onRemoteLock(cb): () => void` (`BroadcastChannel('terafolio-lock')`).
  - **La blocare** (`vault.onLock`): `SyncEngine.stop()`, navigare la `/deblocare`, remontarea arborelui React prin `key={vault.epoch}`, închiderea tuturor dialogurilor și `broadcastLock()`.
  - **Acțiunea „Blochează acum”** e în shell (meniul de cont).
  - **Persistență:** la prima deblocare se apelează `navigator.storage.persist()`.

- [ ] **Step 1: Scrie testele care pică**

```ts
it.each([
  ['unauthorized', { online: true, me: 'unauthorized', local: { hasPin: true } }, '/autentificare'],
  ['full + pin same user', { online: true, me: full('u1'), local: { userId: 'u1', hasPin: true } }, '/deblocare'],
  ['full + empty local (evicted storage)', { online: true, me: full('u1'), local: { hasPin: false } }, '/deblocare?mod=parola'],
  ['full + other user locally', { online: true, me: full('u2'), local: { userId: 'u1', hasPin: true } }, '/deblocare?mod=parola'],
  ['offline + pin', { online: false, me: 'offline', local: { userId: 'u1', hasPin: true } }, '/deblocare'],
  ['offline no pin', { online: false, me: 'offline', local: { hasPin: false } }, '/offline-prima-autentificare'],
])('%s', (_n, input, route) => expect(decideRoute(input as any)).toBe(route));
it('evicted storage: password unlock uses /auth/unlock (no TOTP) then pulls all records', async () => { /* FakeServer + MSW-like fetch stub */ });
it('idle lock fires after configured minutes, not before', () => { /* fake timers: 2 min default */ });
it('activity resets idle timer', () => { /* ... */ });
it('lock in one tab locks the other (BroadcastChannel)', async () => { /* two vault instances share channel */ });
it('after lock, no decrypted text remains in the DOM', async () => {
  /* render profile with 'Ioana Pop', lock → document.body.textContent not contain 'Ioana' */
});
```

- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implementează.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): login cu TOTP, deblocare PIN/parolă, poarta de rutare, auto-blocare"`.

---

### Task 17: Fluxuri de recuperare și ecranul de securitate

**Files:**
- Create în `apps/web/src/features/recovery/`: `ForgotPasswordScreen.tsx`, `Lost2faScreen.tsx`, `PendingTotpResetBanner.tsx`
- Create în `apps/web/src/features/settings/`: `SecurityScreen.tsx`, `ChangePasswordSheet.tsx`, `ChangePinSheet.tsx`, `DeviceResetSheet.tsx`, `Reconfigure2faSheet.tsx`, `RegenerateBackupCodesSheet.tsx`, `RegenerateRecoveryCodeSheet.tsx`
- Test: `apps/web/src/features/recovery/recovery.test.tsx`

**Interfaces:**
- Consumes: Task 4 (`parseRecoveryCode`, `recoveryKek`, `unwrapDek`, `rewrapForPassword`, `newRecoveryBundle`, `dekProof`), Task 13, Task 15 (`buildRecoveryKitPdf`, `setPin`, `downloadBlob`), Task 16.
- Produces:
  - **`/recuperare`** (`ForgotPasswordScreen`), pași în aceeași rută:
    1. email → `recovery/request`;
    2. codul de 8 cifre + R + TOTP sau cod de rezervă → `recovery/start` → `unwrapDek` cu R (eroare: „Cod de recuperare greșit.”);
    3. parolă nouă de două ori → `rewrapForPassword` + `newRecoveryBundle` → `recovery/complete` cu `requestId = crypto.randomUUID()`, generat o dată și refolosit la reîncercare;
    4. ecranul cu noul kit (PDF obligatoriu + bifă) → `vault.unlock` → PIN dacă lipsește.
    - La `NetworkError` în pasul 3: reîncearcă de până la 3 ori cu același corp.
  - **`/2fa-pierdut`** (`Lost2faScreen`): email → cod → `lost/confirm` → mesajul cu data efectivă (`dd.mm.yyyy, HH:mm`) și explicația celor 7 zile.
  - **`PendingTotpResetBanner`:** apare în shell când `me.pendingTotpReset` există, cu textul „A fost cerută dezactivarea 2FA. Se aplică pe {data}. Dacă nu ai fost tu, anulează acum.” și butonul „Anulează” (`lost/cancel`).
  - **`/setari/securitate`:**
    - schimbare parolă (cere parola curentă; `password/change` cu `dekProof`);
    - schimbare PIN (local, cere PIN-ul curent sau parola);
    - „Resetează parola de pe acest dispozitiv” (`device-reset/request` → cod → parolă nouă → `device-reset/complete`);
    - reconfigurare 2FA (TOTP curent sau cod de rezervă → `2fa/setup` → QR → `2fa/confirm` → coduri de rezervă noi);
    - regenerare coduri de rezervă;
    - „Generează un cod de recuperare nou” (`newRecoveryBundle` → `rotate` → PDF);
    - textul fix despre pierderea totală (design §5.4).

- [ ] **Step 1: Scrie testele care pică**

```ts
it('forgot password: wrong recovery code shows error and does not call complete', async () => { /* ... */ });
it('forgot password: network error on complete retries with same requestId', async () => {
  /* fetch stub fails once then 200; assert both bodies have identical requestId */
});
it('forgot password success shows new kit and requires download + checkbox', async () => { /* ... */ });
it('device reset never asks for the old password', async () => { /* ... */ });
it('pending TOTP reset banner cancels via API', async () => { /* ... */ });
```

- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implementează.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): recuperare prin email, 2FA pierdut, ecranul de securitate"`.

---

### Task 18: Ecranul de profil (prima entitate sincronizată), tema și indicatorul de sincronizare

**Files:**
- Create: `apps/web/src/features/settings/SettingsIndex.tsx`, `ProfileScreen.tsx`, `apps/web/src/shell/SyncIndicator.tsx`, `apps/web/src/theme/apply-theme.ts`
- Test: `apps/web/src/features/settings/profile.test.tsx`

**Interfaces:**
- Consumes: Task 13 (`useEntities`, `selectProfile`), Task 14 (`useSyncStatus`), Task 16 (auto-blocarea citește `autoLockMin`).
- Produces:
  - **`/setari`:** lista secțiunilor: Profil, Securitate. Etapa 5 adaugă restul.
  - **`/setari/profil`:**
    - câmpuri `therapistName`, `practiceName`, `defaultDurationMin`, `defaultFee` (RON), `autoLockMin` (radio 1/2/5/10, cu „implicit” la 2) și `theme` (Sistem/Luminos/Întunecat);
    - fiecare modificare apelează `put('profile', PROFILE_ID, patch)`;
    - `autoLockMin` se oglindește și în `meta.autoLockMin`, ca să fie disponibil înainte de deblocare.
  - **`applyTheme(theme: 'system'|'light'|'dark'): void`:** setează `data-theme` și `<meta name="theme-color">`.
  - **`SyncIndicator`:**
    - „Sincronizat”;
    - „Se sincronizează…”;
    - „Offline · N modificări în așteptare”;
    - „Eroare de sincronizare · Reîncearcă”.
    - Pe mobil e un punct în antet, cu sheet de detalii; pe desktop apare în sidebar.

- [ ] **Step 1: Scrie testele care pică**

```ts
it('editing therapist name updates store immediately and saves encrypted after 400ms', async () => { /* ... */ });
it('autoLockMin change updates meta.autoLockMin and idle lock uses it', async () => { /* ... */ });
it('theme dark sets data-theme=dark on html', () => { /* ... */ });
it('SyncIndicator shows pending count when offline', () => { /* set useSyncStatus state */ });
```

- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implementează după machete.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): profil sincronizat, temă light/dark, indicator de sincronizare"`.

---

### Task 19: PWA și servirea în producție

**Files:**
- Modify: `apps/web/vite.config.ts` (`VitePWA`), `apps/web/src/main.tsx` (`useRegisterSW`, prompt de actualizare)
- Create: `apps/web/src/shell/UpdatePrompt.tsx`
- Create: `apps/api/src/static.ts`, `apps/api/src/main.ts`, `apps/api/tsup.config.ts`
- Create: `scripts/dev.mjs`, `.env.example`
- Test: `apps/api/test/static.test.ts`

**Interfaces:**
- Consumes: `createApp` (Task 6), `runMigrations` și `bootstrapRoles` (Task 5), `startJobs` (Task 10).
- Produces:
  - **Configurare `VitePWA`:**
    - `registerType: 'prompt'`;
    - `manifest`: `name: 'Terafolio'`, `short_name: 'Terafolio'`, `lang: 'ro'`, `display: 'standalone'`, `start_url: '/'`, culorile din tokeni, iconițele din Task 2 (inclusiv maskable);
    - `workbox`: `globPatterns: ['**/*.{js,css,html,svg,png,woff2,ttf,wasm}']`, `navigateFallback: '/index.html'`, `navigateFallbackDenylist: [/^\/api\//]`;
    - fără `runtimeCaching` pentru `/api`: răspunsurile API nu se pun niciodată în cache.
  - **`UpdatePrompt`:** toast „Versiune nouă disponibilă” cu butonul „Actualizează” (`updateServiceWorker(true)`), afișat doar când nu există salvări în așteptare. Înainte de actualizare: `saveQueue.flush()`.
  - **`mountStatic(app, webDist)`:**
    - `/assets/*` → `Cache-Control: public, max-age=31536000, immutable`;
    - `/sw.js`, `/index.html`, `/manifest.webmanifest` → `no-cache`;
    - orice rută GET non-`/api` fără fișier corespunzător → `index.html` (fallback SPA).
    - Antetele de securitate se aplică pe toate.
  - **`main.ts`:** `loadConfig(process.env)` → `runMigrations(migratorUrl)` → `createDb(databaseUrl)` → `createApp` + `mountStatic` → `serve({ fetch: app.fetch, port })` → `startJobs`. Shutdown curat la SIGTERM.
  - **`scripts/dev.mjs`** (`pnpm dev`):
    - pornește `EmbeddedPostgres` persistent în `.data/pg` (port 54320) → `bootstrapRoles` → migrații;
    - pornește `tsx watch apps/api/src/main.ts` (env din `.env.development`, `MAIL_TRANSPORT=file`, `MAIL_FILE_DIR=.data/mail`, `PUBLIC_ORIGIN=http://localhost:5173`, `MIN_KDF_MEMORY=65536`) și `vite`;
    - la fiecare email salvat, afișează în consolă „Email salvat: .data/mail/…”.
  - **`.env.example`:** toate variabilele din Task 6, cu comentarii în română. Secretele se generează cu `node -e "console.log(crypto.randomBytes(32).toString('base64url'))"`.

- [ ] **Step 1: Scrie testele care pică** (rulează pe un `webDist` de test creat în `beforeAll` cu `index.html` și `assets/app-abc123.js`)

```ts
it('serves index.html for client routes with CSP', async () => { /* GET /setari/profil → 200 text/html, CSP header exact */ });
it('hashed assets are immutable', async () => { /* GET /assets/app-abc123.js cache-control immutable */ });
it('sw.js is no-cache', async () => { /* ... */ });
it('api 404 stays JSON, not index.html', async () => { /* GET /api/nope → 404 json */ });
```

- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implementează.
- [ ] **Step 4: Verifică**
  - Testele → PASS.
  - `pnpm build` (web + api) → succes; `dist` conține `sw.js` și `manifest.webmanifest`.
  - `pnpm dev`, apoi `curl http://localhost:8787/api/healthz` → `{"ok":true}`.
- [ ] **Step 5: Commit** — `git commit -m "feat: PWA offline, servire statică cu antete, scriptul de dezvoltare"`.

---

### Task 20: Docker Compose (dezvoltare), Dockerfile, README

**Files:**
- Create: `apps/api/Dockerfile` (multi-stage; build cu `node:26-slim` și pnpm; runtime `node:26-slim`, utilizator neprivilegiat, care copiază `apps/api/dist`, `apps/api/drizzle` și `apps/web/dist`)
- Create: `docker-compose.yml`:
  - `postgres:17-alpine`, cu volum și `docker/postgres-init/01-roles.sh` (creează `terafolio_app` cu parola `TERAFOLIO_APP_PASSWORD`);
  - `axllent/mailpit` (porturile 8025 și 1025);
  - `api` (build, port 8787, `MAIL_TRANSPORT=smtp`, `SMTP_URL=smtp://mailpit:1025`, `PUBLIC_ORIGIN=http://localhost:8787`, `depends_on` cu healthcheck).
- Create: `.dockerignore`, `README.md` (în română: cerințe, `pnpm dev`, `docker compose up --build`, teste, structura proiectului, link la design și plan)

- [ ] **Step 1:** Scrie fișierele.
- [ ] **Step 2: Verifică.**
  - Dacă `docker` lipsește, instalează-l: `winget install -e --id Docker.DockerDesktop --silent --accept-package-agreements --accept-source-agreements`.
  - Dacă instalarea cere WSL sau o repornire care nu se poate face acum, **oprește acest pas și raportează utilizatorului** ce s-a verificat și ce nu. Nu marca task-ul complet.
  - Cu Docker disponibil:
    - `docker compose config` → fără erori;
    - `docker compose up --build -d`, apoi `curl http://localhost:8787/api/healthz` → `{"ok":true}`;
    - `http://localhost:8025` (Mailpit) răspunde;
    - `docker compose down`.
- [ ] **Step 3: Commit** — `git commit -m "chore: Docker Compose pentru dezvoltare, Dockerfile, README"`.

---

### Task 21: Suita E2E (Playwright, pe build-ul de producție)

**Files:**
- Create: `apps/e2e/package.json` (`@terafolio/e2e`), `apps/e2e/playwright.config.ts`, `apps/e2e/server.mjs`
- Create în `apps/e2e/fixtures/`: `mail.ts`, `totp.ts`, `csp.ts`
- Create în `apps/e2e/tests/`: `onboarding.spec.ts`, `login.spec.ts`, `recovery.spec.ts`, `lock.spec.ts`, `offline.spec.ts`, `two-devices.spec.ts`

**Interfaces:**
- Consumes: aplicația construită în Task 19.
- Produces:
  - **`server.mjs`:**
    - pornește `EmbeddedPostgres` neperistent (port 54330) → bootstrap → migrații;
    - pornește `node apps/api/dist/main.js` cu `PORT=8787`, `PUBLIC_ORIGIN=http://localhost:8787`, `MAIL_TRANSPORT=file`, `MAIL_FILE_DIR=apps/e2e/.mail`, `WEB_DIST=apps/web/dist`.
    - Config Playwright: `webServer.command: 'node server.mjs'`, `url: 'http://localhost:8787/api/healthz'`; proiecte `chromium-mobile` (390×844) și `chromium-desktop` (1440×900).
  - **Fixtures:**
    - `readMail(tag, to): Promise<{ text }>`: așteaptă până la 5 s ultimul fișier;
    - `codeFrom(text, digits)`;
    - `recoveryCodeFrom(text)`;
    - `totpNow(secret)` (otpauth);
    - fixture-ul `csp`, automat pe toate testele: colectează evenimentele `securitypolicyviolation` (prin `page.addInitScript`) și erorile din consolă, iar la `afterEach` aserționează că lista e goală.
  - Helper `onboard(page, email): Promise<{ password, totpSecret, backupCodes, recoveryCode }>`: parcurge fluxul prin UI.

- [ ] **Step 1: Scrie specificațiile**
  - `onboarding.spec`: înregistrare → cod din email → QR și secret (citit din textul afișat) → TOTP → coduri de rezervă (descărcare + bifă) → kit (descărcarea produce un PDF care începe cu `%PDF-`; emailul `recovery_kit` conține un cod în formatul R) → PIN → `/setari/profil` vizibil.
  - `login.spec`:
    - logout → login cu parola → apare pasul TOTP; TOTP greșit → eroare; TOTP corect → `/setari/profil`;
    - un cod de rezervă funcționează o singură dată.
  - `recovery.spec`:
    - setează numele terapeutului la „Ioana Pop” → logout → „Am uitat parola” → cod + R + TOTP → parolă nouă → kit nou;
    - profilul arată tot „Ioana Pop”;
    - parola veche e refuzată, iar R-ul vechi e refuzat la o nouă recuperare.
  - `lock.spec`:
    - auto-blocare la 1 minut (`page.clock.fastForward('01:05')`) → ecranul de deblocare, iar textul „Ioana Pop” nu mai e în DOM;
    - 5 PIN-uri greșite → mesaj de cooldown 30 s;
    - încă 5 greșite → mod parolă;
    - deblocare cu parola, fără TOTP.
  - `offline.spec`: după prima încărcare, `context.setOffline(true)` → reload → shell încărcat din service worker → deblocare cu PIN → editare de profil → indicatorul arată „Offline · 1 modificare în așteptare” → `setOffline(false)` → „Sincronizat”.
  - `two-devices.spec`: două contexte (A, B) cu același cont.
    - A offline schimbă `practiceName`, B online schimbă `therapistName`. A revine online → ambele valori pe ambele dispozitive.
    - Ambele schimbă `therapistName`, B ultimul → valoarea lui B pe ambele.
- [ ] **Step 2: Rulează**
  - `pnpm build && pnpm -F @terafolio/e2e test` → toate PASS pe ambele proiecte, fără încălcări CSP.
  - Prima rulare instalează Chromium: `pnpm -F @terafolio/e2e exec playwright install chromium`.
- [ ] **Step 3:** Repară cauzele (nu testele) pentru orice eșec, apoi rulează din nou până la verde.
- [ ] **Step 4: Commit** — `git commit -m "test(e2e): onboarding, login, recuperare, blocare, offline, două dispozitive, CSP"`.

---

### Task 22: Revizia de finisare impeccable, auditul și DESIGN.md

- [ ] **Step 1:** Invocă **impeccable** pentru revizia de finisare a suprafețelor construite în etapa 1, conform liniei FINISH din direction contract. Suprafețele:
  - înregistrare (toți pașii);
  - login/TOTP;
  - deblocare PIN/parolă;
  - recuperare;
  - 2FA pierdut și bannerul;
  - setări, securitate, profil;
  - shell-ul mobil/desktop, light/dark.
  - Verifică vizual cu `impeccable shot` la 390×844 și 1440×900, în light și dark.
- [ ] **Step 2:** Rulează `impeccable audit` (a11y, performanță, responsive) pe aceleași suprafețe și repară toate constatările materiale.
- [ ] **Step 3:** Documentarea impeccable scrie `DESIGN.md` din lumea construită.
- [ ] **Step 4: Verifică** — `pnpm verify` + `pnpm -F @terafolio/e2e test` → verde, fără regresii.
- [ ] **Step 5: Commit** — `git commit -m "design: revizie de finisare impeccable, audit și DESIGN.md"`.

---

### Task 23: Revizia de securitate a etapei

- [ ] **Step 1:** Rulează o revizie de securitate pe întregul cod al etapei (skill-ul `security-review` sau agentul `ecc:security-reviewer`). Puncte obligatorii:
  - niciun secret, R, cod sau `authKey` în loguri sau URL-uri;
  - RLS pe toate tabelele de date;
  - rate limit pe toate rutele de autentificare;
  - `Origin` verificat;
  - CSP fără excepții;
  - comparații în timp constant;
  - fără enumerare de conturi (prelogin, recovery/request, 2fa/lost/request);
  - memoria seifului curățată la blocare;
  - IndexedDB fără text în clar.
- [ ] **Step 2:** Repară constatările critice și importante, fiecare cu un test care o fixează. Notează constatările minore în `docs/SECURITY-NOTES.md` pentru etapa 5.
- [ ] **Step 3: Verifică** — `pnpm verify` + E2E → verde.
- [ ] **Step 4: Commit** — `git commit -m "security: revizia etapei 1 și remedieri"`.
