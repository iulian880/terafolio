# Terafolio v2 — Etapa 4 (Scale clinice, Supervizare, Documente & Logo, Rapoarte/Dashboard) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un psihoterapeut autentificat beneficiază de întregul set clinic avansat: **Scale clinice** (PHQ-9 și GAD-7 cu textele oficiale românești normalizate `ș/ț`, alerte clinice PHQ-9 itemul 9 > 0, Stres 1–10, asociere opțională cu ședința și grafic SVG de evoluție în tabul *Scale & Evoluție*), **Pregătire supervizare** (marcare pe dosare și ședințe, filtrare dedicată și generator PDF A4 anonimizat de rezumat de caz, fără nume și fără date de plată), **Documente atașate criptate E2EE & Logo cabinet** (endpoint-uri server `blobs` cu RLS și cotă 250 MB/cont, fișiere max. 10 MB, cache local criptat LRU 50 MB + opțiune *„Disponibil offline”*, tabul *Documente* în dosar și logo personalizat ≤1 MB în Profil/Protocol/PDF) și **Rapoarte / Dashboard** (indicatori cabinet, grafice SVG proprii interactive pentru ședințe 12 luni și distribuția veniturilor, integrând *Financiar* sub aceeași destinație ca bara mobilă să rămână la exact 4 taburi) — totul E2EE zero-knowledge, offline-first, 0 încălcări CSP, în designul aprobat *Atelier Pânză de Carte & Alamă*.

**Architecture:**
- **`@terafolio/shared`:**
  - `packages/shared/src/domain/scale.ts`: scheme `ScaleResultData` (`phq9 | gad7 | stres10`), textele oficiale PHQ-9 și GAD-7 din `docs/reference/scale-phq9-gad7-ro.md` (normalizate exclusiv `ş→ș`, `ţ→ț`, plus corectura de tipar „v-a fost dificil să stați liniștit” în GAD-7 itemul 5), funcții pure de scorare, benzi de severitate Kroenke 2001 / Spitzer 2006 și detectare semnal clinic `hasPhq9RiskSignal(result)`.
  - `packages/shared/src/domain/document.ts`: schema `DocumentData` (`clientId`, `name`, `mime`, `size`, `blobId`), lista MIME permisă (`application/pdf`, `image/png`, `image/jpeg`, `image/webp`, `text/plain`), limitele `MAX_DOCUMENT_BYTES = 10 MiB`, `MAX_LOGO_BYTES = 1 MiB`, `ACCOUNT_BLOB_QUOTA_BYTES = 250 MiB`.
  - `packages/shared/src/domain/profile.ts`: câmpuri opționale backward-compatible `logoBlobId?: string | null` și `logoMime?: string | null` (astfel profilul rămâne sub limita de sync și logo-ul stă ca blob criptat separat).
  - `packages/shared/src/domain/record.ts` + `crypto.ts`: `EntityKind` extins cu `'scale' | 'document'`, helper `aadBlob(userId, blobId)` și contracte API `BlobQuotaResponse`.
- **`@terafolio/api`:**
  - Tabela `blobs` (`user_id`, `id`, `ciphertext`, `iv`, `size`, `created_at`, PK `(user_id, id)`) prin migrațiile `0006_blobs.sql` + `0007_blobs_rls.sql` (`ENABLE` + `FORCE ROW LEVEL SECURITY` + `GRANT` pentru `terafolio_app`).
  - Rutele `apps/api/src/blobs/` (`PUT /api/blobs/:id`, `GET /api/blobs/:id`, `DELETE /api/blobs/:id`, `GET /api/blobs/quota`) cu verificare `stage: 'full'` + `emailVerifiedAt !== null`, cotă atomică 250 MB (`SELECT ... FOR UPDATE` pe `users.storage_bytes`), limită streaming 10 MiB (+ overhead AES-GCM), rate limiting și `Cache-Control: no-store`.
