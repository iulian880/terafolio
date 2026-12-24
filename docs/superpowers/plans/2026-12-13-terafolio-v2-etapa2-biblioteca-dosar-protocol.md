# Terafolio v2 — Etapa 2 (Bibliotecă, Dosar, Protocol ACCPI) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un terapeut autentificat își gestionează complet portofoliul de clienți anonimizați (`#001 · COD`) în **Biblioteca interactivă** (Mod Raft cu bibliorafturi tactile + Mod Listă/Tabel, căutare, filtre, Pin), deschide **Dosarul clientului** (Date generale, Ședințe, Plan terapeutic, ștergere cu confirmare dublă), redactează **Protocolul de ședință terapeutică ACCPI** (5 casete colorate, autosave, numerotare globală online + provizorie offline cu reconciliere automată, finalizare & deschidere automată, eliberare număr pe ședințe goale, editare după finalizare cu istoric de revizii, rezolvare conflicte pe texte lungi, Mod Focus, export PDF A4 multipagină cu Web Share API și printare A4) și navighează instantaneu cu **Command Palette (`Ctrl/Cmd+K`)** — totul criptat E2EE, offline-first, în designul aprobat *Atelier Pânză de Carte & Alamă*.

**Architecture:**
- Extindem monorepo-ul existent pe cele 3 pachete (`@terafolio/shared`, `@terafolio/api`, `@terafolio/web`) fără a rupe niciun contract din Etapa 1:
  - **`@terafolio/shared`:** generator UUID v7 (RFC 9562), schemele `ClientData`, `SessionData`, `SessionRevision`, extinderea `EntityKind = 'profile' | 'client' | 'session'`, `LONG_TEXT_FIELDS` și contractele API pentru `/api/counters/*`.
  - **`@terafolio/api`:** tabela `counters` cu `ENABLE` + `FORCE ROW LEVEL SECURITY` (`terafolio_app`), rutele `POST /api/counters/:name/next` (`client` | `protocol`) și `POST /api/counters/protocol/release` (eliberare strict pe ultimul număr alocat).
  - **`@terafolio/web`:** generalizarea store-ului `useEntities`, `vault`, `saveQueue` și `SyncEngine` la entități multiple (`profile | client | session`), îmbinare `revisions[]` prin reuniune după `id`, reconciliere automată a numerelor provizorii la sincronizare, Biblioteca (Mod Raft + Mod Listă + desktop split-view), Dosar Hub, Protocol ACCPI cu textarea auto-expand fără inline styles, PDF A4 leneș (`@react-pdf/renderer`), `@media print` și Command Palette.

**Spec & Design Reference:**
- `docs/superpowers/specs/2026-12-13-terafolio-v2-design.md` (§3, §6.3–6.4, §7, §8, §9, §10.1–10.3 — **are prioritate**)
- `docs/superpowers/specs/2026-12-13-terafolio-v2-requirements.md` (§2–3)
- `docs/design/APPROVAL.md` și `apps/web/DESIGN.md` (direcția blocată *Atelier Pânză de Carte & Alamă*)

**Decizii tehnice de planificare (față de design, cu motivul):**
1. **Câmpurile planului terapeutic sunt plate pe `ClientData`** (`planGoals`, `planApproach`, `planEvolution`, `planFollowUp`) în loc de obiect imbricat `plan: { ... }`: motorul `merge3` operează pe cheile de prim nivel ale `data` cu HLC per câmp și `LONG_TEXT_FIELDS`; câmpurile plate permit rezolvarea granulară a conflictelor pe fiecare dintre cele 4 secțiuni ale planului fără recursivitate și fără pierdere de date.
2. **Textarea auto-expand 100% CSP-safe (zero inline `style.height`):** folosim tehnica CSS Grid mirror (un container `.tf-autogrow` cu `display: grid` care suprapune `<textarea>` peste un `<div>` invizibil cu aceeași tipografie și conținut `value + '\n'`). Funcționează identic pe Safari iOS, Chrome și Firefox, cu ZERO `style=` inline și ZERO încălcări `style-src 'self'`.
3. **Navigația în Etapa 2 conține `Bibliotecă` și `Setări`** (`NAV_ITEMS` fără taburi „în curând”); rutele default după deblocare/onboarding devin `/biblioteca` (în loc de `/setari/profil`). Taburile dosarului în Etapa 2 sunt *Date generale*, *Ședințe* și *Plan terapeutic* (*Programări*, *Scale & Evoluție*, *Documente* intră în Etapele 3–4).
4. **Câmpurile de plată pe `SessionData` sunt prezente în schemă încă din Etapa 2** (`paymentStatus`, `paymentMethod`, `paymentAmount`, `supervision`, `appointmentId`), cu valori implicite curate (`neplatita`, `null`, tariful clientului, `false`, `null`), astfel încât nicio ședință creată în Etapa 2 să nu necesite migrare de payload în Etapele 3–4.
5. **Împărțire pe ramură dedicată:** lucrul se face pe `feat/etapa2-biblioteca-dosar-protocol` creată din `main` (`71dad98`).

---

## Global Constraints (moștenite din Etapa 1, toate nenegociabile)

- **Limbă & Diacritice:** interfață strict în română (`apps/web/src/text/ro.ts`), diacritice cu virgulă (`ș ț Ș Ț`), zero sedile (`ş ţ Ş Ţ`). Garda: `pnpm check:diacritics`.
- **Fără dialoguri native:** fără `alert`, `confirm`, `prompt`. Toate confirmările (inclusiv confirmarea dublă la ștergerea dosarului) sunt componente React Aria accesibile.
- **CSP strict (`style-src 'self'`):** ZERO `<script>` inline, ZERO `style="..."` inline în JSX/HTML DOM (excepție doar nodurile virtuale `@react-pdf/renderer`), ZERO biblioteci care injectează `<style>` la rulare.
- **Culori fixe nenegociabile (design §3):**
  - Statusuri: Activ `#2e9e4f`, În pauză `#3b82f6`, Încheiat `#8a8a8a` (`--status-*`).
  - Protocol ACCPI: titlu `#1b3a5c`, chenar „PROTOCOL Nr.” `#8c1d40`, cele 5 casete:
    1. *Cum este clientul astăzi?* (`#e8f5f2` / `#0f9aa0`)
    2. *Ce se conturează în această ședință?* (`#f1ecf8` / `#6b3fa0`)
    3. *Ce am lucrat astăzi?* (`#e9f0f8` / `#1f4e79`)
    4. *Ce am făcut ca terapeut?* (`#fff6e6` / `#d9701a`)
    5. *Cu ce rămân după această ședință și ce urmăresc mai departe?* (`#fbeaf0` / `#8c1d40`)
