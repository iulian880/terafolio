# Terafolio v2 — Etapa 3 (Calendar & Evidență financiară) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un psihoterapeut autentificat își gestionează complet **Calendarul de programări** (vederi *Agendă* cu indicator `· Azi`, *Săptămână* și *Lună*, programări individuale și recurente săptămânal/bilunar în ora locală `Europe/Bucharest` cu suport corect pentru trecerea la ora de vară/iarnă, modificări/anulări pe ocurență sau pe întreaga serie, statusuri de prezență cu deschidere directă a protocolului legat, tabul *Programări* în dosar, contorul real `M cu programare azi` în bibliotecă, export `.ics` local strict anonimizat cu avertisment de confidențialitate) și **Evidența financiară** (marcare status plată *Plătită / Neplătită / Pro bono*, metodă *Cash / Card / Transfer* și sumă direct pe ședință și din registrul lunar, insignă de plată în tabul *Ședințe*, sumar lunar încasări/restanțe/defalcare pe metode, export `.csv` local pentru contabilitate UTF-8 BOM cu separator `;` fără cod de client sau date clinice, plus butonul *„Exportă CSV-ul financiar înainte”* în dialogul de ștergere a dosarului) — totul criptat E2EE zero-knowledge, offline-first, fără migrare DB pe server, în designul aprobat *Atelier Pânză de Carte & Alamă*.

**Architecture:**
- **Zero modificări necesare pe serverul API (`@terafolio/api`) și zero migrații PostgreSQL:** toate programările (`kind: 'appointment'`) sunt înregistrări criptate client-side în tabela opacă `records` existentă, iar câmpurile financiare (`paymentStatus`, `paymentMethod`, `paymentAmount`, `appointmentId`) există deja pe `SessionData` încă din Etapa 2. Serverul rămâne complet orb la ore, programări, prezențe și sume.
- **`@terafolio/shared`:** schema `AppointmentData` (`date`, `startTime`, `tz`, `durationMin`, `status`, `note`, `series`, `overrides`, `sessionId`), extinderea `EntityKind = 'profile' | 'client' | 'session' | 'appointment'`, `LONG_TEXT_FIELDS.appointment = ['note']`, plus motorul pur de expandare a recurențelor în ora locală `Europe/Bucharest` (DST-safe prin `Intl.DateTimeFormat`, zero dependențe externe grele).
- **`@terafolio/web`:**
  - Extinderea `vault`, `useEntities`, `merge3` și `saveQueue` cu `appointment` și reuniune per-cheie (`originalDate`, după `hlc`) pe `overrides`, astfel încât două dispozitive care actualizează ocurențe diferite ale aceleiași serii să nu se suprascrie reciproc;
  - `deleteClientCascade` extins să șteargă (tombstone) și toate programările clientului;
  - Generatoare locale pure pentru `.ics` (RFC 5545, `VTIMEZONE` `Europe/Bucharest`, titlu strict `Ședință #001`) și `.csv` (UTF-8 BOM, `;`, neutralizare CSV-injection, zero cod/date clinice);
  - Navigație actualizată la 4 taburi (`Bibliotecă · Calendar · Financiar · Setări`), `CalendarScreen` (Agendă / Săptămână / Lună + `AppointmentSheet` + `IcsExportDialog`), `AppointmentsTab` & „Exportă CSV înainte” în `DossierScreen`, control plată pe `ProtocolScreen` (ascuns la print și în Mod Focus, fără a polua reviziile clinice), `FinancialScreen` și extinderea Command Palette (`Ctrl/Cmd+K`) cu programări și acțiuni rapide.

