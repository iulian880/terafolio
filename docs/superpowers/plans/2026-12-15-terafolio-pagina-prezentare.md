# Terafolio: pagina de prezentare și noul nume, plan de implementare

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un psihoterapeut care deschide aplicația pe un dispozitiv pe care nu a existat niciodată un cont vede pagina de prezentare `/bun-venit` (compoziția „Raftul cu dosare”). Numele vizibil al aplicației devine „Terafolio”.

**Architecture:**
- Pagina e o rută a aplicației React existente, încărcată separat prin `lazy` din react-router, cu CSS propriu.
- `decideRoute` primește un semn local „aici a fost un cont”, păstrat în `localStorage`. Semnul supraviețuiește ieșirii și dispare la ștergerea contului.
- Redenumirea atinge doar textele vizibile, nu identificatorii interni.

**Tech Stack:** Vite 8 + React 19 + react-router 8 (data mode, `createBrowserRouter`), Vitest + Testing Library, Playwright, Hono API (Node), CSS simplu cu tokenurile din `src/styles/tokens.css`.

**Spec:** `docs/superpowers/specs/2026-12-15-terafolio-pagina-prezentare-design.md`

## Global Constraints

- **CSP strict:** fără `style=` inline, fără `<style>` injectat, fără scripturi inline. CSS-ul paginii e un fișier `.css` importat de componenta încărcată separat.
- **Fonturi:** doar Literata, Source Sans 3, Source Code Pro, cele găzduite local. Fără Google Fonts, fără analytics, fără resurse externe.
- **Româna** cu ș/ț cu virgulă (U+0219/U+021B). `pnpm verify` rulează și verificarea de diacritice.
- **WCAG 2.2 AA:** ținte de cel puțin 44px pe mobil, navigare completă din tastatură, `prefers-reduced-motion` respectat.
- **DESIGN.md** („Atelier Pânză de Carte & Alamă”):
  - un singur buton verde (pine) principal per ecran;
  - alama doar pentru linkuri și ornamente;
  - fără etichete mici cu majuscule spațiate, fără umbre dure decalate, fără dungi laterale colorate.
- **Texte fixate de spec, copiate exact:**
  - titlu: „Tot cabinetul tău, într-un loc sigur și accesibil de oriunde.” A doua parte, începând cu „într-un loc…”, e în pine.
  - buton principal: „Creează cont gratuit”;
  - link secundar: „Vezi cum îți protejează datele”;
  - în antet: „Am deja cont”;
  - preț: „Gratuit cât timp aplicația e în beta.”;
  - autor: „Construit de Iulian Petcu, dezvoltator, pentru psihoterapeuții din România.”;
  - link pe autentificare: „Ce este Terafolio?”
- **Afirmații de securitate:** numai cele din spec §6. Fără „GDPR” ca certificare și fără promisiuni despre perioada de după beta.
- **Identificatori care NU se schimbă:** *(Înlocuit la 2026-12-24: și identificatorii de mai jos au primit numele nou, cu datele existente păstrate. Vezi `docs/redenumire-terafolio.md`.)*
  - `BACKUP_FORMAT`, `BACKUP_AAD`;
  - numele IndexedDB `dosare-clienti`;
  - prefixele `dc-`, `@dc/*`;
  - UID-urile ICS `@dosare-clienti.local` (schimbarea lor ar dubla evenimentele la reimport);
  - numele proiectului Docker, folderul `dosare-clienti-server/`;
  - documentele vechi din `docs/`.
- Comenzi: `pnpm exec`, nu npx. Prettier doar pe fișierele sarcinii. Commit-uri pe ramura `feat/terafolio-prezentare`, la final merge local în `main`.
- E2E servește `apps/web/dist` deja construit, deci `pnpm build` înainte de `pnpm -F @dc/e2e test`.

## Review Focus