- **Zero-knowledge & Igienă de memorie:**
  - Niciun cod de client, motiv, notiță, plan terapeutic, răspuns `q1..q5` sau revizie NU ajunge în clar pe server, în IndexedDB, în loguri, în URL-uri sau în `localStorage`.
  - Serverul vede doar contoarele numerice `client` și `protocol` (`POST /api/counters/*`) și plicurile opace criptate.
  - La blocare (`vault.lock()`), toate datele decriptate dispar din memorie și DOM, iar Command Palette și dialogurile se închid.
- **Accesibilitate & Craft Floor (`DESIGN.md`):** WCAG 2.2 AA în Light și Warm-Charcoal Dark, contrast ≥4.5:1 text / ≥3:1 focus, ținte tactile ≥44×44px pe mobil, fără kicker/eyebrow deasupra titlurilor, fără carduri imbricate, fără emoji ca iconițe, `prefers-reduced-motion` respectat.

## Review Focus

1. **Numerotare provizorie offline → reconciliere online:** creare dosar `#001` (provizoriu) și protocol `0001` (provizoriu) fără internet → PDF & printare dezactivate cu mesaj clar → reconectare → reconciliere în ordinea `createdAt`, actualizare `clientLabel` pe ședințele legate, PDF activat.
2. **„Salvează și închide” pe ședință goală nefinalizată:** șterge înregistrarea și eliberează numărul de protocol **doar dacă** este ultimul alocat pe server (altfel nu creează duplicate).
3. **Editare după finalizare (varianta b):** cel mult **o** revizie salvată per deschidere a protocolului (nu una per tastă); `revisions[]` fuzionează prin reuniune după `id` între două dispozitive și nu pot fi șterse individual; subsolul PDF și printarea afișează „Modificat după finalizare la dd.mm.yyyy”.
4. **Conflict pe text lung (`q1..q5`, `notes`, `plan*`):** două dispozitive modifică același câmp offline → câștigă HLC-ul mai mare, varianta pierzătoare intră în `conflicts[]`, apare bannerul și sheet-ul de comparare cu cele 3 acțiuni (păstrează / preia / combină).
5. **Confirmare dublă la ștergerea dosarului:** dialog explicit + tastarea codului dosarului; ștergerea creează tombstones sincronizate pentru dosar ȘI toate ședințele lui, fără a elibera contorul `client`.
6. **Zero inline styles pe textarea auto-expand & Command Palette:** `pnpm -F @terafolio/e2e test` trece cu **0 încălcări CSP** pe mobil și desktop.

---

### Task 1: Contracte partajate (`@terafolio/shared`) — UUID v7, `ClientData`, `SessionData`, contoare

**Files:**
- Create: `packages/shared/src/uuid7.ts`
- Create: `packages/shared/src/domain/client.ts`, `packages/shared/src/domain/session.ts`
- Create: `packages/shared/src/api/counters.ts`
- Modify: `packages/shared/src/domain/record.ts`, `packages/shared/src/index.ts`
- Test: `packages/shared/test/domain-stage2.test.ts`

**Interfaces:**
- Produces:
  - **`uuid7.ts`:** `uuid7(nowMs?: number): string` — RFC 9562 UUID v7 valid (`version=7`, `variant=10xx`), monoton crescător chiar în aceeași milisecundă, generat cu `crypto.getRandomValues`.
  - **`domain/record.ts`:**
    - `ENTITY_KINDS = ['profile', 'client', 'session'] as const`.
    - `LONG_TEXT_FIELDS`: `profile: []`, `client: ['notes', 'planGoals', 'planApproach', 'planEvolution', 'planFollowUp']`, `session: ['q1', 'q2', 'q3', 'q4', 'q5']`.
    - `EntityDataMap = { profile: ProfileData; client: ClientData; session: SessionData }`.
    - `AnyRecordPayload = RecordPayload<ProfileData, 'profile'> | RecordPayload<ClientData, 'client'> | RecordPayload<SessionData, 'session'>` (cu `RecordPayload<D, K extends EntityKind = EntityKind>` păstrând compatibilitatea completă cu `RecordPayload<D>` din Etapa 1).
  - **`domain/client.ts`:**
    - `CLIENT_STATUSES = ['activ', 'pauza', 'incheiat'] as const`, `ClientStatus`.
    - `CLIENT_FREQUENCIES = ['saptamanal', 'bilunar', 'lunar', 'la_cerere'] as const`, `ClientFrequency`.
    - `ClientCodeSchema = z.string().trim().toUpperCase().min(1).max(4)`.
    - `IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)`.
    - `ClientDataSchema`: `{ number: int>=1, numberProvisional: boolean, code: ClientCodeSchema, status: ClientStatus, pinned: boolean, age: int 1..120 | null, startDate: IsoDateSchema, fee: int 0..100000, frequency: ClientFrequency, reason: str<=2000, notes: str<=20000, planGoals: str<=10000, planApproach: str<=10000, planEvolution: str<=10000, planFollowUp: str<=10000, supervision: boolean }`.
    - `formatDossierNumber(n: number): string` (`#001`, `#042`, `#1000`), `formatClientLabel(n: number, code: string): string` (`#001 · AM`).
    - `CLIENT_DEFAULTS`: valori implicite curate (`status: 'activ'`, `pinned: false`, `age: null`, `frequency: 'saptamanal'`, `reason: ''`, `notes: ''`, `plan*: ''`, `supervision: false`).
  - **`domain/session.ts`:**
    - `SESSION_STATUSES = ['in_lucru', 'finalizata'] as const`.
    - `PAYMENT_STATUSES = ['platita', 'neplatita', 'pro_bono'] as const`.
    - `PAYMENT_METHODS = ['cash', 'card', 'transfer'] as const`.
    - `SessionRevisionSchema`: `{ id: uuid, savedAt: int>=0, deviceId: str 1..128, date: IsoDateSchema, q1..q5: str<=20000 }`.
    - `SessionDataSchema`: `{ clientId: uuid, protocolNo: int>=1, protocolProvisional: boolean, sessionNo: int>=1, date: IsoDateSchema, durationMin: int 10..240, therapistName: str<=120, clientLabel: str<=32, q1..q5: str<=20000, status: SessionStatus, finalizedAt: int|null, editedAfterFinalizeAt: int|null, revisions: SessionRevision[], supervision: boolean, paymentStatus: PaymentStatus, paymentMethod: PaymentMethod|null, paymentAmount: int 0..100000, appointmentId: uuid|null }`.
    - `formatProtocolNumber(n: number): string` (`0001`, `0014`, `1000`).
    - `isSessionEmpty(s: Pick<SessionData, 'q1'|'q2'|'q3'|'q4'|'q5'>): boolean` (toate 5 goale după `.trim()`).
    - `sessionPreview(s: Pick<SessionData, 'q1'|'q2'|'q3'|'q4'|'q5'>, maxLen = 140): string` (primul câmp completat normalizat la spații simple, trunchiat curat cu `…`).
    - `protocolPdfFilename(protocolNo: number, code: string, sessionNo: number): string` (`Protocol-0014-AM-sed14.pdf`).
  - **`api/counters.ts`:**
    - `COUNTER_NAMES = ['client', 'protocol'] as const`, `CounterNameSchema`.
    - `CounterNextResponse = z.object({ value: z.number().int().min(1) })`.
    - `CounterReleaseBody = z.object({ value: z.number().int().min(1) })`.
    - `CounterReleaseResponse = z.object({ released: z.boolean(), value: z.number().int().min(0) })`.