- **`@terafolio/web`:**
  - Store `vault` & `useEntities` extinse la `'scale'` și `'document'`, `deleteClientCascade` extins peste `scales`, `documents` și ștergere locală + remote best-effort a `blobs`;
  - IndexedDB `localDb` v2 cu tabela `blobs` (criptat pe disc, cache LRU 50 MB pentru `pinned === 0`, persistență offline pentru `pinned === 1`, curățată la `wipeLocal()`);
  - Taburile **Scale & Evoluție** (formulare + grafic SVG propriu) și **Documente** (upload/preview/descărcare/offline-pin/ștergere) în `DossierScreen`, completând toate cele 6 taburi din design §10.2;
  - Supervizare (toggle dosar & ședință, badge, filtru bibliotecă, dialog + PDF leneș `supervision-pdf.tsx`);
  - Logo cabinet în `ProfileScreen` (upload/ștergere criptat ≤1 MB, afișare în `ProtocolScreen`, `protocol-pdf.tsx` și `supervision-pdf.tsx`);
  - **Rapoarte / Dashboard** (`/rapoarte` + `/rapoarte/financiar` cu redirect din `/financiar`), `NAV_ITEMS` = `Bibliotecă · Calendar · Rapoarte · Setări` (exact 4 taburi conform design §9!), cu 2 grafice SVG proprii interactive fără biblioteci externe.