1. **`localStorage` indisponibil sau care aruncă excepții** (Safari privat, stocare blocată): `boot()` nu trebuie să cadă în `/indisponibil`. Semnul se citește ca „fals”, iar vizitatorul vede prezentarea. Test în Task 2.
2. **Tab-uri multiple:** în tab-ul A se apasă „Ieșire” sau se șterge contul, iar tab-ul B e pe `/bun-venit`. Gate-ul nu trebuie să intre în buclă de redirecționări. Test în Task 2: gate-ul permite `/inregistrare` și `/autentificare` când ținta e `/bun-venit`.
3. **Vizitator nou care intră direct pe un link adânc** (`/biblioteca/x`, `/setari/profil`): ajunge pe `/bun-venit`, nu pe autentificare și nu într-o pagină goală. Test în Task 2.
4. **Raftul folosit doar din tastatură sau cu cititor de ecran:** săgețile mută selecția, Home/End merg la capete, panoul are numele filei. Test în Task 3.
5. **Ecran îngust (320px) sau mod întunecat:** fără derulare orizontală a paginii, contrast AA în ambele teme. Verificat de captura cu axe din Task 4.

---

### Task 1: Redenumirea vizibilă în „Terafolio”

**Files:**
- Modify:
  - `apps/web/index.html:11` (`<title>`)
  - `apps/web/vite.config.ts:14-15` (manifest `name`, `short_name` = `'Terafolio'`)
  - `apps/web/public/icons/icon.svg:1` (`aria-label="Terafolio"`)
  - `apps/web/src/text/ro.ts`: `app.name`, `kit.title` („Kit de recuperare — Terafolio”), cele două texte de backup de la liniile 61 și 76 („backup Terafolio”)
  - `apps/web/src/local/backup.ts:87`: `Backup-Terafolio-${today}.json`
  - `apps/web/src/features/onboarding/BackupCodesScreen.tsx:41`: `Coduri-rezerva-2FA-Terafolio.txt`
  - `apps/web/src/features/onboarding/RecoveryKitScreen.tsx:24`: prefixul `Kit-recuperare-Terafolio-`
  - `apps/web/src/lib/ics-export.ts:124`: `PRODID:-//Terafolio//Calendar//RO` (UID-urile rămân)
  - `apps/api/src/auth/totp.ts:29`: `TOTP_ISSUER = 'Terafolio'`
  - `apps/api/src/mail/templates.ts:7`: `APP_NAME = 'Terafolio'`
  - `apps/api/src/config.ts:36`: `'Terafolio <no-reply@terafolio.local>'`
  - `README.md:1` (titlul și prima frază de prezentare)
  - `PRODUCT.md:19,49`: numele produsului devine „Terafolio”, cu o notă: „fost «Dosare clienți» până la 2026-12-15”
- Test:
  - Create `apps/web/src/text/brand.test.ts`
  - Modify `apps/web/src/local/backup.test.ts:394`, `apps/web/src/lib/ics-and-csv.test.ts:249`
  - Modify `apps/api/test/auth.totp-login.test.ts:74`, `apps/api/test/skeleton.test.ts:181`, `apps/api/test/mail.test.ts`
  - Modify `apps/e2e/tests/settings-backup.spec.ts:54`

**Interfaces:**
- Produces: `t.app.name === 'Terafolio'`. Tasks 2–4 citesc numele de aici, nu îl scriu de mână.

- [ ] **Step 1: Scrie testele care pică**
  - `brand.test.ts`, cu `fs.readFileSync` relativ la `import.meta.url`:
    - `it('names the app Terafolio')`: `expect(t.app.name).toBe('Terafolio')`;
    - `index.html` conține `<title>Terafolio</title>`;
    - `vite.config.ts` conține `name: 'Terafolio'` și `short_name: 'Terafolio'`;
    - `public/icons/icon.svg` conține `aria-label="Terafolio"`;
    - `JSON.stringify(t)` nu conține `Dosare clienți`.
  - Actualizează așteptările existente:
    - `backupFilename('2026-12-14')` → `'Backup-Terafolio-2026-12-14.json'`;
    - ICS `PRODID:-//Terafolio//Calendar//RO\r\n`; UID-urile din test rămân `@dosare-clienti.local`;
    - issuer TOTP `'Terafolio'`;
    - `from` implicit `'Terafolio <no-reply@terafolio.local>'`.
  - În `mail.test.ts`: `it('puts Terafolio in every subject')`. Pentru fiecare șablon exportat, subiectul se termină cu `— Terafolio`.
  - E2E `settings-backup.spec.ts:54`: regex `/^Backup-Terafolio-\d{4}-\d{2}-\d{2}\.json$/`.