- [ ] **Step 1 (TDD RED):** Scrie `packages/shared/test/domain-stage2.test.ts` testând UUID v7 (format RFC 9562 + monotonie în aceeași milisecundă), validări `ClientDataSchema` (trim/uppercase cod, lungime max 4), `SessionDataSchema`, `isSessionEmpty`, `sessionPreview` (140 caractere + primul câmp nenul), `formatDossierNumber`/`formatProtocolNumber`/`protocolPdfFilename`, `LONG_TEXT_FIELDS` și schemele de contoare.
- [ ] **Step 2:** `pnpm -F @terafolio/shared test` → FAIL.
- [ ] **Step 3:** Implementează modulele și re-exportă din `packages/shared/src/index.ts`.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(shared): UUID v7, scheme Client/Session/Revizii și contracte contoare"`.

---

### Task 2: API de contoare pe server (`counters` DB + RLS + rute)

**Files:**
- Modify: `apps/api/src/db/schema.ts` (adaugă tabela `counters`)
- Create: migrație Drizzle pentru `counters` + migrație SQL custom `counters_rls` (`ENABLE` + `FORCE ROW LEVEL SECURITY`, politica `user_isolation`, `GRANT` la `terafolio_app`)
- Create: `apps/api/src/counters/service.ts`, `apps/api/src/counters/routes.ts`
- Modify: `apps/api/src/app.ts` (montează `/api/counters`, cu `limitContentLength(MAX_AUTH_BODY_BYTES)`), `apps/api/test/helpers/db.ts` (adaugă `counters` în `truncateAll`)
- Test: `apps/api/test/counters.test.ts`

**Interfaces:**
- Consumes: `withUser`, `requireSession('full')`, `rateLimit`, `parseJsonBody`, `CounterNameSchema`, `CounterNextResponse`, `CounterReleaseBody`, `CounterReleaseResponse`.
- Produces:
  - Tabela `counters`: `(user_id uuid not null references users(id) on delete cascade, name text not null check (name in ('client', 'protocol')), value int not null default 0)`, PK `(user_id, name)`.
  - `nextCounter(db, userId, name): Promise<number>`: în `withUser(db, userId, ...)`, `INSERT INTO counters (user_id, name, value) VALUES ($1, $2, 1) ON CONFLICT (user_id, name) DO UPDATE SET value = counters.value + 1 RETURNING value`.
  - `releaseProtocolCounter(db, userId, value): Promise<{ released: boolean; value: number }>`: în `withUser(db, userId, ...)`, `UPDATE counters SET value = value - 1 WHERE user_id = $1 AND name = 'protocol' AND value = $2 RETURNING value`. Dacă s-a actualizat un rând → `{ released: true, value: updated }`; altfel citește valoarea curentă (sau `0`) și întoarce `{ released: false, value: current }`.
  - **Rute** (toate cu `requireSession(deps, 'full')` și rate limit `120 / 60s` per `userId`):
    - `POST /api/counters/:name/next` (`name` ∈ `client | protocol`, altfel `400 invalid_input`) → `200 { value }`.
    - `POST /api/counters/protocol/release` (`CounterReleaseBody`) → `200 { released, value }`. (Atenție: `POST /api/counters/client/release` NU există — returnează 404, deoarece ștergerea dosarului nu eliberează contorul `client`!).

- [ ] **Step 1 (TDD RED):** Scrie `apps/api/test/counters.test.ts`:
  - `next` pentru `protocol` și `client` incrementează independent (1, 2, 3) per cont;
  - izolare RLS între utilizatorul A și utilizatorul B (direct în DB și prin API);
  - `Promise.all` concurent de 10 cereri `protocol/next` → 10 valori distincte 1..10 fără duplicate;
  - `protocol/release` eliberează ultimul număr (`value === current`) → următorul `next` reutilizează numărul;
  - `protocol/release` pe un număr mai vechi (`value < current`) → `released: false`, contorul rămâne neschimbat;
  - `client/release` → 404; sesiune `onboarding` → 403 `onboarding_required`; rate limit → 429.
- [ ] **Step 2:** `pnpm -F @terafolio/api test counters` → FAIL.
- [ ] **Step 3:** Actualizează schema, generează migrația Drizzle + migrația custom RLS, implementează serviciul și rutele.
- [ ] **Step 4:** `pnpm -F @terafolio/api test` și `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(api): contoare atomice client și protocol cu RLS și eliberare sigură"`.

---

### Task 3: Generalizare store local multi-entitate, îmbinare `revisions[]` și rezolvare conflicte