**Spec & Design Reference:**
- `docs/superpowers/specs/2026-12-13-terafolio-v2-design.md` (§5.5, §7, §8, §9, §10.2, §10.6–10.8 — **are prioritate**)
- `docs/reference/scale-phq9-gad7-ro.md` (textele oficiale obligatorii + mențiunea de licență Pfizer/Spitzer/Williams/Kroenke)
- `docs/design/APPROVAL.md` (ecranul #2 *Scale & Evoluție* și #5 *Rapoarte / Dashboard*) și `apps/web/DESIGN.md`

**Decizii tehnice de planificare (față de design, cu motivul):**
1. **Logo-ul cabinetului (≤1 MB) este stocat ca blob criptat (`logoBlobId` + `logoMime` pe `ProfileData`)** în loc de base64 inline în `ProfileData`: păstrează plicul de sincronizare al profilului mic (<1 KiB, bine sub limita de 256 KiB a `POST /api/sync`), reutilizează exact aceeași infrastructură criptată `blobs` + cache offline (`pinned: 1`) și poate fi încărcat direct ca bytes în `@react-pdf/renderer` (PNG/JPEG) fără re-codare.
2. **Validare magic bytes pe client la upload documente & logo:** pe lângă verificarea `file.type` și a dimensiunii (10 MB document / 1 MB logo), clientul verifică header-ul binar (PDF `%PDF-`, PNG `\x89PNG`, JPEG `\xFF\xD8`, WebP `RIFF...WEBP`) înainte de criptare; fișierele SVG sau HTML sunt respinse strict (zero risc de XSS la deschiderea unui `blob:` URL!).
3. **Navigația se aliniază definitiv la design §9 (`Bibliotecă · Calendar · Rapoarte · Setări`):** `/rapoarte` deschide Dashboard-ul (KPI + grafice SVG), iar sub-tabul *Financiar* (`/rapoarte/financiar`) montează ecranul financiar existent din Etapa 3; ruta `/financiar` face redirect curat la `/rapoarte/financiar` pentru compatibilitate.
4. **Grafice SVG proprii 100% CSP-safe (zero inline `style=` și zero biblioteci externe):** toate coordonatele folosesc exclusiv atribute SVG geometrice (`x`, `y`, `width`, `height`, `cx`, `cy`, `d`, `viewBox`) și clase CSS pentru culori/tipografie — 0 încălcări `style-src 'self'`, navigabile cu tastatura (`tabIndex={0}` + tooltip accesibil `aria-live="polite"`).
5. **Împărțire pe ramură dedicată:** lucrul se face pe `feat/etapa4-scale-supervizare-documente-rapoarte` creată din `main` (`a875399`).

---

## Global Constraints (moștenite din Etapele 1–3, toate nenegociabile)

- **Limbă & Diacritice:** strict română (`ș ț Ș Ț`, zero sedile `ş ţ Ş Ţ`), inclusiv textele oficiale PHQ-9/GAD-7 normalizate. Garda: `pnpm check:diacritics`.
- **Fără dialoguri native:** zero `alert`, `confirm`, `prompt`.
- **CSP strict (`style-src 'self'`):** ZERO `<script>` inline, ZERO `style="..."` inline în JSX/HTML DOM, ZERO `<style>` injectate la runtime.
- **Zero-knowledge & Securitate `blobs`:**
  - Tabela `blobs` are `ENABLE` + `FORCE ROW LEVEL SECURITY` (`terafolio_app`); conturile neverificate nu pot urca blob-uri (`403 email_unverified`).
  - Fiecare blob este criptat client-side cu DEK + IV aleator 96-bit + `aadBlob(userId, blobId)` înainte de `PUT /api/blobs/:id`; serverul nu vede niciodată numele fișierului, MIME-ul sau conținutul.
  - Cache-ul local `localDb.blobs` stochează **exclusiv** ciphertext + IV (zero plaintext pe disc); `vault.lock()` revocă toate URL-urile `blob:` și golește memoria; `logout()` apelează `wipeLocal()` care șterge și `localDb.blobs`.
  - Rezumatul de caz PDF pentru supervizare NU conține niciodată nume reale sau date financiare/plăți.
- **Accesibilitate & Craft Floor (`DESIGN.md`):** WCAG 2.2 AA în Light & Warm-Charcoal Dark, ținte tactile ≥44×44 px pe mobil, 0 overflow orizontal.

## Review Focus

1. **Texte oficiale PHQ-9 & GAD-7 + semnal item 9:** fidelitate 100% față de `docs/reference/scale-phq9-gad7-ro.md` (normalizare `ș/ț` + corectura „v-a fost dificil să stați liniștit”), mențiunea de licență Pfizer afișată sub formulare, benzile de severitate exacte, semnal clinic vizibil pe rezultat ȘI pe antetul dosarului când `PHQ-9 item 9 > 0`.
2. **Securitate `blobs` pe server (RLS, cotă atomică 250 MB, cont neverificat):** test de izolare între 2 conturi, test `403` pe cont neverificat, test `413` la >10 MB și la depășirea cotei de 250 MB, decrementare atomică la `DELETE`.
3. **Cache local criptat LRU 50 MB & „Disponibil offline”:** zero plaintext în `localDb.blobs`, evacuare LRU automată a fișierelor ne-marcate când cache-ul depășește 50 MB, păstrare garantată pentru fișierele marcate `pinned: 1`, respingere fișiere SVG/HTML.
4. **Supervizare PDF anonimizat:** cuprinde codul, `#001`, statusul, vârsta, data începerii, frecvența, motivul, planul terapeutic, ultimele *N* protocoale (prioritizând cele marcate „Pentru supervizare”) și evoluția scalelor; **zero** date de plată; blocat când dosarul sau protocoalele incluse sunt provizorii.
5. **Grafice SVG interactive & 0 încălcări CSP:** tooltip accesibil la hover + focus tastatură, 0 `style=` inline, 0 violări `axe`, 0 overflow pe 390px și 1440px.

---

### Task 1: Contracte partajate (`@terafolio/shared`) — Scale clinice (PHQ-9, GAD-7, Stres 1–10), Documente, Logo & `aadBlob`

**Files:**
- Create: `packages/shared/src/domain/scale.ts`
- Create: `packages/shared/src/domain/document.ts`
- Create: `packages/shared/src/api/blobs.ts`
- Modify: `packages/shared/src/domain/profile.ts` (adaugă `logoBlobId: z.string().uuid().nullable().optional()`, `logoMime: LogoMimeSchema.nullable().optional()`)
- Modify: `packages/shared/src/domain/record.ts` (extinde `ENTITY_KINDS` cu `'scale'`, `'document'`, `EntityDataMap`, `AnyRecordPayload`, `LONG_TEXT_FIELDS`)
- Modify: `packages/shared/src/crypto.ts` (adaugă `aadBlob(userId, blobId)`), `packages/shared/src/index.ts`
- Modify: `apps/web/src/sync/engine.ts` (minimal exhaustive switch update pentru `'scale'` și `'document'` ca `pnpm verify` să rămână verde!)
- Test: `packages/shared/test/scales-documents.test.ts`

- [ ] **Step 1 (TDD RED):** Scrie `packages/shared/test/scales-documents.test.ts` verificând: scorarea exactă și toate benzile PHQ-9 (0–4 / 5–9 / 10–14 / 15–19 / 20–27) și GAD-7 (0–4 / 5–9 / 10–14 / 15–21), `hasPhq9RiskSignal` (item 9 > 0), validarea lungimii `answers` (9 pentru `phq9`, 7 pentru `gad7`, 1 cu valoare 1..10 pentru `stres10`), textele oficiale normalizate fără sedile și fără dublura „v-a fost-a fost”, `DocumentDataSchema` (respinge `image/svg+xml` și `text/html`, limite 10 MB / 1 MB logo), și `aadBlob`.
- [ ] **Step 2:** `pnpm -F @terafolio/shared test` → FAIL.
- [ ] **Step 3:** Implementează toate fișierele și actualizează `index.ts`.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(shared): scheme Scale clinice (PHQ-9/GAD-7/Stres), Documente, Logo și contracte blobs"`.

---

### Task 2: API server (`@terafolio/api`) — Tabela `blobs` cu RLS, rute `PUT/GET/DELETE /api/blobs/:id` & `GET /api/blobs/quota`

**Files:**
- Modify: `apps/api/src/db/schema.ts` (adaugă tabela `blobs`)
- Create: `apps/api/drizzle/0006_blobs.sql` + `apps/api/drizzle/0007_blobs_rls.sql` (`ENABLE` + `FORCE ROW LEVEL SECURITY` + `GRANT` pentru `terafolio_app`) + update `drizzle/meta/`
- Create: `apps/api/src/blobs/service.ts` (`putBlob`, `getBlob`, `deleteBlob`, `getQuota` — cu verificare `emailVerifiedAt !== null`, blocare `SELECT storage_bytes FROM users WHERE id = $1 FOR UPDATE`, cotă 250 MiB, max 10 MiB per blob)
- Create: `apps/api/src/blobs/routes.ts` (rute sub `/api/blobs`: `GET /quota`, `PUT /:id`, `GET /:id`, `DELETE /:id` cu rate-limit, validare UUID, `X-Terafolio-Blob-IV` base64url 12 bytes, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, streaming limitat)
- Modify: `apps/api/src/app.ts`, `apps/api/test/helpers/db.ts` (`truncateAll` include `blobs`)
- Test: `apps/api/test/blobs.test.ts`

- [ ] **Step 1 (TDD RED):** Scrie `apps/api/test/blobs.test.ts` testând pe PostgreSQL real: upload/download/delete roundtrip, izolare strictă RLS între 2 conturi, `403 email_unverified` pentru cont neverificat, `413` la fișier >10 MB și la depășirea cotei de 250 MB (folosind helper/config de cotă injectabil în test), idempotență la re-upload aceeași cheie + decrementare atomică la `DELETE` și `GET /api/blobs/quota`.
- [ ] **Step 2:** `pnpm -F @terafolio/api test test/blobs` → FAIL.
- [ ] **Step 3:** Generează migrația, adaugă RLS `0007_blobs_rls.sql`, implementează `service.ts` & `routes.ts` și montează în `app.ts`.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(api): stocare blobs criptate cu RLS, cotă 250 MB și protecție cont neverificat"`.

---

### Task 3: Store local, cache criptat LRU 50 MB (`localDb.blobs`), servicii Scale/Documente/Logo & `FakeServer` (`@terafolio/web`)

**Files:**
- Modify: `apps/web/src/local/db.ts` (upgrade Dexie la `version(2)` adăugând tabela `blobs: '&id, lastAccessedAt, pinned'`; actualizează `wipeLocal()` să șteargă și `localDb.blobs`)
- Modify: `apps/web/src/local/vault.ts` (adaugă `scale` și `document` în uniunea discriminată `schema`; adaugă `encryptBlob(blobId, bytes)` și `decryptBlob(blobId, ciphertext, iv)` cu `aadBlob(userId, blobId)`)
- Modify: `apps/web/src/local/entities.ts` (tipuri `ScaleRecord`, `DocumentRecord`, selectoare `selectScales`, `selectScalesForClient`, `selectDocuments`, `selectDocumentsForClient`, `hasClientPhq9Risk`)
- Create: `apps/web/src/local/blob-store.ts` (upload criptat cu validare magic bytes + `PUT /api/blobs/:id`, download la cerere cu cache local criptat LRU 50 MB, `pinBlobOffline(id, pinned)`, `evictBlobCacheLru(maxBytes = 50 MiB)`, `deleteBlob(id)`, `getBlobQuota()`, offline fallback curat)
- Create: `apps/web/src/local/scales.ts` (`createScaleResult`, `deleteScaleResult`)
- Modify: `apps/web/src/local/numbering.ts` (`deleteClientCascade` șterge și `scales` + `documents` ale clientului + curăță local/remote best-effort blob-urile aferente!)
- Modify: `apps/web/test/fake-server.ts` (adaugă rutele `/blobs/quota` și `/blobs/:id` pentru teste web)
- Test: `apps/web/src/local/blobs-and-scales.test.ts`

- [ ] **Step 1 (TDD RED):** Testează: criptare/decriptare `scale` și `document`, `encryptBlob`/`decryptBlob` cu respingere AAD la schimbare `blobId`/user, respingere fișiere SVG/HTML/magic-bytes invalide, LRU 50 MB (evacuează doar `pinned === 0`, păstrează `pinned === 1`), deschidere offline doar pentru fișiere din cache, `wipeLocal()` golește `localDb.blobs`, și `deleteClientCascade` șterge scalele, documentele și blob-urile clientului.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/local/blobs-and-scales` → FAIL.
- [ ] **Step 3:** Implementează toate fișierele.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): cache criptat LRU 50 MB pentru blobs, store scale/documente și cascade delete"`.

---

### Task 4: Navigație definitivă (`Bibliotecă · Calendar · Rapoarte · Setări`), texte românești Etapa 4 & iconițe

**Files:**
- Modify: `apps/web/src/shell/nav.ts` (`NAV_ITEMS` = `biblioteca`, `calendar`, `rapoarte` [`/rapoarte`, icon `'barChart'`], `setari` — exact 4 taburi conform design §9!)
- Modify: `apps/web/src/ui/Icons.tsx` (adaugă `barChart`, `activity`, `paperclip`, `upload`, `bookmark`, `wifi`, `image`, `flag`)
- Modify: `apps/web/src/text/ro.ts` (toate textele Etapa 4 cu diacritice cu virgulă: `nav.rapoarte`, `scales.*`, `supervision.*`, `documents.*`, `reports.*`, `profile.logo*`, `command.actions.reports`)
- Modify: `apps/web/src/features/auth/AuthGate.tsx` (adaugă `'/rapoarte'` în `workspacePrefixes`)
- Modify: `apps/web/src/router.tsx` (rute `/rapoarte` + `/rapoarte/financiar`, redirect `/financiar` → `/rapoarte/financiar` pentru compatibilitate)
- Modify tests: `apps/web/src/ui/stage2-ui.test.tsx`, `apps/web/src/shell/shell.test.tsx`, `apps/web/src/features/auth/auth.test.tsx`, `apps/web/src/features/command/search-index.ts`, `CommandPalette.tsx`, `command-palette.test.tsx`

- [ ] **Step 1 (TDD RED):** Actualizează testele de navigație, `AuthGate` și Command Palette pentru `rapoarte` + redirect `/financiar`.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/ui/stage2-ui src/features/auth/auth src/features/command` → FAIL.
- [ ] **Step 3:** Implementează modificările și verifică `pnpm check:diacritics`.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): navigație Rapoarte (4 taburi), texte Etapa 4 și iconițe scale/documente/grafice"`.

---

### Task 5: Scale clinice — Formulare PHQ-9 / GAD-7 / Stres 1–10, Grafic SVG de evoluție & Tabul „Scale & Evoluție” în Dosar

**Files:**
- Create în `apps/web/src/features/scales/`:
  - `ScaleFormSheet.tsx` (selector scală `PHQ-9 | GAD-7 | Stres 1–10`, dată, asociere opțională cu o ședință a clientului, itemii oficiali din `@terafolio/shared`, opțiune dificultate PHQ-9, mențiunea de licență Pfizer sub PHQ-9/GAD-7, scor live + bandă de severitate + banner alertă clinică când PHQ-9 item 9 > 0)
  - `ScaleTrendChart.tsx` (grafic SVG propriu — ZERO inline `style=`, puncte interactive focusabile cu tastatura, tooltip accesibil, benzi de referință discrete, legendă curată)
  - `ScalesTab.tsx` (selector filtru scală, grafic de evoluție, listă cronologică cu scor/severitate/alertă item 9, buton `+ Aplică scală`)
  - `scales.css` (Light + Dark WCAG AA, zero inline `style=`, ≥44px mobil)
- Modify: `apps/web/src/features/dossier/DossierScreen.tsx` (adaugă tabul **Scale & Evoluție** și semnal clinic vizibil în antetul dosarului când ultimul PHQ-9 are itemul 9 > 0!)
- Test: `apps/web/src/features/scales/scales.test.tsx`

- [ ] **Step 1 (TDD RED):** Testează completarea PHQ-9 (inclusiv item 9 > 0 aprinzând semnalul pe rezultat și pe dosar, afișarea mențiunii de licență), GAD-7 (verifică textul corectat la item 5), Stres 1–10, randarea graficului SVG cu tooltip accesibil la focus/click, și zero inline `style=`.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/features/scales` → FAIL.
- [ ] **Step 3:** Implementează componentele și integrează în `DossierScreen.tsx`.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): scale clinice PHQ-9/GAD-7/Stres 1-10, grafic SVG evoluție și alertă item 9"`.

---

### Task 6: Documente criptate în Dosar (`DocumentsTab`) & Logo cabinet criptat în Profil / Protocol / PDF

**Files:**
- Create în `apps/web/src/features/documents/`:
  - `DocumentsTab.tsx` (afișează cota contului din `getBlobQuota()`, upload fișier ≤10 MB PDF/PNG/JPEG/WebP/TXT cu validare magic bytes și progres, listă documente cu nume/dimensiune/dată, descărcare/previzualizare la cerere, toggle *„Disponibil offline”* cu badge local, indicator offline când blob-ul nu e în cache, ștergere cu confirmare custom)
  - `documents.css` (Light + Dark, zero `style=` inline, ≥44px mobil)
- Modify: `apps/web/src/features/dossier/DossierScreen.tsx` (adaugă al 6-lea tab **Documente** — toate cele 6 taburi din design §10.2 sunt acum complete!)
- Modify: `apps/web/src/features/settings/ProfileScreen.tsx` (secțiune *Logo cabinet*: upload PNG/JPEG ≤1 MB criptat ca blob cu `pinned: 1`, previzualizare curată din `blob:` URL revocat la unmount/lock, buton *Șterge logo*)
- Modify: `apps/web/src/features/protocol/ProtocolScreen.tsx` & `apps/web/src/pdf/protocol-pdf.tsx` (afișează logo-ul cabinetului în antetul protocolului și în PDF-ul A4 când este configurat, păstrând emblema implicită ACCPI ca fallback curat)
- Test: `apps/web/src/features/documents/documents.test.tsx`

- [ ] **Step 1 (TDD RED):** Testează upload document PDF valid, respingere SVG/HTML și >10 MB, descărcare la cerere + toggle „Disponibil offline”, ștergere cu confirmare custom, upload/ștergere logo în `ProfileScreen` și integrarea logo-ului în `protocol-pdf.tsx`.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/features/documents src/pdf/protocol-pdf` → FAIL.
- [ ] **Step 3:** Implementează componentele și integrările.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): tab Documente criptate cu cache offline și logo cabinet în profil/protocol/PDF"`.

---

### Task 7: Pregătire Supervizare — Marcare dosar/ședință, filtru Bibliotecă & PDF A4 Rezumat de caz anonimizat

**Files:**
- Create: `apps/web/src/pdf/supervision-pdf.tsx` (încărcat leneș prin dynamic `import()`! Generează `Rezumat-supervizare-{nr}-{cod}.pdf` cu: cod, `#001`, status, vârstă, data începerii, frecvență, motiv, plan terapeutic, ultimele *N* protocoale — prioritizând cele marcate `supervision: true` — și evoluția scalelor; **ZERO nume reale și ZERO date de plată/tarif!**)
- Create: `apps/web/src/features/supervision/SupervisionSummaryDialog.tsx` (dialog custom: alegere *N* protocoale [3, 5, 10, toate — implicit 5], previzualizare contor protocoale selectate + scale, blocat cu mesaj clar dacă dosarul sau vreun protocol inclus e provizoriu, export via `shareOrDownloadPdf`)
- Modify:
  - `apps/web/src/features/dossier/DossierScreen.tsx` (buton toggle *Pentru supervizare* + buton *Rezumat supervizare (PDF)*)
  - `apps/web/src/features/dossier/SessionsTab.tsx` (insignă `Supervizare` pe ședințele marcate)
  - `apps/web/src/features/protocol/ProtocolScreen.tsx` (toggle *Pentru supervizare* în bara de acțiuni — ascuns în Mod Focus și `@media print`, nu generează revizie clinică)
  - `apps/web/src/features/library/LibraryScreen.tsx` & `library-utils.ts` (filtru toggle *Supervizare* + indicator discret pe raft/listă)
- Test: `apps/web/src/pdf/supervision-pdf.test.ts`, `apps/web/src/features/supervision/supervision.test.tsx`

- [ ] **Step 1 (TDD RED):** Testează: toggle supervizare pe dosar & ședință + filtrare în Bibliotecă, prioritizarea ședințelor marcate în selecția ultimelor *N* protocoale, generarea PDF-ului valid (`%PDF-`, `/FontFile2`, zero date de plată/tarif), și blocarea exportului când dosarul/protocolul e provizoriu.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/pdf/supervision-pdf src/features/supervision` → FAIL.
- [ ] **Step 3:** Implementează toate fișierele și conectările.
- [ ] **Step 4:** `pnpm verify` + `pnpm -F @terafolio/web build` (confirmă că `supervision-pdf` rămâne chunk leneș!) → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): supervizare pe dosare/ședințe și export PDF A4 rezumat de caz anonimizat"`.

---

### Task 8: Rapoarte / Dashboard — Calcul metrici cabinet & Grafice SVG interactive (12 luni + venituri)

**Files:**
- Create: `apps/web/src/lib/reports.ts` (funcții pure: `computePracticeReport(clients, sessions, appointments, todayIso)` → dosare pe status `activ|pauza|incheiat`, ședințe luna curentă, rata anulare & neprezentare ultimele 90 zile, programări următoarele 7 zile, serie 12 luni `sessionsByMonth`, serie 12 luni `revenueByMonth` + distribuție pe metode `cash|card|transfer`)
- Create în `apps/web/src/features/reports/`:
  - `SessionsBarChart.tsx` (grafic SVG propriu bare „Ședințe pe lună — ultimele 12 luni”, hover + focus tastatură + tooltip accesibil, ZERO inline `style=`)
  - `RevenueChart.tsx` (grafic SVG propriu distribuția veniturilor pe lună + defalcare pe metode, ZERO inline `style=`)
  - `ReportsLayout.tsx` (wrapper cu `WorkspaceShell` și sub-navigație *Dashboard* `/rapoarte` · *Financiar* `/rapoarte/financiar`)
  - `DashboardScreen.tsx` (4 carduri KPI + cele 2 grafice SVG + lista programărilor din următoarele 7 zile cu link rapid către Calendar)
  - `reports.css` (Light + Dark WCAG AA, `tabular-nums`, zero `style=` inline, 0 overflow la 390px și 1440px)
- Modify: `apps/web/src/features/financial/FinancialScreen.tsx` (suport embedded în `ReportsLayout` fără dublu `WorkspaceShell`), `apps/web/src/router.tsx`
- Test: `apps/web/src/features/reports/reports.test.tsx`

- [ ] **Step 1 (TDD RED):** Testează calculele pure din `reports.ts` (statusuri dosare, rata anulare/neprezentare 90 zile incluzând împărțire la 0, următoarele 7 zile, serie 12 luni peste schimbare de an), randarea `DashboardScreen` + navigarea la sub-tabul *Financiar* + tooltip tastatură pe ambele grafice SVG + zero inline `style=`.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/features/reports` → FAIL.
- [ ] **Step 3:** Implementează componentele și stilurile conform machetei aprobate (`Screen 5 — Rapoarte / Dashboard`, Light + Dark).
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): dashboard Rapoarte cu indicatori cabinet și grafice SVG interactive 12 luni"`.

---

### Task 9: Suita E2E Playwright (Etapa 4 + Etapele 1–3, build de producție, 0 încălcări CSP)

**Files:**
- Modify: `apps/e2e/tests/financial.spec.ts` (actualizează navigarea prin tabul `Rapoarte` → sub-tab `Financiar`, păstrând și verificarea redirectului `/financiar`)
- Create în `apps/e2e/tests/`:
  - `scales-supervision.spec.ts` (completare PHQ-9 cu item 9 > 0 → semnal clinic pe rezultat și dosar + grafic SVG, GAD-7, Stres 1–10; toggle supervizare pe dosar & ședință, filtru Bibliotecă, descărcare PDF rezumat supervizare verificat cu `pdfjs-dist` — conține plan + protocoale + scale și ZERO tarife/plăți)
  - `documents-logo.spec.ts` (upload PDF criptat în dosar, previzualizare/descărcare, toggle *Disponibil offline*, verificare zero plaintext în IndexedDB `blobs`, upload logo PNG în profil și apariție în protocol, ștergere document & logo)
  - `reports.spec.ts` (verificare KPI-uri reale în Dashboard, interacțiune tooltip pe graficele SVG 12 luni & venituri, comutare *Dashboard ↔ Financiar*, 0 încălcări CSP)

- [ ] **Step 1:** Scrie specificațiile E2E.
- [ ] **Step 2:** `pnpm build && pnpm -F @terafolio/e2e test` → toate testele (Etapele 1–4) PASS pe `chromium-mobile` și `chromium-desktop` cu **0 încălcări CSP**.
- [ ] **Step 3:** Repară eventualele cauze reale descoperite de E2E.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "test(e2e): scale clinice, supervizare PDF, documente/logo criptate și rapoarte SVG"`.

---

### Task 10: Revizie vizuală `impeccable`, audit `axe`, `DESIGN.md` & Audit de securitate Etapa 4

**Files:**
- Modify: `apps/e2e/capture/surfaces.capture.ts` (adaugă capturile Phase 4: Tab Scale & Evoluție + Formular PHQ-9 + Alertă item 9, Tab Documente, Dialog Supervizare, Profil Logo, Dashboard Rapoarte + Grafice SVG la 390×844 și 1440×900, Light și Dark)
- Modify: `apps/web/DESIGN.md`, `apps/web/.impeccable/design.json`, `docs/SECURITY-NOTES.md`, `README.md`

- [ ] **Step 1 (Capturi Phase 4 & `axe` audit):** `TERAFOLIO_AUDIT=1` pe toate 4 combinațiile (mobil/desktop × light/dark) → **0 încălcări `axe`**, **0 overflow orizontal**, **0 ținte <44×44 px pe mobil**.
- [ ] **Step 2 (Audit independent de securitate Backend + Frontend Etapa 4):**
  - Verifică RLS `ENABLE` + `FORCE` pe `blobs`, blocare upload pentru cont neverificat, atomicitate cotă 250 MB, respingere SVG/HTML + magic bytes, zero plaintext în `localDb.blobs`, zero date de plată în PDF-ul de supervizare, `vault.lock()` și `logout()` curățând `blob:` URL-urile și `localDb.blobs`, 0 încălcări CSP pe graficele SVG.
  - Repară toate constatările Critice și Importante cu teste de regresie.
- [ ] **Step 3 (Verificare finală):** `pnpm verify` + `pnpm build` + `pnpm -F @terafolio/e2e test` → 100% verde.
- [ ] **Step 4: Commit** — `git commit -m "chore(etapa4): revizie vizuală, audit axe, DESIGN.md și audit de securitate"`.