- [ ] **Step 2: Rulează și confirmă că pică**
  Run: `pnpm -F @dc/web exec vitest run src/text/brand.test.ts src/local/backup.test.ts src/lib/ics-and-csv.test.ts` și `pnpm -F @dc/api exec vitest run test/auth.totp-login.test.ts test/skeleton.test.ts test/mail.test.ts`
  Expected: FAIL. Valorile primite conțin „Dosare clienți” / „dosare-clienti”.

- [ ] **Step 3: Fă înlocuirile din lista Files.** Nu atinge niciun identificator din Global Constraints.

- [ ] **Step 4: Rulează din nou și apoi `pnpm verify`**
  Expected: toate testele trec. Apoi `git grep -n "Dosare clienți" -- apps/web/src apps/web/index.html apps/web/vite.config.ts apps/web/public apps/api/src` nu întoarce nimic.

- [ ] **Step 5: Commit** `feat(brand): aplicația se numește Terafolio`

---

### Task 2: Ruta `/bun-venit`, semnul „aici a fost un cont” și garda

**Files:**
- Create:
  - `apps/web/src/local/had-account.ts`
  - `apps/web/src/features/landing/LandingScreen.tsx`: stub temporar cu un `<h1>` din `t.app.name`, înlocuit în Task 3
- Modify:
  - `apps/web/src/features/auth/auth-state.ts`: `Input.local`, `decideRoute`, `boot`, `openVault`, `accountDeleted`
  - `apps/web/src/features/auth/AuthGate.tsx`: `publicPaths` și condiția `allowed`
  - `apps/web/src/router.tsx`: rută leneșă
  - `apps/web/src/features/auth/LoginScreen.tsx`: link „Ce este Terafolio?” în `.entry-links`
  - `apps/web/src/text/ro.ts`: `auth.whatIs: 'Ce este Terafolio?'`
- Test:
  - Modify `apps/web/src/features/auth/auth.test.tsx`
  - Modify `apps/web/src/features/settings/account.test.tsx:107,149` (`/autentificare` → `/bun-venit`)
  - Create `apps/web/src/local/had-account.test.ts`
  - Modify `apps/e2e/tests/account-delete.spec.ts`: așteptările de după ștergere devin `/bun-venit$/` la liniile 77, 93, 98, 133, 136; `goto('/autentificare')` rămâne

**Interfaces:**
- Produces:
  - `HAD_ACCOUNT_KEY = 'dc-a-avut-cont'`
  - `hadAccountHere(): boolean`: citește cheia; orice excepție înseamnă `false`
  - `markHadAccount(): void` și `forgetHadAccount(): void`: înghit excepțiile
  - `Input.local.hadAccount?: boolean`
  - `decideRoute`: `me === 'unauthorized'` → `local.userId || local.hadAccount ? '/autentificare' : '/bun-venit'`
  - ruta `{ path: 'bun-venit', lazy: { Component: async () => (await import('./features/landing/LandingScreen')).LandingScreen } }`, copil al `AuthGate`, așezată înainte de `'*'`
  - export numit `LandingScreen(): JSX.Element` în `features/landing/LandingScreen.tsx`
- Consumes: `t.app.name` (Task 1).