**Files:**
- Modify: `apps/web/src/local/entities.ts`, `apps/web/src/local/vault.ts`, `apps/web/src/local/save-queue.ts`
- Modify: `apps/web/src/sync/merge.ts`, `apps/web/src/sync/engine.ts`
- Modify: `apps/web/test/fake-server.ts` (suport opțional pentru `/api/counters/*` folosit în testele de sincronizare și integrare!)
- Test: `apps/web/src/local/entities-stage2.test.ts`, `apps/web/src/sync/merge.test.ts` (extins)

**Interfaces:**
- Consumes: `AnyRecordPayload`, `EntityDataMap`, `ClientData`, `SessionData`, `SessionRevision`, `LONG_TEXT_FIELDS`, `uuid7`.
- Produces:
  - **`entities.ts`:**
    - `useEntities` stochează `records: Map<string, AnyRecordPayload>` și expune:
      - `put<K extends EntityKind>(kind: K, id: string, patch: Partial<EntityDataMap[K]>): void` (pentru `client` și `session` nou create, necesită `create<K>(kind, id, initialData)` sau `put` cu default-uri curate + validare!);
      - `create<K extends EntityKind>(kind: K, id: string, data: EntityDataMap[K]): void` — creează înregistrare cu HLC pe fiecare câmp și `saveQueue.schedule`;
      - `appendRevision(sessionId: string, revision: SessionRevision, editedAfterFinalizeAt: number): void` — adaugă atomic revizia în `revisions[]` (append-only, fără a șterge revizii existente) și setează `editedAfterFinalizeAt`;
      - `resolveConflict(id: string, field: string, hlc: string, resolution: 'keep_current' | 'take_conflict' | 'append_both'): void` — elimină intrarea din `conflicts[]` și, pentru `take_conflict` / `append_both`, actualizează valoarea câmpului cu HLC nou;
      - `remove(kind: EntityKind, id: string): void` (tombstone sincronizat);
      - Selectori puri: `selectProfile(s)`, `selectClients(s): RecordPayload<ClientData, 'client'>[]`, `selectClient(s, id)`, `selectSessionsForClient(s, clientId)`, `selectAllSessions(s)`, `selectSession(s, id)`, `isClientCodeTaken(s, code, excludeId?): boolean` (verifică unicitatea `code` între dosarele cu `status === 'activ'`, case-insensitive).
  - **`merge3` (`apps/web/src/sync/merge.ts`):**
    - Păstrează regulile existente de HLC pe câmp și `conflicts[]` pe `LONG_TEXT_FIELDS`.
    - **Regulă nouă pentru `revisions` (pe `kind === 'session'`):** îmbinare prin **reuniune după `rev.id`**, păstrând toate reviziile din `local.data.revisions` și `remote.data.revisions` fără duplicate, sortate crescător după `savedAt` (tie-break pe `id`). Nu generează niciodată conflict pe `revisions`, și nu pierde nicio revizie!
    - **Regulă pentru `editedAfterFinalizeAt`:** dacă ambele sunt non-null, ia `Math.max(a, b)`; dacă doar una e non-null, ia pe cea non-null.

- [ ] **Step 1 (TDD RED):** Scrie teste pentru `create`/`put`/`remove` pe `client` și `session`, `isClientCodeTaken` (unic doar printre `activ`, permis reutilizare față de `incheiat`), `appendRevision`, `resolveConflict` (toate cele 3 moduri), și în `merge.test.ts`: reuniunea `revisions[]` fără pierderi pe două dispozitive + conflicte pe `q1..q5` și `planGoals`.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/local src/sync` → FAIL.
- [ ] **Step 3:** Implementează generalizarea păstrând 100% din testele Etapei 1 verzi.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): store local multi-entitate (client/session), reuniune revizii și rezolvare conflicte"`.

---

### Task 4: Numerotare online/provizorie offline, reconciliere la sync și operații de domeniu

**Files:**
- Create: `apps/web/src/local/numbering.ts`
- Modify: `apps/web/src/sync/engine.ts` (apelează `reconcileProvisionals()` la sincronizare, după pull și înainte de push!)
- Test: `apps/web/src/local/numbering.test.ts`

**Interfaces:**
- Consumes: `api`, `useEntities`, `saveQueue`, `uuid7`, `CounterNextResponse`, `CounterReleaseResponse`, `formatClientLabel`, `isSessionEmpty`.
- Produces (`numbering.ts`):
  - `createClientRecord(input: Omit<ClientData, 'number' | 'numberProvisional'>): Promise<string>`:
    - online: apelează `POST /api/counters/client/next` → `number = value`, `numberProvisional = false`;
    - la `NetworkError` (sau offline): `number = maxLocalClientNumber + 1`, `numberProvisional = true`.
    - Creează entitatea cu `uuid7()` și o returnează.
  - `createSessionRecord(clientId: string, opts?: { date?: string; appointmentId?: string | null }): Promise<string>`:
    - citește clientul și profilul (`therapistName`, `defaultDurationMin`);
    - `sessionNo = max(ședințele clientului) + 1`;
    - `clientLabel = formatClientLabel(client.number, client.code)`;
    - `paymentAmount = client.fee`, `paymentStatus = 'neplatita'`;
    - online: `POST /api/counters/protocol/next` → `protocolNo = value`, `protocolProvisional = false`;
    - offline / `NetworkError`: `protocolNo = maxLocalProtocolNo + 1`, `protocolProvisional = true`.
  - `deleteClientCascade(clientId: string): Promise<void>`:
    - șterge (tombstone via `useEntities.remove`) toate ședințele cu `clientId` și apoi dosarul clientului; face `saveQueue.flush()`. NU eliberează contorul `client`!
  - `closeOrDiscardSession(sessionId: string): Promise<'discarded' | 'saved'>`:
    - dacă ședința e `in_lucru` și `isSessionEmpty(data)`: o șterge (`remove('session', sessionId)`), face `saveQueue.flush()` și, dacă `!data.protocolProvisional`, încearcă `POST /api/counters/protocol/release { value: data.protocolNo }` (ignorând `NetworkError`), returnând `'discarded'`.
    - altfel face `saveQueue.flush()` și returnează `'saved'`.
  - `finalizeAndOpenNext(sessionId: string): Promise<string>`:
    - marchează `status: 'finalizata'`, `finalizedAt: Date.now()`, face `saveQueue.flush()`, apoi apelează `createSessionRecord(session.clientId)` și returnează noul `sessionId`.
  - `reconcileProvisionals(apiClient): Promise<void>`:
    1. găsește toți clienții cu `numberProvisional === true`, sortați `createdAt ASC`: cere `/api/counters/client/next`, actualizează `number` + `numberProvisional: false`, și actualizează `clientLabel` pe toate ședințele acelui client care au încă vechea etichetă;
    2. găsește toate ședințele cu `protocolProvisional === true`, sortate `createdAt ASC`: cere `/api/counters/protocol/next`, actualizează `protocolNo` + `protocolProvisional: false`;
    3. deduplică eventuale coliziuni rare de `sessionNo` per client (design §6.4: ședințele `finalizata` își păstrează numărul; cele `in_lucru` în coliziune se renumerotează în ordinea `createdAt ASC`);
    4. face `saveQueue.flush()` dacă s-au produs modificări (astfel încât `SyncEngine` să împingă imediat versiunile oficiale).
  - `canExportProtocol(session, client): { ok: boolean; reason?: 'protocol_provisional' | 'client_provisional' }`.