**Spec & Design Reference:**
- `docs/superpowers/specs/2026-12-13-terafolio-v2-design.md` (§6.3, §7, §9, §10.1, §10.2, §10.4, §10.5 — **are prioritate**)
- `docs/superpowers/specs/2026-12-13-terafolio-v2-requirements.md` (§4.4–4.5)
- `docs/design/APPROVAL.md` (ecranele aprobate #4 *Calendar & Programări* și #5 *Sumar financiar lunar & CSV*) și `apps/web/DESIGN.md`

**Decizii tehnice de planificare (față de design, cu motivul):**
1. **Ora locală explicită (`date: YYYY-MM-DD`, `startTime: HH:mm`, `tz: 'Europe/Bucharest'`) în loc de timestamp UTC:** o programare săptămânală la `10:00` rămâne la `10:00` atât în EET (UTC+2), cât și în EEST (UTC+3), fără derivă la schimbarea orei de vară/iarnă. Conversia la UTC (când e necesară) se face prin `Intl.DateTimeFormat` nativ, zero biblioteci de timezone, zero impact în bundle.
2. **Reuniune CRDT per ocurență pe `overrides`:** fiecare intrare din `overrides[originalDate]` poartă `hlc: string`. Atât `merge3`, cât și `rebaseLocal` îmbină `overrides` cheie cu cheie păstrând intrarea cu `hlc` mai mare — dacă telefonul marchează marțea curentă `Efectuată` și laptopul anulează marțea viitoare, ambele modificări supraviețuiesc fără pierderi.
3. **Legătură idempotentă Programare ↔ Protocol:** atât `AppointmentData.sessionId` (pentru programări individuale), cât și `AppointmentOverride.sessionId` (pentru ocurențe dintr-o serie recurentă) rețin UUID-ul ședinței create, în paralel cu `SessionData.appointmentId`. Apăsarea repetată pe „Deschide protocolul” deschide ședința deja creată (dacă nu a fost ștearsă), fără a genera protocoale duplicate.
4. **Editarea plății pe un protocol finalizat NU creează o revizie clinică:** reviziile (`revisions[]`) urmăresc strict conținutul clinic (`date`, `q1..q5`) conform design §7 & §10.3; marcarea plății după ședință actualizează doar `paymentStatus`, `paymentMethod` și `paymentAmount`.
5. **Navigația în Etapa 3 are exact 4 elemente (`Bibliotecă`, `Calendar`, `Financiar`, `Setări`):** niciun tab „în curând”; în Etapa 4, când intră graficele și KPI-urile *Rapoarte*, tabul `Financiar` se integrează în `Rapoarte` (`/rapoarte` + `/rapoarte/financiar`, cu redirect de compatibilitate de la `/financiar`), menținând bara de jos pe mobil la exact 4 taburi conform design §9.
6. **Împărțire pe ramură dedicată:** lucrul se face pe `feat/etapa3-calendar-financiar` creată din `main` (`e981a2d`).

---

## Global Constraints (moștenite din Etapele 1–2, toate nenegociabile)

- **Limbă & Diacritice:** interfață strict în română (`apps/web/src/text/ro.ts`), diacritice cu virgulă (`ș ț Ș Ț`), zero sedile (`ş ţ Ş Ţ`). Garda: `pnpm check:diacritics`.
- **Fără dialoguri native:** fără `alert`, `confirm`, `prompt`. Toate confirmările, avertismentele de export `.ics` și foile de programare sunt componente React Aria accesibile.
- **CSP strict (`style-src 'self'`):** ZERO `<script>` inline, ZERO `style="..."` inline în JSX/HTML DOM, ZERO biblioteci care injectează `<style>` la rulare.
- **Zero-knowledge & Confidențialitate la export:**
  - Niciun detaliu de programare (oră, notă, client) și nicio sumă/plată NU ajunge în clar pe server, în IndexedDB, în loguri, în URL-uri sau în `localStorage` (doar preferința pură de vedere `'agenda' | 'saptamana' | 'luna'` stă în `localStorage['terafolio.calendar.view']`).
  - Exportul `.ics` conține exclusiv titlul `Ședință #001` (fără cod de client, fără motiv, fără notițe clinice) și afișează un avertisment explicit despre prezența orelor înainte de descărcare.
  - Exportul `.csv` folosește UTF-8 cu BOM și `;`, coloanele `Data;Dosar;Sumă (RON);Status;Metodă` (`#001` fără cod de client și fără conținut clinic) și neutralizează formulele Excel (`=`, `+`, `-`, `@`).
  - La blocare (`vault.lock()`), toate programările, sumele, dialogurile și URL-urile de descărcare `blob:` sunt curățate/revocate imediat.
- **Accesibilitate & Craft Floor (`DESIGN.md`):** WCAG 2.2 AA în Light și Warm-Charcoal Dark, contrast ≥4.5:1 text / ≥3:1 focus, ținte tactile ≥44×44px pe mobil, 0 overflow orizontal la 390px și 1440px.

## Review Focus

1. **Expandare recurențe & DST (`Europe/Bucharest`):** săptămânal și bilunar peste ultima duminică din martie (03:00→04:00) și ultima duminică din octombrie (04:00→03:00) păstrează exact aceeași oră locală (`10:00`) și nu omit/dublează nicio zi.
2. **Editare / anulare serie vs ocurență + merge multi-dispozitiv:** modificarea unei singure ocurențe (mutare dată/oră, status, anulare) nu afectează restul seriei, iar două dispozitive care editează ocurențe diferite ale aceleiași serii fuzionează curat fără pierdere de date; conflictele pe `note` intră în `conflicts[]`.
3. **Flux „Efectuată” → „Deschide protocolul”:** creează ședință legată cu data efectivă a programării și tariful clientului; click-urile ulterioare deschid aceeași ședință fără duplicate; ștergerea dosarului face cascade și peste programări.
4. **Confidențialitate `.ics` și `.csv`:** zero scurgeri de cod client (`AM`), motiv sau text clinic; `.ics` valid RFC 5545 cu `VTIMEZONE` și avertisment pre-descărcare; `.csv` cu UTF-8 BOM, `;` și protecție formula-injection.
5. **Plăți pe protocol & sumar lunar:** editarea plății pe un protocol finalizat nu adaugă revizii clinice; bara de plată dispare în Mod Focus și la `@media print`; `pnpm -F @terafolio/e2e test` trece cu **0 încălcări CSP** și 0 violări `axe`.

---

### Task 1: Contracte partajate (`@terafolio/shared`) — `AppointmentData`, recurențe `Europe/Bucharest` (DST) și `EntityKind`

**Files:**
- Create: `packages/shared/src/domain/appointment.ts`
- Create: `packages/shared/src/domain/recurrence.ts`
- Modify: `packages/shared/src/domain/record.ts`, `packages/shared/src/index.ts`
- Test: `packages/shared/test/appointment-recurrence.test.ts`

**Interfaces:**
- Produces (`appointment.ts`):
  - `APPOINTMENT_STATUSES = ['programata', 'confirmata', 'efectuata', 'anulata', 'neprezentare'] as const`
  - `RECURRENCE_FREQS = ['weekly', 'biweekly'] as const`
  - `LocalTimeSchema` (`HH:mm`, `00:00`–`23:59`), `AppointmentSeriesSchema` (`{ freq, until: IsoDate | null, count: int 1..260 | null }`), `AppointmentOverrideSchema` (`{ status?, date?, startTime?, durationMin?, note?, sessionId?: uuid | null, hlc: string }`), `AppointmentDataSchema` (`clientId`, `date`, `startTime`, `tz` default `'Europe/Bucharest'`, `durationMin` 10..240, `status`, `note` max 5000, `series`, `overrides`, `sessionId: uuid | null`).
- Produces (`recurrence.ts`):
  - `ExpandedOccurrence`: `{ appointmentId, clientId, originalDate, effectiveDate, startTime, endTime, tz, durationMin, status, note, isRecurring, hasOverride, sessionId }`.
  - `addDaysIso(date, days)`, `compareIsoDate(a, b)`, `addMinutesToLocalTime(date, time, minutes)`, `weekBoundsIso(date)` (Luni–Duminică), `monthGridIso(year, month)` (matrice completă Luni–Duminică de 4–6 săptămâni).
  - `zonedDateTimeToUtc(date, time, tz = 'Europe/Bucharest'): Date` (calcul precis al offsetului cu `Intl.DateTimeFormat`, tratare deterministă la DST spring-forward / fall-back).
  - `expandAppointmentOccurrences(id, data, rangeStart, rangeEnd): ExpandedOccurrence[]` (include inclusiv ocurențe mutate prin `overrides` din afara intervalului în interiorul `[rangeStart, rangeEnd]` și exclude ocurențele mutate în afara intervalului).
- Modifies (`record.ts`): adaugă `'appointment'` în `ENTITY_KINDS`, `EntityDataMap`, `AnyRecordPayload` și `LONG_TEXT_FIELDS.appointment = ['note']`.

- [ ] **Step 1 (TDD RED):** Scrie `packages/shared/test/appointment-recurrence.test.ts` acoperind validarea schemelor, programare unică, recurențe `weekly` și `biweekly` cu `until` și `count`, mutare/anulare ocurență prin `overrides` peste marginile intervalului, conversia `zonedDateTimeToUtc` peste tranzițiile DST din martie și octombrie în `Europe/Bucharest`, și calculele `weekBoundsIso` / `monthGridIso`.
- [ ] **Step 2:** `pnpm -F @terafolio/shared test` → FAIL.
- [ ] **Step 3:** Implementează `appointment.ts`, `recurrence.ts`, actualizează `record.ts` și `index.ts`.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(shared): schemă Appointment, recurențe Europe/Bucharest DST și EntityKind extins"`.

---

### Task 2: Store local, criptare, merge CRDT `overrides`, operații programări & cascade delete (`@terafolio/web`)

**Files:**
- Modify: `apps/web/src/local/vault.ts` (adaugă `appointment` în uniunea discriminată Zod)
- Modify: `apps/web/src/local/entities.ts` (tip `AppointmentRecord`, `selectAppointments`, `selectAppointment`, `selectAppointmentsForClient`, `selectTodayAppointmentClientCount`)
- Modify: `apps/web/src/sync/merge.ts`, `apps/web/src/local/save-queue.ts`, `apps/web/src/sync/engine.ts` (`mergeAppointmentOverrides` per `originalDate` după `hlc`, observare `hlc` în `rebaseLocal`, branch `'appointment'` în `mergePayload`)
- Create: `apps/web/src/local/appointments.ts` (`createAppointmentRecord`, `updateAppointmentOccurrence`, `updateAppointmentSeries`, `cancelAppointment`, `markAttendanceAndOpenProtocol`)
- Modify: `apps/web/src/local/numbering.ts` (`deleteClientCascade` șterge și toate programările clientului și verifică `saveQueue.has` pentru ele)
- Test: `apps/web/src/local/appointments.test.ts`

- [ ] **Step 1 (TDD RED):** Scrie `apps/web/src/local/appointments.test.ts` testând:
  - criptare/decriptare `appointment` prin `vault` și zero plaintext în IndexedDB;
  - creare programare individuală și recurentă, `selectTodayAppointmentClientCount` (numără clienți distincți cu programări active/neanulate azi, ignoră anulatele și orfanii);
  - `updateAppointmentOccurrence` (modifică doar ocurența vizată cu `hlc`) vs `updateAppointmentSeries` vs `cancelAppointment`;
  - merge pe 2 dispozitive: ocurențe diferite editate offline pe aceeași serie se păstrează ambele; editări concurente pe `note` produc `conflicts[]`;
  - `markAttendanceAndOpenProtocol`: marchează `efectuata`, creează ședință legată cu `date = effectiveDate` și `appointmentId`, salvează `sessionId` pe programare/override, iar un al doilea apel returnează aceeași ședință fără duplicat (dar recreează dacă ședința veche a fost ștearsă);
  - `deleteClientCascade` șterge (tombstone) clientul, ședințele ȘI programările lui.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/local/appointments` → FAIL.
- [ ] **Step 3:** Implementează modificările în `vault.ts`, `entities.ts`, `merge.ts`, `save-queue.ts`, `engine.ts`, `numbering.ts` și `appointments.ts`.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): store programări, merge CRDT per ocurență, legătură protocol și cascade delete"`.

---

### Task 3: Generatoare locale pure — Export `.ics` anonimizat și Sumar & Export `.csv` financiar

**Files:**
- Create: `apps/web/src/lib/ics-export.ts`
- Create: `apps/web/src/lib/financial.ts`
- Test: `apps/web/src/lib/ics-and-csv.test.ts`

**Interfaces:**
- Produces (`ics-export.ts`):
  - `defaultIcsRange(todayIso): { from: IsoDate; to: IsoDate }` (implicit azi → +3 luni calendaristice);
  - `buildCalendarIcs(occurrences, clientsById, opts): string` — RFC 5545 cu `\r\n`, line folding ≤75 octeți UTF-8, `VTIMEZONE` standard `Europe/Bucharest`, `DTSTART;TZID=Europe/Bucharest:...`, `DTEND;TZID=Europe/Bucharest:...`, `SUMMARY:Ședință #001` (STRICT fără cod client, motiv sau notițe!), exclude `anulata` și clienții șterși, `UID` determinist;
  - `icsFilename(from, to): string`.
- Produces (`financial.ts`):
  - `computeMonthlySummary(sessions, clientsById, yearMonth: string)` → `{ yearMonth, paidTotal, paidCount, unpaidTotal, unpaidCount, proBonoCount, totalSessions, byMethod: { cash, card, transfer, unspecified }, rows }`;
  - `buildFinancialCsv(sessions, clientsById, opts?: { yearMonth?: string; clientId?: string }): string` — începe cu `\uFEFF` (UTF-8 BOM), separator `;`, `\r\n`, antet `Data;Dosar;Sumă (RON);Status;Metodă`, coloana Dosar `#001` (ZERO cod client, ZERO text clinic!), neutralizare CSV formula-injection;
  - `financialCsvFilename(opts?: { yearMonth?: string; dossierNumber?: number }): string`.

- [ ] **Step 1 (TDD RED):** Scrie `apps/web/src/lib/ics-and-csv.test.ts` verificând structura RFC 5545, `VTIMEZONE`, date peste DST, absența absolută a codului client/notițelor/motivului în `.ics`, excluderea anulatelor, sumarul lunar pe toate statusurile/metodele, BOM + `;` + absența codului/textului clinic + neutralizarea formulelor (`=CMD|...`) în `.csv`.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/lib/ics-and-csv` → FAIL.
- [ ] **Step 3:** Implementează `ics-export.ts` și `financial.ts`.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): generatoare locale pure pentru export .ics anonimizat și sumar/CSV financiar"`.

---

### Task 4: Navigație Etapa 3, texte românești, iconițe & contor real „M cu programare azi” în Bibliotecă

**Files:**
- Modify: `apps/web/src/shell/nav.ts` (`NAV_ITEMS` = `biblioteca`, `calendar`, `financiar`, `setari`)
- Modify: `apps/web/src/ui/Icons.tsx` (adaugă `calendar`, `wallet`, `clock`, `repeat`, `edit`, `externalLink`)
- Modify: `apps/web/src/text/ro.ts` (texte complete cu diacritice cu virgulă pentru Calendar, Programări, Export `.ics`, Financiar, Plăți, Tab Programări în dosar, Command Palette Etapa 3 și conflict `note`)
- Modify: `apps/web/src/features/auth/AuthGate.tsx` (adaugă `/calendar` și `/financiar` în `workspacePrefixes`)
- Modify: `apps/web/src/features/library/LibraryScreen.tsx` (leagă `selectTodayAppointmentClientCount(state, todayIsoDate())` în antetul bibliotecii!)
- Modify: `apps/web/src/router.tsx` (rute `/calendar` și `/financiar` cu placeholder curat până la Task 6 & 8)
- Modify tests: `apps/web/src/ui/stage2-ui.test.tsx`, `apps/web/src/features/auth/auth.test.tsx`, `apps/web/src/features/library/library.test.tsx`

- [ ] **Step 1 (TDD RED):** Actualizează/adaugă teste pentru cele 4 taburi din `NAV_ITEMS`, protecția `AuthGate` pe `/calendar` și `/financiar`, și afișarea reală `"2 dosare • 1 cu programare azi"` în `LibraryScreen` (ignorând programările anulate).
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/ui/stage2-ui src/features/auth/auth src/features/library/library` → FAIL.
- [ ] **Step 3:** Implementează modificările și verifică zero sedile prin `pnpm check:diacritics`.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): navigație Calendar/Financiar, texte Etapa 3 și contor programări azi în Bibliotecă"`.

---

### Task 5: Foaia de creare/editare programare (`AppointmentSheet`) și Dialogul de export `.ics` (`IcsExportDialog`)

**Files:**
- Create în `apps/web/src/features/calendar/`:
  - `AppointmentSheet.tsx` (creare & editare programare unică/recurentă: client `#001 · COD`, dată, oră start, durată, recurență săptămânal/bilunar + sfârșit opțional `until` sau `count`, status prezență, notiță cu `AutoGrowTextarea` + `ConflictBanner`/`ConflictSheet`; la editarea unei serii recurente oferă selecție explicită *„Doar această ocurență”* vs *„Toată seria”*, acțiune *„Marchează efectuată și deschide protocolul”* / *„Deschide protocolul”*, și anulare cu confirmare custom)
  - `IcsExportDialog.tsx` (interval implicit azi → +3 luni, banner de avertisment confidențialitate privind orele, contor ocurențe eligibile, descărcare `.ics` via `downloadBlob`)
- Modify: `apps/web/src/features/conflicts/ConflictSheet.tsx` (suport `AppointmentRecord` + eticheta `note` pentru rezolvarea conflictelor pe notițele programării!)
- Test: `apps/web/src/features/calendar/appointment-sheet.test.tsx`

- [ ] **Step 1 (TDD RED):** Testează crearea unei programări recurente săptămânale, editarea unei singure ocurențe vs întreaga serie, acțiunea „Efectuată → Deschide protocolul” (navigare spre `/protocoale/:id` și idempotență la redeschidere), anularea fără `window.confirm`, bannerul de avertisment + descărcarea `.ics` în `IcsExportDialog`, și zero inline `style=`.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/features/calendar/appointment-sheet` → FAIL.
- [ ] **Step 3:** Implementează `AppointmentSheet.tsx`, `IcsExportDialog.tsx` și suportul `AppointmentRecord` în `ConflictSheet.tsx`.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): foaie programare recurentă/ocurență, legătură protocol și dialog export .ics"`.

---

### Task 6: Ecranul Calendar — Vederi Agendă (`· Azi`), Săptămână și Lună

**Files:**
- Create în `apps/web/src/features/calendar/`:
  - `CalendarScreen.tsx` (folosește `WorkspaceShell`, comutator `Agendă | Săptămână | Lună` persistat în `localStorage['terafolio.calendar.view']`, navigare `< / Azi / >`, `+ Programare`, `Exportă .ics`, suport query params `?data=YYYY-MM-DD&nou=1&programare=ID` pentru deep-link din Command Palette)
  - `AgendaView.tsx` (grupată pe zile cu insigna clară `· Azi`, interval orar, `#001 · COD`, recurență, pill de prezență + acțiuni rapide)
  - `WeekView.tsx` (Luni–Duminică; grilă 7 coloane pe desktop, listă structurată pe mobil fără overflow orizontal la 390px, evidențiere cu alamă pe ziua curentă, click pe zi/ocurență)
  - `MonthView.tsx` (grilă Luni–Duminică cu indicatori pe zile + panou detaliu al zilei selectate)
  - `calendar.css` (Light + Warm-Charcoal Dark, zero `style=` inline, ținte ≥44px pe mobil)
- Modify: `apps/web/src/router.tsx` (montează `<CalendarScreen />` pe `/calendar`)
- Test: `apps/web/src/features/calendar/calendar.test.tsx`

- [ ] **Step 1 (TDD RED):** Testează afișarea `· Azi` în Agendă, comutarea `Agendă ↔ Săptămână ↔ Lună` cu persistență în `localStorage['terafolio.calendar.view']`, navigarea între săptămâni/luni și revenirea la „Azi”, filtrarea programărilor pe ziua selectată în Lună, deschiderea `AppointmentSheet` și `IcsExportDialog`, și zero inline `style=`.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/features/calendar` → FAIL.
- [ ] **Step 3:** Implementează componentele și stilurile conform machetei aprobate (`Screen 4 — Calendar & Programări`, Light + Dark).
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): ecran Calendar cu vederi Agendă (· Azi), Săptămână și Lună"`.

---

### Task 7: Integrare Dosar — Tabul „Programări”, insigna de plată în „Ședințe” & „Exportă CSV înainte” la ștergere

**Files:**
- Create: `apps/web/src/features/dossier/AppointmentsTab.tsx` (programările viitoare + istoricul recent al clientului, `+ Programare` pre-selectat pe client, status prezență & „Deschide protocolul”, click → `AppointmentSheet`)
- Modify: `apps/web/src/ui/ConfirmCodeDialog.tsx` (slot opțional `extraAction?: ReactNode` pentru acțiuni auxiliare sigure înainte de confirmarea distructivă)
- Modify: `apps/web/src/features/dossier/DossierScreen.tsx` (adaugă tabul **Programări** cu contor, avertisment actualizat în dialogul de ștergere că se șterg ședințele, plățile și programările, plus butonul *„Exportă CSV-ul financiar înainte”* care descarcă CSV-ul clientului fără a închide dialogul)
- Modify: `apps/web/src/features/dossier/SessionsTab.tsx` (afișează insigna de plată per ședință: *Plătită · 250 RON · Card* / *Neplătită · 250 RON* / *Pro bono*)
- Modify: `apps/web/src/features/dossier/dossier.css`
- Test: `apps/web/src/features/dossier/dossier.test.tsx`

- [ ] **Step 1 (TDD RED):** Extinde `dossier.test.tsx` testând: tabul *Programări* (creare programare din dosar, afișare viitoare/trecute, deschidere protocol), insigna de plată în tabul *Ședințe*, și dialogul de ștergere oferind „Exportă CSV-ul financiar înainte” + ștergerea în cascadă inclusiv a programărilor.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/features/dossier` → FAIL.
- [ ] **Step 3:** Implementează modificările.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): tab Programări în dosar, insignă plată în Ședințe și export CSV înainte de ștergere"`.

---

### Task 8: Evidență financiară — Control plată pe Protocol & Ecranul „Financiar” (Sumar lunar + Export CSV)

**Files:**
- Modify: `apps/web/src/features/protocol/ProtocolScreen.tsx`, `apps/web/src/features/protocol/protocol.css` (secțiune compactă de plată — status `Plătită | Neplătită | Pro bono`, metodă `Cash | Card | Transfer`, sumă RON — ascunsă la `@media print` și în Mod Focus; editarea plății salvează autosave pe ședință fără a genera o revizie clinică!)
- Create în `apps/web/src/features/financial/`:
  - `FinancialScreen.tsx` (folosește `WorkspaceShell`; selector lună `< / Luna curentă / >`, buton „Exportă CSV (contabilitate)” cu opțiune lună curentă / tot istoricul, 4 carduri KPI cu `tabular-nums`: Încasat, Restanțe, Pro bono, Defalcare Cash/Card/Transfer; filtre de status; registru ședințe cu acțiune rapidă de marcare plată + schimbare metodă)
  - `financial.css` (Light + Dark, zero `style=` inline, responsive 390px + 1440px)
- Modify: `apps/web/src/router.tsx` (montează `<FinancialScreen />` pe `/financiar`)
- Test: `apps/web/src/features/financial/financial.test.tsx`, `apps/web/src/features/protocol/protocol.test.tsx`

- [ ] **Step 1 (TDD RED):** Testează:
  - în `protocol.test.tsx`: marcarea plății (`Plătită` + `Card` + sumă, `Pro bono` resetează metoda) se persistă criptat; editarea plății pe un protocol **finalizat** NU adaugă intrare în `revisions[]`; secțiunea de plată nu apare în Mod Focus;
  - în `financial.test.tsx`: sumarul lunar calculează corect încasări, restanțe, pro bono și defalcarea Cash/Card/Transfer; navigarea pe luni schimbă cifrele; marcarea rapidă *„Plătită”* din registru actualizează imediat totalurile; exportul CSV descarcă conținut valid UTF-8 BOM cu `;` și zero coduri client; zero `style=` inline.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/features/financial src/features/protocol` → FAIL.
- [ ] **Step 3:** Implementează modificările și stilurile conform `DESIGN.md`.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): evidență financiară pe protocol, ecran Financiar lunar și export CSV contabilitate"`.

---

### Task 9: Command Palette (`Ctrl/Cmd+K`) extins cu Programări și Acțiuni Etapa 3

**Files:**
- Modify: `apps/web/src/features/command/search-index.ts` (adaugă grupul `'appointments'` pentru ocurențele din următoarele 60 de zile + acțiunile `newAppointment`, `calendar`, `financial`)
- Modify: `apps/web/src/features/command/CommandPalette.tsx` (wire pentru programări din `useEntities`, navigare către `/calendar`, `/calendar?nou=1`, `/calendar?data=...&programare=...` și `/financiar`)
- Test: `apps/web/src/features/command/command-palette.test.tsx`

- [ ] **Step 1 (TDD RED):** Extinde `command-palette.test.tsx` testând căutarea programărilor după cod/dată/oră, executarea „+ Programare nouă”, „Calendar” și „Financiar”, și curățarea imediată la `vault.lock()`.
- [ ] **Step 2:** `pnpm -F @terafolio/web test src/features/command` → FAIL.
- [ ] **Step 3:** Implementează modificările.
- [ ] **Step 4:** `pnpm verify` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): extinde Command Palette (Ctrl/Cmd+K) cu programări și acțiuni Calendar/Financiar"`.