- [ ] **Step 1: Scrie testele care pică**
  - `had-account.test.ts`:
    - cheia lipsă → `false`;
    - după `markHadAccount()` → `true`;
    - după `forgetHadAccount()` → `false`;
    - cu `vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error() })` → `false`, fără excepție;
    - la fel pentru `setItem`, iar `markHadAccount` nu aruncă.
  - `auth.test.tsx`, tabelul `it.each`:
    - adaugă `['unauthorized', false, undefined, '/bun-venit']`;
    - adaugă un caz separat: `decideRoute({ online: true, me: 'unauthorized', local: { hasPin: false, hadAccount: true } })` → `'/autentificare'`;
    - rândul existent cu `'u1'` rămâne `/autentificare`.
  - `it('keeps the had-account mark after logout')`: după fluxul existent de `logout()` (testul de la linia ~94), `hadAccountHere()` e `true` și ruta e `/autentificare`.
  - `it('marks the device when a vault opens')`: după `openVault(...)` din fluxul existent cu parolă, `hadAccountHere()` e `true`.
  - `account.test.tsx`: după ștergere, ruta e `/bun-venit` și `hadAccountHere()` e `false`.
  - `it('boot sends a brand-new device to the landing page')`:
    - `api.get` respinge cu `ApiError` 401, iar `localStorage` e gol;
    - după `boot()`, ruta e `/bun-venit`;
    - cu `localStorage` care aruncă, ruta e tot `/bun-venit`, nu `/indisponibil`.
  - `it('lets a landing visitor open register, login and recovery')`:
    - randează `routes` cu `createMemoryRouter`, pornind de la `/inregistrare`, cu sesiunea `route: '/bun-venit'`;
    - URL-ul rămâne `/inregistrare`;
    - pornind de la `/biblioteca/x`, URL-ul devine `/bun-venit`.
  - `it('login offers a link to the landing page')`: pe `/autentificare` există `getByRole('link', { name: 'Ce este Terafolio?' })` cu `href="/bun-venit"`.

- [ ] **Step 2: Rulează și confirmă că pică**
  Run: `pnpm -F @dc/web exec vitest run src/local/had-account.test.ts src/features/auth src/features/settings/account.test.tsx`
  Expected: FAIL. Modulul `had-account` lipsește, iar ruta e `/autentificare` acolo unde se așteaptă `/bun-venit`.

- [ ] **Step 3: Implementează**
  - modulul `had-account.ts`;
  - în `boot`: `hadAccount: Boolean(userId) || hadAccountHere()` în `local`;
  - în `openVault`: `markHadAccount()` după `vault.unlock(...)` reușit;
  - în `accountDeleted`: `forgetHadAccount()` după `wipeLocal()`, iar `set({ route: '/bun-venit', me: null })`;
  - în `AuthGate`: `publicPaths` primește `'/bun-venit'`. Condiția `allowed` acceptă `publicPaths` și când `targetRoute === '/bun-venit'`. Restul gărzii rămâne neschimbat;
  - ruta leneșă și linkul din `LoginScreen`.

- [ ] **Step 4: Rulează testele, apoi `pnpm verify`.** Expected: PASS, tot setul web.

- [ ] **Step 5: Commit** `feat(prezentare): ruta /bun-venit pentru dispozitivele fără cont`

---

### Task 3: Pagina de prezentare (raftul cu dosare)

**Files:**
- Create:
  - `apps/web/src/features/landing/landing-text.ts`: tot textul paginii, ca să stea în bucata încărcată separat
  - `apps/web/src/features/landing/Shelf.tsx`
  - `apps/web/src/features/landing/landing.css`
  - `apps/web/.impeccable/surfaces/` brief prin `surface-brief write`; nu se livrează în build
- Modify: `apps/web/src/features/landing/LandingScreen.tsx` (înlocuiește stub-ul)
- Test: Create `apps/web/src/features/landing/landing.test.tsx`

**Interfaces:**
- Consumes:
  - `LandingScreen` (export numit, Task 2);
  - `t.app.name` (Task 1);
  - tokenurile din `src/styles/tokens.css`: `--color-primary`, `--color-brass`, `--color-surface`, `--color-rail`, `--color-ink`, `--color-ink-muted`, `--color-border` și celelalte.