- [ ] **Step 1 (TDD RED):** Scrie `apps/web/src/local/numbering.test.ts` acoperind: creare online vs offline (provizoriu), reconciliere în ordinea `createdAt` + actualizare `clientLabel` pe ședințe legate, `closeOrDiscardSession` (goală nefinalizată → ștearsă + `release`; cu text sau finalizată → păstrată), `finalizeAndOpenNext`, `deleteClientCascade` (tombstone client + ședințe, fără release), `canExportProtocol` și coliziune offline de `sessionNo`.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/local/numbering` → FAIL.
- [ ] **Step 3:** Implementează `numbering.ts` și integrează `reconcileProvisionals` în `SyncEngine.run()`.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): numerotare online/provizorie offline, reconciliere sync și operații dosar/ședință"`.

---

### Task 5: Navigație Etapa 2, shell master-detail, texte românești & primitive noi (Textarea auto-expand, Select, Confirmare dublă)

**Files:**
- Modify: `apps/web/src/shell/nav.ts` (adaugă `biblioteca` primul în `NAV_ITEMS` înainte de `setari`)
- Modify: `apps/web/src/text/ro.ts` (adaugă toate textele pentru Bibliotecă, Dosar, Protocol ACCPI, Revizii, Conflicte, Mod Focus, PDF/Print și Command Palette + funcție de pluralizare `fmtCount(n, 'dosar', 'dosare')` / `fmtCount(n, 'ședință', 'ședințe')` cu regula românească `de` de la 20 în sus!)
- Modify: `apps/web/src/features/auth/auth-state.ts`, `apps/web/src/router.tsx` (ruta implicită după deblocare devine `/biblioteca`; extrage `WorkspaceShell` reutilizabil pentru `/biblioteca`, `/dosare/:id`, `/protocoale/:id` și `/setari/*`)
- Create: `apps/web/src/ui/AutoGrowTextarea.tsx` (CSS Grid mirror, ZERO inline styles!), `apps/web/src/ui/SelectField.tsx` (React Aria `Select` sau `<select>` nativ stilizat accesibil cu `<label>` și eroare), `apps/web/src/ui/ConfirmCodeDialog.tsx` (confirmare dublă cu tastare cod)
- Modify: `apps/web/src/ui/Icons.tsx` (adaugă iconițe SVG uniforme: `library`, `search`, `pin`, `pinFilled`, `plus`, `grid`, `list`, `trash`, `fileText`, `printer`, `download`, `share`, `maximize`, `minimize`, `history`, `command`, `alertTriangle`, `check`, `x`), `apps/web/src/ui/index.ts`
- Modify: `apps/web/src/styles/app.css`, `apps/web/src/styles/workspace.css`
- Test: `apps/web/src/ui/stage2-ui.test.tsx`

- [ ] **Step 1 (TDD RED):** Scrie teste pentru `AutoGrowTextarea` (zero `style=` inline, păstrează valoarea, suportă linii orizontale), `ConfirmCodeDialog` (butonul periculos rămâne dezactivat până la tastarea exactă a codului, case-insensitive), `fmtCount` (1 dosar, 2 dosare, 19 dosare, 20 de dosare, 101 dosare), și `NAV_ITEMS` conținând `biblioteca` + `setari` (și zero texte cu sedilă).
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/ui/stage2-ui` → FAIL.
- [ ] **Step 3:** Implementează; verifică și adaptează eventualele teste din Etapa 1 care verificau ruta default `/setari/profil` (păstrând intenția testelor intactă!).
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): navigație Bibliotecă, texte Etapa 2 și primitive auto-expand/confirmare dublă"`.

---

### Task 6: Biblioteca de clienți (Mod Raft, Mod Listă/Tabel, căutare, filtre, „+ Client nou” și Desktop Split-View)

**Files:**
- Create în `apps/web/src/features/library/`:
  - `LibraryScreen.tsx` (layout hibrid + desktop master-detail split-view: lista/raftul în stânga, `<Outlet />` cu dosarul activ în dreapta; stare goală calmă când nu există clienți sau când filtrul nu găsește nimic)
  - `BinderShelf.tsx` (Mod Raft *Atelier Pânză de Carte & Alamă*: bibliorafturi tactile pe raft cu bordură de alamă, tab superior cu culoarea de status `#2e9e4f`/`#3b82f6`/`#8a8a8a`, cod mare monospace, `Dosar #001` / insignă `Provizoriu`, semn albastru `#2563eb` pentru dosarele marcate/pinned, dosarele `Încheiat` dezaturate)
  - `ClientTable.tsx` (Mod Listă/Tabel: sortat pinned primele, apoi după status și număr; coloane: `#`, Cod, Status, Ședințe, Frecvență, Tarif, acțiune Pin)
  - `NewClientSheet.tsx` (bottom sheet pe mobil / dialog pe desktop pentru creare client nou, preluând `defaultFee` din profil și validând unicitatea codului printre dosarele active)
  - `library-utils.ts` (filtrare live după cod/motiv/număr, sortare deterministică, alegere mod implicit `'lista'` pe desktop la `>40` dosare dacă utilizatorul nu a ales altceva)
- Modify: `apps/web/src/router.tsx`, `apps/web/src/styles/workspace.css`
- Test: `apps/web/src/features/library/library.test.tsx`