---

### Task 10: Suita E2E Playwright (Etapa 3 + Etapele 1–2, build de producție, 0 încălcări CSP)

**Files:**
- Create: `apps/e2e/tests/calendar.spec.ts` (programare recurentă săptămânală, `· Azi` în Agendă, `1 cu programare azi` în Bibliotecă, Agendă ↔ Săptămână ↔ Lună, editare ocurență vs serie, `Efectuată` → „Deschide protocolul” cu data programării, export `.ics` cu avertisment și verificare strictă `SUMMARY:Ședință #001` fără cod/notițe)
- Create: `apps/e2e/tests/financial.spec.ts` (marcare plăți pe protocol și în registrul lunar, verificare totaluri/restanțe/defalcare, export `.csv` cu verificare UTF-8 BOM + `;` + zero cod client/date clinice, „Exportă CSV-ul financiar înainte” din dialogul de ștergere a dosarului + ștergere în cascadă din Calendar și Financiar)
- Modify: `apps/e2e/tests/command-palette.spec.ts` (adaugă verificarea căutării unei programări prin `Ctrl+K` și absența orelor/sumelor în clar în URL, `localStorage`, IndexedDB și DOM după blocare)

- [ ] **Step 1:** Scrie specificațiile E2E.
- [ ] **Step 2:** `pnpm build && pnpm -F @terafolio/e2e test` → toate testele (Etapa 1 + Etapa 2 + Etapa 3) PASS pe `chromium-mobile` și `chromium-desktop`, cu **0 încălcări CSP**.
- [ ] **Step 3:** Repară cauzele reale (nu testele) pentru orice eșec.
- [ ] **Step 4: Commit** — `git commit -m "test(e2e): calendar recurent, export .ics anonimizat, financiar lunar, CSV și Ctrl+K"`.