- Produces:
  - `BINDERS: readonly { id: 'protocol' | 'programari' | 'plati' | 'scale' | 'supervizare' | 'securitate'; spine: string; title: string; body: string }[]` în `landing-text.ts`, în această ordine;
  - `<Shelf binders={BINDERS} />` cu stare internă; deschis inițial e `'protocol'`;
  - id-ul secțiunii de securitate e `protectie`. Linkul „Vezi cum îți protejează datele” are `href="#protectie"`.

- [ ] **Step 1: Pregătirea de design (impeccable)**
  - rulează `impeccable context --target src/features/landing/LandingScreen.tsx` și citește `reference/new-work.md` și `reference/craft-floor.md`;
  - scrie contractul de direcție cu `impeccable surface-brief write src/features/landing/LandingScreen.tsx <body>`:
    - THESIS, OWN-WORLD, STORY, FIRST VIEWPORT;
    - FORM cu `seed:fd791051d2a2a9f2`;
    - FINISH, cu macheta `.impeccable/mocks/decision/shelf.html` ca referință aleasă;
    - modul `persuade`;
    - interacțiunea-semnătură e „trage un dosar de pe raft”;
  - recitește brief-ul și verifică cele șase blocuri și referința seed.

- [ ] **Step 2: Scrie testele care pică** (`landing.test.tsx`, randare în `createMemoryRouter` cu ruta `/bun-venit`):
  - `it('shows the headline, CTA and beta line')`:
    - `getByRole('heading', { level: 1 })` are textul exact al titlului;
    - linkul „Creează cont gratuit” are `href="/inregistrare"`;
    - „Am deja cont” are `href="/autentificare"`;
    - textul „Gratuit cât timp aplicația e în beta.” e prezent;
    - corpul paginii nu conține `pentru totdeauna`, `după beta`, `GDPR`, `certificat`.
  - `it('opens a binder from the shelf')`:
    - `getByRole('tablist')` are 6 `tab`; `Protocol ACCPI` are `aria-selected="true"`;
    - click pe `Plăți` → `Plăți` devine selectat, iar `getByRole('tabpanel')` are numele accesibil `Plăți`.
  - `it('moves through binders with the keyboard')`:
    - focus pe fila selectată, `ArrowRight` → următoarea e selectată și are focus;
    - `End` → `Securitate`; `Home` → `Protocol ACCPI`;
    - `ArrowLeft` din prima merge la ultima;
    - doar fila selectată are `tabIndex=0`.
  - `it('links to the protection section')`: linkul „Vezi cum îți protejează datele” are `href="#protectie"`, iar elementul `#protectie` există și are un heading.
  - `it('credits the developer')`: textul de autor e prezent exact.

- [ ] **Step 3: Rulează și confirmă că pică**
  Run: `pnpm -F @dc/web exec vitest run src/features/landing`
  Expected: FAIL, pentru că stub-ul nu are elementele cerute.

- [ ] **Step 4: Construiește pagina**
  - urmează macheta aleasă și spec §5: primul ecran, apoi secțiunile 1–5 de dedesubt, pe telefon raftul ca șir orizontal de cotoare;
  - `<Shelf>` e un tablist cu taburi mutate din săgeți (roving tabindex); panoul e legat prin `aria-controls` / `aria-labelledby`;
  - dosarul scos alunecă vertical în 200–320 ms, cu `transform` și `opacity`; fără animație sub `prefers-reduced-motion: reduce`;
  - desenul conținutului dosarelor e doar în CSS și text, fără imagini sau capturi;
  - modul întunecat se face prin tokenuri;
  - un singur buton pine pe ecran. CTA-ul final e în altă secțiune, sub primul ecran.

- [ ] **Step 5: Rulează testele, apoi verifică vizual**
  - Run: `pnpm -F @dc/web exec vitest run src/features/landing` → PASS;
  - pornește `pnpm -F @dc/web dev` și rulează `impeccable shot http://localhost:5173/bun-venit --viewport 1440x900,390x844` (cu `localStorage` gol);
  - compară cu macheta și corectează într-un singur lot ce se vede greșit.