- [ ] **Step 1 (TDD RED):** Testează:
  - crearea unui client prin `NewClientSheet` → apare în raft cu `#001`, cod majuscule și tarif implicit din profil;
  - respinge cod duplicat între dosare active, permite reutilizarea unui cod dintr-un dosar `Încheiat`;
  - comutare Mod Raft ↔ Mod Listă persistată în `localStorage['terafolio.library.view']`, iar fără preferință pe desktop cu `41` dosare deschide implicit Mod Listă;
  - căutare live (după cod, motiv, număr `#002`) și filtrare după status (`Activ`, `În pauză`, `Încheiat`);
  - dosarele marcate (`pinned`) apar primele și afișează semnul albastru;
  - antetul afișează exact `"N dosare • 0 cu programare azi"` (cu pluralizare corectă).
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/features/library` → FAIL.
- [ ] **Step 3:** Implementează conform machetei aprobate (`Screen 1 — Bibliotecă & Split-View`, Light + Dark).
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): bibliotecă clienți (Mod Raft, Mod Listă, căutare, filtre, split-view)"`.

---

### Task 7: Dosar client (Hub complet: Date generale, Ședințe, Plan terapeutic, Pin, Ștergere dublă)

**Files:**
- Create în `apps/web/src/features/dossier/`:
  - `DossierScreen.tsx` (antet `Dosar #001 · COD` / insignă `Provizoriu`, status, nr. ședințe, butoane *Marchează/Pin*, *+ Ședință nouă*, *Șterge dosarul* cu `ConfirmCodeDialog`, banner de conflict dacă dosarul are conflicte pe `notes`/`plan*`, și taburi accesibile: *Date generale*, *Ședințe*, *Plan terapeutic*)
  - `GeneralTab.tsx` (editare autosave 400 ms: cod cu validare unicitate activă, status, vârstă, data începerii, tarif/ședință RON, frecvență, motiv, observații cu `AutoGrowTextarea`)
  - `SessionsTab.tsx` (cronologie `sessionNo DESC`: `Protocol 0014` sau `Provizoriu`, `Ședința 14`, data `dd.mm.yyyy`, insignă *Finalizată* / *În lucru*, indicator *Modificat după finalizare*, preview max. 140 caractere din primul câmp `q1..q5`, click → `/protocoale/:sessionId`)
  - `PlanTab.tsx` (cele 4 câmpuri `AutoGrowTextarea` cu autosave: *Obiective*, *Abordare / intervenții*, *Evoluție*, *De urmărit*)
- Modify: `apps/web/src/router.tsx` (rute `/biblioteca/:clientId` în split-view pe desktop și `/dosare/:clientId` pe mobil — sau rută unificată `/biblioteca/:clientId` care pe mobil ascunde master pane și afișează back spre `/biblioteca`!)
- Test: `apps/web/src/features/dossier/dossier.test.tsx`