---

### Task 11: Revizie vizuală `impeccable`, audit `axe`, `DESIGN.md` & Audit de securitate Etapa 3

**Files:**
- Modify: `apps/e2e/capture/surfaces.capture.ts` (adaugă capturile Phase 3: Calendar Agendă/Săptămână/Lună, Foaie programare, Dialog `.ics`, Dosar Tab Programări, Protocol control plată, Ecran Financiar la 390×844 și 1440×900, Light și Dark)
- Modify: `apps/web/DESIGN.md`, `apps/web/.impeccable/design.json` (documentează componentele Calendar & Financiar)
- Modify: `docs/SECURITY-NOTES.md` (adaugă secțiunea Revizia Etapei 3: confidențialitate `.ics`/`.csv`, absență plaintext ore/sume, cascade delete programări, igienă la blocare)
- Modify: `README.md` (actualizează sumarul Etapei 3)

- [ ] **Step 1 (Impeccable finish review & `axe` audit):**
  - Rulează capturile Phase 3 cu `TERAFOLIO_AUDIT=1` (390×844 și 1440×900, Light + Dark): **0 încălcări `axe`**, **0 overflow orizontal**, **0 ținte <44×44 px pe mobil**.
  - Rulează `impeccable detect --json` și rezolvă constatările materiale.
- [ ] **Step 2 (Audit independent de securitate Etapa 3):**
  - Verifică: zero ore/notițe/sume în clar în IndexedDB/`localStorage`/URL/loguri; `.ics` strict `Ședință #001` fără cod sau note; `.csv` fără cod/date clinice + formula-safe; `deleteClientCascade` șterge programările; `vault.lock()` curăță complet DOM-ul, memoria și revocă URL-urile `blob:`; 0 încălcări CSP.
  - Repară toate constatările Critice și Importante cu teste de regresie.
- [ ] **Step 3 (Verificare finală):** `pnpm verify` + `pnpm build` + `pnpm -F @terafolio/e2e test` → 100% verde.
- [ ] **Step 4: Commit** — `git commit -m "chore(etapa3): revizie impecable, DESIGN.md și audit de securitate"`.