- [ ] **Step 6: `pnpm verify`, apoi commit** `feat(prezentare): pagina Terafolio cu raftul de dosare`

---

### Task 4: E2E, captură, revizia de design și DESIGN.md

**Files:**
- Create: `apps/e2e/tests/landing.spec.ts`
- Modify:
  - `apps/e2e/capture/surfaces.capture.ts`: un test nou, `capture the landing surface`
  - `apps/web/DESIGN.md`: numele și componentele noi, scrise de documenter
- Test: cele de mai sus.

**Interfaces:**
- Consumes: ruta `/bun-venit`, textele fixate (Global Constraints), fixture-urile `../fixtures/csp` (`test`, `expect`) și `../fixtures/flow` (`onboard`, `profile`, `logout`).

- [ ] **Step 1: Scrie testele E2E** (`landing.spec.ts`, cu fixture-ul CSP)
  - `test('a new visitor lands on the presentation and can start registering')`:
    - `goto('/')` → URL `/bun-venit$/`;
    - heading-ul cu titlul exact e vizibil;
    - click pe „Creează cont gratuit” → URL `/inregistrare$/`.
  - `test('after logging out the device goes straight to sign-in')`:
    - `onboard`, `profile`, `logout`, apoi `goto('/')` → URL `/autentificare$/`;
    - linkul „Ce este Terafolio?” duce la `/bun-venit`.
  - `test('the landing page ships as its own chunk')`:
    - textul HTML al lui `/` nu conține `LandingScreen`;
    - la `goto('/')` apare o cerere `assets/LandingScreen-*.js`, verificată cu `page.waitForRequest(/assets\/LandingScreen-[\w-]+\.js$/)`.

- [ ] **Step 2: Rulează E2E pe build-ul nou**
  Run: `pnpm build && pnpm -F @dc/e2e test`
  Expected: toate trec, inclusiv cele 40 existente cu așteptările actualizate în Task 1–2.

- [ ] **Step 3: Captura cu audit**
  - În `surfaces.capture.ts`: `test('capture the landing surface')`:
    - `/bun-venit` la 1440×900 și 390×844, luminos și întunecat;
    - plus o captură după click pe fila `Plăți`;
    - verificările existente: axe = 0 încălcări, ținte de cel puțin 44px pe mobil, fără derulare orizontală (inclusiv la 320×640).
  - Run: `cd apps/e2e && DC_AUDIT=1 pnpm exec playwright test --config capture.config.ts --grep "landing"`
  - Expected: PASS, 0 încălcări axe.

- [ ] **Step 4: Revizia de design**
  - Lansează agentul `impeccable-finish-reviewer` (fresh) cu:
    - cererea utilizatorului, brief-ul de direcție, macheta `shelf.html`;
    - capturile de la Step 3 și `reference/craft-floor.md`.
  - Repară într-un singur lot remedierile materiale. Rulează din nou testele web și captura.

- [ ] **Step 5: DESIGN.md**
  - Lansează `impeccable-documenter` (extensie a lumii existente; DESIGN.md nu se rescrie de la zero) pentru:
    - numele „Terafolio” în antet și `name:`;
    - componentele noi: raftul de prezentare și dosarul scos;
    - regula „pagina de prezentare: un singur CTA pine pe ecran”.
  - Run: `pnpm verify`.

- [ ] **Step 6: Commit** `test(prezentare): E2E, captură și DESIGN.md pentru Terafolio`

---

## După plan (fiecare cere confirmarea utilizatorului)

- Merge local în `main` (regula proiectului: fără meniu, cu `pnpm verify` pe main, apoi ștergerea ramurii).
- **Producție:** actualizarea `MAIL_FROM` în `dosare-clienti-server/.env` la `"Terafolio <…>"` și reconstruirea stivei funnel (`docker compose … -p dosare-clienti up -d --build`, **niciodată `down -v`**). Doar cu acordul utilizatorului, pentru că schimbă site-ul public.