- [ ] **Step 1 (TDD RED):** Testează:
  - antetul afișează `Dosar #001 · AM`, nr. ședințe, toggle Pin persistat;
  - editarea în *Date generale* și *Plan terapeutic* salvează criptat după 400 ms;
  - *Ședințe* sortează descrescător, afișează insigna *Finalizată*/*În lucru*, nr. protocol și preview trunchiat la 140 caractere din primul câmp completat;
  - *+ Ședință nouă* creează protocol nou și navighează la `/protocoale/:id`;
  - *Șterge dosarul* deschide dialogul cu avertisment explicit, cere tastarea codului clientului, și la confirmare șterge dosarul + toate ședințele lui și revine la `/biblioteca`.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/features/dossier` → FAIL.
- [ ] **Step 3:** Implementează conform machetei aprobate (`Screen 2 — Dosar`, Light + Dark).
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): hub dosar client (Date generale, Ședințe, Plan terapeutic, ștergere dublă)"`.

---

### Task 8: Protocol de ședință terapeutică ACCPI (Formular, 5 casete, Revizii după finalizare, Mod Focus)

**Files:**
- Create în `apps/web/src/features/protocol/`:
  - `ProtocolScreen.tsx` (bara de acțiuni: Înapoi la dosar, Mod Focus / Zen cu `Escape`, Export PDF A4, Printare, „Versiuni anterioare (N)”, „Salvează și închide”, „Finalizează și deschide ședința următoare”; foaia de hârtie ACCPI cu antet + emblemă SVG, titlu `#1b3a5c`, chenar `PROTOCOL Nr.` `#8c1d40`, subtitlu cursiv `Ședință standard 50 min`, grilă 2×2 și cele 5 casete colorate exact din design §3 cu `AutoGrowTextarea` și linii orizontale)
  - `RevisionsSheet.tsx` (vizualizare read-only a reviziilor salvate după finalizare, cu diferențe per câmp clar marcate; fără buton de ștergere individuală!)
  - `text-diff.ts` (funcție pură de diff la nivel de cuvânt/linie între două versiuni ale unui câmp, fără dependențe externe grele)
- Modify: `apps/web/src/router.tsx` (`/protocoale/:sessionId`), `apps/web/src/styles/workspace.css`
- Test: `apps/web/src/features/protocol/protocol.test.tsx`

**Regula strictă de revizii după finalizare (varianta b):**
- La montarea `ProtocolScreen` pe o ședință cu `status === 'finalizata'`, stocăm într-un `useRef` snapshot-ul inițial `{ date, q1..q5 }` și un flag `revisionRecorded = false`.
- La **prima** modificare a `date` sau a oricărui `q1..q5`, apelăm o singură dată `appendRevision(sessionId, { id: uuid7(), savedAt: Date.now(), deviceId: vault.deviceId, ...snapshot }, Date.now())` și setăm `revisionRecorded = true`.
- Tastările ulterioare din aceeași deschidere actualizează doar câmpul și `editedAfterFinalizeAt` fără a crea revizii noi (cel mult 1 revizie per deschidere!).

- [ ] **Step 1 (TDD RED):** Testează:
  - randarea tuturor celor 5 casete ACCPI cu întrebările exacte, titlul „PROTOCOL DE ȘEDINȚĂ TERAPEUTICĂ”, chenarul „PROTOCOL Nr. 0001”, grila 2×2;
  - „Finalizează și deschide ședința următoare” marchează prima ședință `finalizata` și deschide ședința 2 (`protocolNo: 2`, `sessionNo: 2`);
  - „Salvează și închide” pe o ședință goală `in_lucru` o șterge și apelează `/api/counters/protocol/release`; cu text sau finalizată o păstrează;
  - editare după finalizare: prima tastă creează exact 1 revizie cu textul anterior, tastările ulterioare nu adaugă revizii noi, antetul arată „Modificat după finalizare · dd.mm.yyyy”, iar „Versiuni anterioare” afișează diff-ul fără opțiune de ștergere;
  - Mod Focus ascunde navigația shell-ului și iese la tasta `Escape`.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/features/protocol` → FAIL.
- [ ] **Step 3:** Implementează conform machetei aprobate (`Screen 3 — Protocol ACCPI`, Light + Dark).
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): protocol ACCPI, 5 casete auto-expand, revizii după finalizare și Mod Focus"`.

---

### Task 9: Rezolvarea conflictelor pe texte lungi (Banner & Sheet de comparare)

**Files:**
- Create: `apps/web/src/features/conflicts/ConflictBanner.tsx`, `apps/web/src/features/conflicts/ConflictSheet.tsx`
- Modify: `apps/web/src/features/dossier/DossierScreen.tsx`, `apps/web/src/features/protocol/ProtocolScreen.tsx`
- Test: `apps/web/src/features/conflicts/conflicts.test.tsx`

**Interfaces:**
- Produces:
  - `ConflictBanner({ record })`: când `record.conflicts.length > 0`, afișează `Banner` (tone `'warning'`) „Există o versiune paralelă de pe alt dispozitiv” cu butonul „Compară și rezolvă”.
  - `ConflictSheet({ record, isOpen, onOpenChange })`: afișează pentru fiecare conflict numele câmpului în română (ex. *1. Cum este clientul astăzi?*, *Observații*, *Obiective*), data/ora detectării, diferența dintre versiunea curentă și cea paralelă (`text-diff.ts`), și 3 acțiuni clare:
    - „Păstrează versiunea curentă”;
    - „Preia versiunea paralelă”;
    - „Combină ambele” (concatenează separat prin linie goală).
  - Funcționează atât pe protocoale `in_lucru`, cât și pe protocoale `finalizata` (design §10.3: *"Bannerul de conflict funcționează și pe protocoalele finalizate"* — la preluare/combinare pe un protocol finalizat, salvează revizie conform regulii variantei b!).

- [ ] **Step 1 (TDD RED):** Testează apariția bannerului când `conflicts` e nevid, cele 3 acțiuni de rezolvare actualizând câmpul și golind `conflicts[]`, și comportamentul pe un protocol finalizat.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/features/conflicts` → FAIL.
- [ ] **Step 3:** Implementează și conectează în `DossierScreen` și `ProtocolScreen`.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): banner și sheet de rezolvare a conflictelor pe texte lungi"`.

---

### Task 10: Export PDF A4 ACCPI (Web Share API + descărcare) și Printare `@media print`

**Files:**
- Create: `apps/web/src/pdf/protocol-pdf.tsx` (încărcat leneș prin dynamic `import()` ca să rămână în chunk-ul PDF separat!)
- Create: `apps/web/src/lib/share-or-download.ts` (`shareOrDownloadPdf(blob, filename, title)`: încearcă `navigator.canShare({ files: [file] })` → `navigator.share`, ignoră `AbortError`, fallback la `downloadBlob`)
- Create: `apps/web/src/styles/print.css` (importat din `app.css`: `@page { size: A4; margin: 14mm; }`, `@media print` ascunde rail/bottom-nav/butoane/bannere/toasts, afișează subsolul „Modificat după finalizare la …” când e cazul, păstrează culorile celor 5 casete ACCPI cu `print-color-adjust: exact`)
- Modify: `apps/web/src/features/protocol/ProtocolScreen.tsx` (conectează butoanele Export PDF A4 și Printare; dezactivează ambele cu mesaj explicativ când `canExportProtocol` returnează `ok: false`!)
- Test: `apps/web/src/pdf/protocol-pdf.test.ts` (mediu `node`, la fel ca `recovery-kit-pdf.test.ts`)

**Interfaces:**
- Produces:
  - `buildProtocolPdf({ session, client, practiceName }): Promise<Blob>`:
    - Înregistrează fonturile TTF locale (`Source Sans 3`, `Source Code Pro`) prin `registerPdfFonts()`.
    - Pagină A4 cu antetul ACCPI (`#1b3a5c`), chenarul `PROTOCOL Nr. {0001}` (`#8c1d40`), subtitlu cursiv, grila 2×2, cele 5 casete colorate (`#e8f5f2`/`#0f9aa0` … `#fbeaf0`/`#8c1d40`) cu paginare automată curată (`wrap`), subsol fix cu numărul paginii și, dacă `session.editedAfterFinalizeAt`, mențiunea exactă „Modificat după finalizare la dd.mm.yyyy”.

- [ ] **Step 1 (TDD RED):** Scrie `apps/web/src/pdf/protocol-pdf.test.ts`:
  - generează un PDF valid (`%PDF-`, încorporează `/FontFile2`);
  - un protocol cu text lung în `q1..q5` (ex. 8.000 caractere cu diacritice `ș ț Ș Ț ă â î`) produce un PDF cu **≥ 2 pagini** (verifică nr. de obiecte `/Type /Page` ≥ 2!);
  - cu `editedAfterFinalizeAt` setat, PDF-ul include textul/structurile de subsol fără erori;
  - `shareOrDownloadPdf` folosește `navigator.share` când `canShare` e `true` și face fallback la `downloadBlob` când nu e suportat;
  - în `protocol.test.tsx`: când `protocolProvisional === true` sau `client.numberProvisional === true`, butoanele Export PDF și Printare sunt dezactivate și afișează mesajul explicativ.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/pdf/protocol-pdf` → FAIL.
- [ ] **Step 3:** Implementează `protocol-pdf.tsx`, `share-or-download.ts`, `print.css` și conectează în `ProtocolScreen.tsx`.
- [ ] **Step 4:** `pnpm verify` + `pnpm -F @terafolio/web build` (confirmă că `@react-pdf/renderer` rămâne într-un chunk leneș, neinclus în bundle-ul inițial!) → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): export PDF A4 ACCPI multipagină, Web Share API și printare A4"`.

---

### Task 11: Command Palette (`Ctrl/Cmd+K`)

**Files:**
- Create: `apps/web/src/features/command/CommandPalette.tsx`, `apps/web/src/features/command/search-index.ts`
- Modify: `apps/web/src/router.tsx` / `WorkspaceShell` (listener global `Ctrl/Cmd+K`, buton discret de declanșare în sidebar/antet, închidere automată la `vault.onLock`)
- Test: `apps/web/src/features/command/command-palette.test.tsx`

**Interfaces:**
- Produces:
  - `searchCommandItems(query: string, ctx: { clients, sessions, activeClientId?, activeSessionId?, focusMode? }): CommandItem[]` — funcție pură care caută fără diacritice-sensibilitate (ex. `sedinta` găsește `ședință`) printre:
    1. Acțiuni rapide: *+ Client nou*, *+ Ședință nouă* (când există `activeClientId`), *Mod Focus* / *Ieși din Mod Focus* (când există `activeSessionId`), *Blochează acum*, *Bibliotecă*, *Setări*;
    2. Dosare (`#001 · COD` + motiv);
    3. Protocoale (`Protocol 0014` + `clientLabel` + preview).
  - `CommandPalette`: construit pe React Aria `Dialog` + listă navigabilă cu tastatura (`ArrowDown`, `ArrowUp`, `Enter`, `Escape`), zero inline `style=`, zero dependențe externe care încalcă CSP.

- [ ] **Step 1 (TDD RED):** Testează:
  - `Ctrl+K` (și `Meta+K`) deschide paleta și focalizează câmpul de căutare;
  - căutarea după cod (`AM`), număr dosar (`#001`), număr protocol (`0014`) sau acțiune (`Blochează`) filtrează instantaneu;
  - navigare cu `ArrowDown` + `Enter` execută acțiunea / navighează și închide paleta;
  - `Escape` sau `vault.lock()` închide paleta și curăță query-ul.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/features/command` → FAIL.
- [ ] **Step 3:** Implementează și conectează în shell.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): command palette (Ctrl/Cmd+K) pentru dosare, protocoale și acțiuni rapide"`.

---

### Task 12: Suita E2E Playwright (Etapa 2, pe build-ul de producție, 0 încălcări CSP)

**Files:**
- Modify: `apps/e2e/fixtures/flow.ts` (actualizează helperul `onboard` pentru aterizarea pe `/biblioteca` și navigarea către `/setari/profil` unde e cazul)
- Modify: `apps/e2e/tests/*.spec.ts` (păstrează toate cele 14 teste ale Etapei 1 verzi!)
- Create în `apps/e2e/tests/`:
  - `library-dossier.spec.ts` (creare clienți, Mod Raft ↔ Mod Listă, căutare, filtrare status, Pin, editare Date generale + Plan terapeutic cu reload, ștergere cu confirmare dublă)
  - `protocol.spec.ts` (creare protocol `0001`, completare q1–q5, „Finalizează și deschide următoarea” → `0002`, „Salvează și închide” goală → eliberează `0002`, editare după finalizare → revizie + „Versiuni anterioare”, Mod Focus cu `Esc`, export PDF valid `%PDF-` cu ≥2 pagini la text lung și diacritice românești)
  - `offline-provisional-conflict.spec.ts` (creare client + protocol offline → badge `Provizoriu` & PDF dezactivat → reconectare → numere oficiale + PDF activat; plus două contexte care editează concurent `q1` → banner conflict + rezolvare)
  - `command-palette.spec.ts` (`Ctrl+K` căutare dosar, protocol și „Blochează acum” → seiful se blochează și niciun text clinic nu rămâne în DOM)

- [ ] **Step 1:** Scrie specificațiile E2E.
- [ ] **Step 2:** `pnpm build && pnpm -F @terafolio/e2e test` → toate testele (Etapa 1 + Etapa 2) PASS pe `chromium-mobile` și `chromium-desktop`, cu **0 încălcări CSP**.
- [ ] **Step 3:** Repară cauzele (nu testele) pentru orice eșec.
- [ ] **Step 4: Commit** — `git commit -m "test(e2e): bibliotecă, dosar, protocol ACCPI, PDF multipagină, offline provizoriu, conflicte, Ctrl+K"`.

---

### Task 13: Revizie de finisare `impeccable`, actualizare `DESIGN.md` & revizia de securitate a Etapei 2

**Files:**
- Modify: `apps/e2e/capture/surfaces.capture.ts` (adaugă capturile pentru Biblioteca Raft/Listă, Dosar, Protocol ACCPI, Mod Focus, Command Palette la 390×844 și 1440×900, Light și Dark)
- Modify: `apps/web/DESIGN.md` & `apps/web/.impeccable/design.json` (documentează componentele noi: biblioraft, taburi dosar, foaia ACCPI, Command Palette)
- Modify: `docs/SECURITY-NOTES.md` (adaugă rezultatul reviziei de securitate a Etapei 2 și eventualele note minore pentru Etapa 5)

- [ ] **Step 1 (Impeccable finish review & axe audit):**
  - Rulează capturile vizuale și auditul `axe-core` (0 încălcări WCAG 2.2 AA, ținte tactile ≥44px pe mobil, 0 overflow orizontal) pe toate suprafețele noi din Etapa 2 (390×844 & 1440×900, Light + Dark).
  - Rulează detectorul `impeccable detect --json` și rezolvă constatările materiale.
  - Actualizează `apps/web/DESIGN.md` și `apps/web/.impeccable/design.json`.
- [ ] **Step 2 (Revizia de securitate a Etapei 2):**
  - Verifică cu auditori independenți (Backend + Frontend):
    - RLS (`ENABLE` + `FORCE`) pe `counters`;
    - zero date clinice / coduri client / protocoale / revizii în clar în IndexedDB, loguri, URL-uri sau `localStorage`;
    - `vault.lock()` și `logout()` șterg complet din memorie și DOM toți clienții, protocoalele, reviziile și starea Command Palette;
    - rate limit și validare pe `/api/counters/*`;
    - CSP 0 încălcări (inclusiv textarea auto-expand, diff, PDF, Command Palette).
  - Repară toate constatările Critice și Importante cu teste de regresie.
- [ ] **Step 3: Verificare finală** — `pnpm verify` + `pnpm build` + `pnpm -F @terafolio/e2e test` → 100% verde.
- [ ] **Step 4: Commit** — `git commit -m "chore(etapa2): revizie impecable, DESIGN.md și audit de securitate"`.
