# Terafolio v2 — Etapa 5 (Setări complete, Backup criptat, Ștergere cont, Întărire producție) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Setările devin complete și aplicația devine gata de producție:
- **sesiuni active** cu revocare;
- **jurnal de audit** (ultimele 50 de evenimente);
- **backup `.json` criptat** cu parolă de backup, export/import în două moduri și banner la peste 30 de zile;
- **ștergerea contului** cu parolă + `ȘTERG`;
- pagina **„Ce vede serverul”**;
- închiderea constatărilor minore amânate pentru Etapa 5;
- `docker-compose.prod.yml` cu Caddy, `SECURITY-CHECKLIST.md` și README final;
- o **verificare Docker reală**, pe stack-ul pornit.

**Architecture:**
- **`@terafolio/shared`:**
  - `api/account.ts`: contractele pentru sesiuni, audit și ștergerea contului.
  - `domain/backup.ts`: formatul versionat al backup-ului și normalizarea cuvântului `ȘTERG`.
- **`@terafolio/api`:**
  - `apps/api/src/account/`: rute noi `GET /api/auth/sessions`, `POST /api/auth/sessions/:id/revoke`, `GET /api/audit` și `DELETE /api/account`.
  - Fiecare rută primește `userId` din sesiune; RLS rămâne singura plasă de siguranță.
  - Ștergerea se bazează pe `ON DELETE CASCADE`, care există deja pe toate tabelele.
- **`@terafolio/web`:**
  - `local/backup.ts`: export/import pur pe client. Argon2id (hash-wasm, `KDF_DEFAULT`) + AES-GCM, cu AAD fix.
  - Documentele intră decriptate în textul cifrat al backup-ului și sunt recriptate cu DEK-ul contului țintă la import.
  - Ecrane noi `/setari/backup`, `/setari/cont` (ștergere) și `/setari/server` („Ce vede serverul”), plus secțiunile Sesiuni și Jurnal în `SecurityScreen`.
- **Infrastructură:**
  - `docker-compose.prod.yml`: postgres + migrate + api + caddy.
  - Imaginile sunt fixate prin digest; `read_only`, `cap_drop: [ALL]`, `no-new-privileges`.
  - `deploy/Caddyfile` asigură TLS automat și antetele de securitate, inclusiv HSTS.

**Tech Stack:** Hono, Drizzle/Postgres 17, Zod, React 19 + React Aria, Dexie, hash-wasm (Argon2id), WebCrypto, Playwright, Docker Compose, Caddy 2.

**Spec:** `docs/superpowers/specs/2026-12-13-terafolio-v2-design.md`. Secțiunile relevante:
- §5.4 Regenerare cod (deja livrat);
- §5.6 Ce vede serverul;
- §8 `audit_events` și `sessions`;
- §10.9 Setări;
- §11 Cont: `audit`, `account`;
- §12 `docker-compose.prod.yml`;
- §13 Securitate, antete și producție;
- §15 punctul 5.

Constatările amânate sunt în `docs/SECURITY-NOTES.md` §3.1, §3.2 și §6 („Constatări minore de urmărit în Etapa 5”).

**Ce există deja (nu se reface):**
- Schimbarea parolei și a PIN-ului.
- Resetarea de pe dispozitiv.
- Reconfigurarea 2FA, regenerarea codurilor de rezervă și „Am pierdut 2FA”.
- Regenerarea codului de recuperare (`RegenerateRecoveryCodeSheet`, `POST /api/recovery-code/rotate`).
- `audit()` în `apps/api/src/audit.ts`.
- Retenția de 90 de zile și ștergerea conturilor neverificate în `jobs.ts`.
- Antetele din `security/headers.ts`.

**Branch:** `feat/etapa5-setari-backup-productie`, creat din `main` (`fc71971`).

## Global Constraints

- Interfața e strict în română, cu `ș ț Ș Ț` (virgulă dedesubt). Garda: `node scripts/check-diacritics.mjs`.
- Formate ro-RO: `dd.mm.yyyy`, fusul orar `Europe/Bucharest`.
- Zero-knowledge: serverul nu primește niciodată text clar, parola de backup sau DEK-ul.
  - Backup-ul se generează și se citește doar pe client.
- Nicio dată clinică, niciun secret, cod sau token în loguri și în URL. Redactarea din `log.ts` acoperă orice câmp nou (`password`, `backupPassword`, `authKey`).
- CSP exact `EXACT_CSP`, fără relaxare: fără `style=` inline, fără `<style>` injectat, fără scripturi inline. Testele E2E eșuează la orice încălcare.
- Fără `alert`/`confirm`/`prompt` nativ; confirmările folosesc `Dialog`/`Sheet` din `ui`.
- WCAG 2.2 AA:
  - ținte de cel puțin 44 px pe mobil;
  - fără overflow orizontal;
  - focus vizibil și navigare completă din tastatură.
- Toate rutele noi:
  - stau sub `/api`;
  - au validare Zod pe intrare și ieșire, cu schemele în `@terafolio/shared`;
  - cer `requireSession(deps, 'full')`;
  - verifică `Origin` și CSRF pe metodele care modifică date (prin middleware-ul existent);
  - au `Cache-Control: no-store`.
- Formatul backup-ului: `{format:"terafolio-backup", v:1, kdf, salt, iv, ct}` (§10.9), Argon2id + AES-GCM.
  - Un fișier invalid sau o parolă greșită **nu ating** datele curente.
- Ștergerea contului cere parola și tastarea exactă a lui `ȘTERG`.
  - Se acceptă și `STERG`, fără diacritice și fără să conteze majusculele.
  - Șterge imediat toate rândurile contului (cascade), datele locale și cookie-ul.
- Jurnalul de audit arată ultimele **50** de evenimente. Retenția rămâne de 90 de zile.
- Comenzi:
  - `pnpm verify`, `pnpm build`, `pnpm -F @terafolio/e2e test`;
  - captura și auditul: din `apps/e2e`, `TERAFOLIO_AUDIT=1 pnpm exec playwright test --config capture.config.ts`.
  - Folosește `pnpm exec`, nu `npx`. Rulează `prettier --write` doar pe fișierele task-ului.

## Review Focus

1. **Importul unui backup dintr-un alt cont:** înregistrările și documentele trebuie recriptate cu DEK-ul contului curent (AAD cu `userId` curent), nu copiate ca text cifrat. Testul e în Task 5.
2. **Parolă de backup greșită sau fișier trunchiat/modificat:** importul se oprește înainte de prima scriere în `useEntities` sau `localDb`, iar starea locală rămâne identică (comparație de snapshot). Testul e în Task 5.
3. **Revocarea propriei sesiuni curente din listă:** butonul lipsește pe sesiunea curentă („Acest dispozitiv”). Serverul refuză oricum cu 400 `cannot_revoke_current`, pentru că deconectarea se face prin „Ieși din cont”. Testul e în Task 2.
4. **Ștergerea contului cu sincronizări în așteptare sau pe alt dispozitiv:**
   - După `DELETE /api/account`, orice cerere cu cookie-ul vechi primește 401.
   - Al doilea dispozitiv ajunge la ecranul de autentificare și își golește datele locale la primul 401 `account_deleted`.
   - Testul e în Task 3 (API) și Task 7 (web).
5. **Backup mare (documente aproape de cota de 250 MB):** exportul arată progres, nu blochează UI-ul fără feedback și eșuează curat, cu mesaj, dacă browserul nu are memorie. Nu se scrie un fișier parțial. Testul e în Task 5 (eroare simulată la `downloadEncryptedBlob` în mijlocul exportului).

---

### Task 1: Contracte partajate — sesiuni, audit, ștergere cont, format backup

**Files:**
- Create: `packages/shared/src/api/account.ts`, `packages/shared/src/domain/backup.ts`
- Modify: `packages/shared/src/index.ts` (exporturi)
- Test: `packages/shared/src/api/account.test.ts`, `packages/shared/src/domain/backup.test.ts`

**Interfaces:**
- Produces (în `api/account.ts`):
  - `SessionInfoSchema = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{43}$/), createdAt: z.string().datetime(), lastSeenAt: z.string().datetime(), ipTrunc: z.string(), userAgent: z.string().max(256), current: z.boolean() })`. `id` este `base64url(sessions.id)`, adică hash-ul token-ului, inutilizabil ca acreditare.
  - `SessionsListResponseSchema = z.object({ sessions: z.array(SessionInfoSchema) })`.
  - `AUDIT_EVENT_TYPES` include tuplul existent din `apps/api/src/audit.ts`, mutat aici ca sursă unică, plus `'sesiuni_revocate_toate'`. `AuditEventSchema = z.object({ type: z.enum(AUDIT_EVENT_TYPES), createdAt: z.string().datetime(), ipTrunc: z.string(), userAgent: z.string().max(256) })`.
  - `AuditListResponseSchema = z.object({ events: z.array(AuditEventSchema).max(50) })`. Constanta este `AUDIT_LIST_LIMIT = 50`.
  - `DeleteAccountRequestSchema = z.object({ authKey: <aceeași schemă ca la password/change>, confirmation: z.string().refine(isDeleteConfirmation) })`.
- Produces (în `domain/backup.ts`):
  - `BACKUP_FORMAT = 'terafolio-backup'`, `BACKUP_VERSION = 1`, `BACKUP_AAD = 'terafolio-backup/v1'`.
  - `BackupFileSchema = z.object({ format: z.literal(BACKUP_FORMAT), v: z.literal(1), kdf: KdfParamsSchema, salt: base64url (16 octeți), iv: base64url (12 octeți), ct: base64url (nevid) })`.
  - `BackupPayloadSchema = z.object({ exportedAt: z.string().datetime(), records: z.array(<RecordPayload generic: {kind: EntityKindSchema, id: uuid, data: unknown, ...}>), blobs: z.array(z.object({ id: z.string().uuid(), mime: DocumentMimeSchema, data: base64url })) })`.
  - `isDeleteConfirmation(input: string): boolean` aplică `trim`, `NFC`, `ș→s`, `ş→s`, `Ș→S`, `Ş→S`, apoi `toUpperCase() === 'STERG'`.
  - `BACKUP_STALE_DAYS = 30`.

- [ ] **Step 1: Scrie testele care pică**
  - `isDeleteConfirmation`: adevărat pentru `'ȘTERG'`, `'șterg'`, `'STERG'`, `' sterg '`, `'ŞTERG'`. Fals pentru `'STERGE'`, `''`, `'ȘTERG!'`.
  - `BackupFileSchema`:
    - acceptă un obiect valid;
    - respinge `v: 2`, `format: 'altceva'`, un IV de 11 octeți și câmpuri lipsă.
  - `AuditListResponseSchema` respinge 51 de evenimente.
  - `SessionInfoSchema` respinge un `id` de 42 de caractere.
- [ ] **Step 2:** `pnpm -F @terafolio/shared test`. Așteptat: FAIL (modulele lipsesc).
- [ ] **Step 3:** Implementează schemele de mai sus. `apps/api/src/audit.ts` importă `AuditType` din `@terafolio/shared` (`type AuditType = (typeof AUDIT_EVENT_TYPES)[number]`).
- [ ] **Step 4:** `pnpm -F @terafolio/shared test && pnpm -r typecheck`. Așteptat: PASS.
- [ ] **Step 5:** Commit `feat(shared): contracte sesiuni, audit, ștergere cont și format backup v1`.

---

### Task 2: API — sesiuni active cu revocare și jurnal de audit

**Files:**
- Create: `apps/api/src/account/sessions.ts`, `apps/api/src/account/audit-list.ts`, `apps/api/src/account/routes.ts`
- Modify: `apps/api/src/app.ts` (montează routerul), `apps/api/src/auth/routes.ts` (rutele de sesiuni stau sub `/api/auth/sessions`)
- Test: `apps/api/src/account/account.test.ts` (embedded-postgres, același harness ca testele existente din `auth/`)

**Interfaces:**
- Consumes: `requireSession(deps, 'full')` (pune `c.get('session')` cu `userId` și hash-ul sesiunii curente), `withUser(db, userId, fn)`, `audit(db, userId, type, meta, now)` și `rateLimit(db, key, limit, windowSec, now)`.
- Produces:
  - `GET /api/auth/sessions` returnează `SessionsListResponse`.
    - Sesiunile listate sunt cele nerevocate și neexpirate (`revoked_at is null and idle_expires_at > now and absolute_expires_at > now`), ordonate după `last_seen_at desc`.
    - `current: true` pentru sesiunea din cookie.
  - `POST /api/auth/sessions/:id/revoke` returnează 204.
    - Pentru un id inexistent sau al altui cont răspunde 404 `not_found`; pentru sesiunea curentă, 400 `cannot_revoke_current`.
    - La succes setează `revoked_at = now` și scrie audit `sesiune_revocata`.
  - `POST /api/auth/sessions/revoke-others` returnează `{ revoked: number }` și scrie audit `sesiuni_revocate_toate`.
  - `GET /api/audit` returnează `AuditListResponse`, cu ultimele 50 de evenimente ale contului, `created_at desc`.
  - Limitare: 30 de cereri pe minut per cont pentru revoke.

- [ ] **Step 1: Scrie testele care pică:**
  - `'lists only live sessions of the caller and flags the current one'`: două login-uri pentru A și unul pentru B. A vede 2 sesiuni, una cu `current`; sesiunea lui B lipsește.
  - `'revokes another session, which then gets 401, and audits it'`.
  - `'refuses to revoke the current session'`: 400 `cannot_revoke_current`.
  - `'returns 404 for a session id of another account'`.
  - `'revoke-others keeps only the current session'`.
  - `'audit list returns the latest 50 events newest first and none of another account'`: inserează 60 de evenimente.
  - `'audit and session routes require a full session and send no-store'`.
- [ ] **Step 2:** `pnpm -F @terafolio/api test -- account`. Așteptat: FAIL (404 pe rute).
- [ ] **Step 3:** Implementează rutele.
  - Id-ul se decodează cu `Buffer.from(id, 'base64url')` și se compară exact cu `sessions.id`, adăugând filtrul pe `userId`.
  - Pentru `user_agent` în răspuns aplică `.slice(0, 256)`.
- [ ] **Step 4:** `pnpm -F @terafolio/api test`. Așteptat: PASS.
- [ ] **Step 5:** Commit `feat(api): sesiuni active cu revocare și jurnal de audit`.

---

### Task 3: API — ștergerea contului

**Files:**
- Create: `apps/api/src/account/delete-account.ts`
- Modify: `apps/api/src/account/routes.ts`, `apps/api/src/auth/session.ts` (la 401, răspunde `account_deleted` când lipsește utilizatorul unei sesiuni cunoscute)
- Test: `apps/api/src/account/delete-account.test.ts`

**Interfaces:**
- Consumes: verificarea `authKey` folosită de `password-change.ts` (Argon2id pe `auth_hash`), `DeleteAccountRequestSchema` și `rateLimit`.
- Produces: `DELETE /api/account` cu corpul `DeleteAccountRequest`, care returnează 204 și `Set-Cookie` de ștergere a cookie-ului `__Host-` de sesiune.
  - Erori: 400 `invalid_confirmation`, 401 `invalid_credentials` (aceeași formă ca la login) și 429.
  - Limită: 5 încercări pe 15 minute per cont.
  - Ștergerea se face într-o singură tranzacție, cu `DELETE FROM users WHERE id = $userId`. Cascada curăță `records`, `blobs`, `counters`, `sessions`, `email_codes`, `audit_events`, `totp_*` și `rate_limits` cheiate pe cont.
  - Nu se trimite email cu conținut; opțional, un email simplu „contul a fost șters”, fără date.

- [ ] **Step 1: Scrie testele care pică:**
  - `'deletes every row of the account and clears the cookie'`: numără rândurile per tabelă înainte (>0) și după (0). Rândurile altui cont rămân neatinse.
  - `'rejects a wrong password without deleting anything'`.
  - `'rejects confirmation "STERGE" and accepts "sterg"'`.
  - `'old cookie gets 401 account_deleted afterwards'`.
  - `'is rate limited after 5 wrong passwords'`.
  - `'never logs authKey or confirmation'`: spionează `log`; niciun câmp nu conține valorile.
- [ ] **Step 2:** `pnpm -F @terafolio/api test -- delete-account`. Așteptat: FAIL.
- [ ] **Step 3:** Implementează. Rolul `terafolio_app` are deja drept de `DELETE` pe `users`? Verifică `docker/postgres-init` și migrațiile.
  - Dacă nu are, adaugă migrația `0008_account_delete.sql` cu `GRANT DELETE ON users TO terafolio_app` și o politică RLS pe `users`, dacă `users` are RLS. Altfel, filtrul pe `id` din sesiune ajunge.
- [ ] **Step 4:** `pnpm -F @terafolio/api test`. Așteptat: PASS.
- [ ] **Step 5:** Commit `feat(api): ștergerea contului cu parolă și confirmare ȘTERG`.

---

### Task 4: Web — Sesiuni active și Jurnal de audit în Securitate

**Files:**
- Create: `apps/web/src/features/settings/SessionsPanel.tsx`, `apps/web/src/features/settings/AuditLogPanel.tsx`, `apps/web/src/features/settings/user-agent.ts`
- Modify: `apps/web/src/features/settings/SecurityScreen.tsx` (două secțiuni noi sub lista de acțiuni), `apps/web/src/text/ro.ts` (`t.security.sessions.*`, `t.security.audit.*`, cu etichete pentru fiecare `AUDIT_EVENT_TYPES`)
- Test: `apps/web/src/features/settings/security-panels.test.tsx`, `apps/web/src/features/settings/user-agent.test.ts`

**Interfaces:**
- Consumes: rutele din Task 2 prin `api/client.ts`, `fmtDate` și `Dialog`/`toast`.
- Produces: `describeUserAgent(ua: string): string`, care dă de exemplu `'Chrome pe Windows'`, `'Safari pe iPhone'` sau `'Browser necunoscut'`. Funcția e pură, fără bibliotecă.

- [ ] **Step 1: Scrie testele care pică:**
  - `describeUserAgent`: 5 UA reale (Chrome/Windows, Safari/iPhone, Firefox/Linux, Edge/Windows, Samsung/Android), plus un șir gol, care dă `'Browser necunoscut'`.
  - Panoul Sesiuni:
    - listează sesiunile cu `describeUserAgent`, IP-ul trunchiat și „Ultima activitate dd.mm.yyyy, HH:mm”;
    - sesiunea curentă arată insigna „Acest dispozitiv”, fără buton de revocare;
    - „Revocă” deschide un `Dialog` de confirmare, iar după 204 rândul dispare și apare toastul;
    - „Deconectează celelalte dispozitive” apare doar când există mai mult de o sesiune.
  - Panoul Jurnal:
    - redă 50 de rânduri cu eticheta română a tipului (de exemplu `login_esuat` devine „Autentificare eșuată”);
    - starea goală: „Niciun eveniment încă.”;
    - eroarea de rețea apare ca `Banner` cu „Reîncearcă”.
- [ ] **Step 2:** `pnpm -F @terafolio/web exec vitest run src/features/settings`. Așteptat: FAIL.
- [ ] **Step 3:** Implementează.
  - Lista de jurnal e un `<ol>` cu `<time dateTime>`.
  - Încărcarea se face la montare; se reîncarcă după revocare.
  - Nimic din aceste răspunsuri nu se scrie în IndexedDB.
- [ ] **Step 4:** Rulează testele din Step 2, apoi `pnpm verify`. Așteptat: PASS.
- [ ] **Step 5:** Commit `feat(web): sesiuni active cu revocare și jurnal de audit în Securitate`.

---

### Task 5: Web — modul de backup criptat (export/import)

**Files:**
- Create: `apps/web/src/local/backup.ts`
- Modify: `apps/web/src/local/db.ts` (cheia `meta` `lastBackupAt`, golită de `wipeLocal`)
- Test: `apps/web/src/local/backup.test.ts`

**Interfaces:**
- Consumes:
  - `deriveMasterKey(password, salt, KDF_DEFAULT)` din `crypto/kdf.ts`;
  - `seal`/`open` din `crypto/aead.ts` (cheie AES-GCM importată din cei 32 de octeți Argon2id, AAD `BACKUP_AAD`);
  - `useEntities.getState().records`, `create`/`put`/`remove`;
  - `downloadEncryptedBlob(id)` și `uploadEncryptedBlob(bytes, { blobId, maxBytes, declaredMime, pinOffline })`;
  - `BackupFileSchema`, `BackupPayloadSchema`.
- Produces:
  - `exportBackup(password: string, onProgress?: (done: number, total: number) => void): Promise<Blob>`.
    - Returnează un JSON `application/json` cu numele `Backup-terafolio-YYYY-MM-DD.json` (vezi helperul de mai jos). Scrie `lastBackupAt` la succes.
    - Aruncă `Error('locked')` dacă seiful e blocat și `Error('backup_document_unavailable')` dacă un document nu se poate citi; atunci nu returnează nimic parțial.
  - `readBackup(file: Blob, password: string): Promise<BackupPayload>`. Aruncă `Error('backup_invalid')` (JSON sau schemă invalidă) și `Error('backup_wrong_password')` (`DecryptError`). **Nu scrie nimic.**
  - `importBackup(payload: BackupPayload, mode: 'replace' | 'merge', onProgress?): Promise<{ records: number; documents: number }>`.
    - `merge` adaugă doar id-urile care lipsesc (înregistrări și bloburi).
    - `replace`:
      - șterge local și remote toate înregistrările și documentele curente prin `remove` și `deleteEncryptedBlob`;
      - apoi creează totul din backup.
      - Bloburile se încarcă din nou cu **același** `blobId`, recriptate cu DEK-ul curent.
      - Profilul se suprascrie cu cel din backup; contoarele de numerotare nu se ating.
  - `backupFilename(today: string): string`.
  - `isBackupStale(lastBackupAt: string | undefined, today: string): boolean`. Returnează adevărat dacă valoarea lipsește sau e mai veche de `BACKUP_STALE_DAYS`.

- [ ] **Step 1: Scrie testele care pică.** Testele folosesc fake-indexeddb și FakeServer, ca `documents.test.tsx`.
  - `'round-trips every entity kind and document bytes through an encrypted file'`.
  - `'the file contains no plaintext'`: caută codul clientului, un text din protocol și octeții documentului în JSON-ul brut. Niciunul nu apare.
  - `'wrong password and tampered ct leave local state untouched'`: compară snapshot-ul `records` și `localDb` înainte și după.
  - `'import into another account re-encrypts records and blobs with that account's DEK'`:
    - exportă cu userId A și importă după `vault.unlock` cu userId B;
    - `server.blobs` conține text cifrat care se decriptează cu AAD-ul lui B.
  - `'merge keeps existing records and adds only missing ids'`.
  - `'replace removes current records and documents first'`.
  - `'export aborts with backup_document_unavailable and returns no blob when a document download fails midway'`.
  - `'isBackupStale is true at 31 days and false at 30'`.
- [ ] **Step 2:** `pnpm -F @terafolio/web exec vitest run src/local/backup.test.ts`. Așteptat: FAIL.
- [ ] **Step 3:** Implementează.
  - Pentru `kdf` folosește `KDF_DEFAULT`, iar `salt` are 16 octeți aleatori.
  - Totul e în memorie: un singur `JSON.stringify`.
  - Progresul e raportat pe document.
- [ ] **Step 4:** Rulează testele din Step 2, apoi `pnpm verify`. Așteptat: PASS.
- [ ] **Step 5:** Commit `feat(web): backup criptat cu parolă (Argon2id + AES-GCM), export și import înlocuire/completare`.

---

### Task 6: Web — ecranul Backup și bannerul de backup vechi

**Files:**
- Create: `apps/web/src/features/settings/BackupScreen.tsx`, `apps/web/src/features/settings/BackupBanner.tsx`
- Modify:
  - `apps/web/src/router.tsx`: ruta `setari/backup` și rândurile de navigare „Backup” în lista mobilă și în tab-urile desktop. Toate trei au cel puțin 44 px.
  - `WorkspaceShell` (sau shell-ul existent): montează `BackupBanner`.
  - `apps/web/src/text/ro.ts`: `t.backup.*`.
- Test: `apps/web/src/features/settings/backup-screen.test.tsx`

**Interfaces:**
- Consumes: `exportBackup`, `readBackup`, `importBackup`, `isBackupStale`, `backupFilename` (Task 5), `downloadBlob` și `todayIsoDate`.
- Produces: rutele `/setari/backup` și `BackupBanner` (fără props).

- [ ] **Step 1: Scrie testele care pică:**
  - **Export:**
    - Parola de backup are minimum 10 caractere, plus un câmp de confirmare care trebuie să coincidă.
    - Butonul „Exportă backup” rămâne inactiv până când parolele sunt valide.
    - Progresul apare în `aria-live`.
    - La succes se apelează `downloadBlob` cu `backupFilename`, apare toastul „Backup salvat”, iar textul „Ultimul backup” se actualizează.
    - Se afișează avertismentul: „Fără parola de backup, fișierul nu poate fi deschis.”
  - **Import:**
    - Fișier `.json` și parola de backup.
    - Alegere radio: „Adaugă doar ce lipsește” (implicit) / „Înlocuiește tot”.
    - Pentru „Înlocuiește tot” apare un `Dialog` de confirmare.
    - O parolă greșită afișează „Parolă de backup greșită sau fișier deteriorat.” și nu schimbă nimic.
    - Un fișier invalid afișează „Fișierul nu este un backup Terafolio.”
  - **Banner:**
    - Apare când `isBackupStale` este adevărat: „Ultimul backup e mai vechi de 30 de zile.”, cu link spre `/setari/backup`.
    - Butonul „Amână” îl ascunde pentru 7 zile. Amânarea se ține în `meta`, nu în `localStorage`.
    - Nu apare pe ecranele de autentificare.
- [ ] **Step 2:** Rulează testul. Așteptat: FAIL.
- [ ] **Step 3:** Implementează.
  - Câmpurile de parolă au `autoComplete="new-password"` la export și `"off"` la import.
  - Parolele se șterg din state după operație și la blocare.
- [ ] **Step 4:** Rulează testul, apoi `pnpm verify`. Așteptat: PASS.
- [ ] **Step 5:** Commit `feat(web): ecran Backup cu export/import criptat și banner pentru backup vechi`.

---

### Task 7: Web — ștergerea contului și „Ce vede serverul”

**Files:**
- Create: `apps/web/src/features/settings/DeleteAccountScreen.tsx`, `apps/web/src/features/settings/ServerViewScreen.tsx`
- Modify:
  - `apps/web/src/router.tsx`: `setari/cont` și `setari/server`, plus rândurile de navigare.
  - `apps/web/src/api/client.ts`: un 401 `account_deleted` duce la `vault.lock()`, `wipeLocal()` și navigarea la `/autentificare`, cu toastul „Contul a fost șters.”
  - `apps/web/src/text/ro.ts`: `t.account.*`, `t.serverView.*`.
- Test: `apps/web/src/features/settings/account.test.tsx`

**Interfaces:**
- Consumes:
  - derivarea `authKey` din parolă, la fel ca `ChangePasswordSheet` (prelogin, apoi `passwordKeys`);
  - `DELETE /api/account` (Task 3);
  - `isDeleteConfirmation`, `wipeLocal`, `vault.lock`.
- Produces: rutele `/setari/cont` și `/setari/server`.

- [ ] **Step 1: Scrie testele care pică:**
  - **Ștergere:**
    - Textul explicativ spune: „Se șterg imediat toate dosarele, documentele și setările contului de pe server și de pe acest dispozitiv. Backup-urile bazei de date ale operatorului expiră în 30 de zile.”
    - Butonul „Șterge definitiv contul” e inactiv până când parola e nevidă și `isDeleteConfirmation(confirmare)` e adevărat.
    - După 204: `wipeLocal` a fost apelat, `localDb` e gol, iar ruta devine `/autentificare`.
    - O parolă greșită afișează eroarea și păstrează datele.
  - **Cascada 401:** un `fetch` care întoarce 401 `account_deleted` golește datele locale.
  - **„Ce vede serverul”:**
    - Redă lista din §5.6, plus mențiunea despre backup-urile operatorului (30 de zile).
    - E statică, fără apel de rețea.
- [ ] **Step 2:** Rulează testul. Așteptat: FAIL.
- [ ] **Step 3:** Implementează.
  - Butonul de ștergere are tonul `danger`.
  - Ecranul e accesibil și din `SecurityScreen` (link „Ce vede serverul”).
- [ ] **Step 4:** Rulează testul, apoi `pnpm verify`. Așteptat: PASS.
- [ ] **Step 5:** Commit `feat(web): ștergerea contului cu ȘTERG și pagina Ce vede serverul`.

---

### Task 8: Întărire — constatările minore amânate pentru Etapa 5

**Files (fiecare item are testul lui):**

Backend:
1. `apps/api/src/mail/templates.ts` (`tplNewDevice`): elimină CR/LF din `User-Agent` și îl trunchiază la 200 de caractere.
   - Test: UA cu `\r\nBcc:` produce un singur rând.
2. `apps/api/src/static.ts`:
   - un 404 sub `/assets/*` are `Cache-Control: no-store`, nu `immutable`;
   - adaugă `realpath` și verifică că fișierul rămâne în `dist`.
   - Test: symlink spre afară dă 404; asset lipsă nu are `immutable`.
3. `apps/api/src/security/server-crypto.ts`: `sealServer`/`openServer` primesc `aad = 'totp:' + userId + ':' + purpose`.
   - Migrare transparentă: dacă deschiderea cu AAD eșuează, încearcă fără AAD, apoi re-sigilează. Totul e într-o funcție `openServerCompat`, cu test pe un secret vechi.
   - Test: un secret mutat la alt `userId` nu se mai deschide.
4. `hashAuthKey`: parametrii Argon2id sunt expliciți (`memoryCost: 19456, timeCost: 2, parallelism: 1` sau valorile curente ale bibliotecii, citite și fixate).
   - Test: hash-urile existente se verifică în continuare.
5. `packages/shared` `KdfParamsSchema`: `t` între 1 și 10, `p` între 1 și 4, `m` maximum `1_048_576`.
   - Test: limitele.
6. `totp_reset_requests`: reconfigurarea voluntară a 2FA anulează cererile active.
   - Audit `2fa_verificare_esuata` și `deblocare_esuata` pe `/auth/unlock`; adaugă tipurile în `AUDIT_EVENT_TYPES` și etichetele în `ro.ts`.
   - Test pentru fiecare.
7. Pragul constant de latență pe `/api/auth/recovery/request` și `/api/auth/2fa/lost/request`:
   - răspunsul pleacă după `max(elapsed, 400 ms)`;
   - emailul se trimite fără `await` în calea răspunsului, pe coadă în proces cu `try/catch` și log fără conținut.
   - Test cu ceas fals: un cont existent și unul inexistent au aceeași latență minimă.
8. Bloburi:
   - limită de rată dedicată pentru `PUT /api/blobs/:id`: 30 pe minut per cont;
   - antet `X-Terafolio-Blob-Kind: logo|document`, cu plafon de 1 MiB (+ overhead GCM) la `logo`.
   - Test pentru ambele.

Frontend:

9. `ForgotPasswordScreen`: resetează `pending` la un 4xx permanent de la `/auth/recovery/complete`.
10. `UpdatePrompt`: gardă `busy` și `try/catch`, cu toast la eroare.
11. `Setup2faScreen`/`Reconfigure2faSheet`: șterg `setup` (secret + QR) imediat după confirmare. `/autentificare` și `/deblocare` își golesc câmpurile la auto-blocare.
12. `local/pin.ts` `setPin()`: rotește `deviceSecret` la fiecare apel. `crypto/account.ts` face `fill(0)` pe `authKey`/`dekRaw` în `finally`, pe toate căile.
13. `blob-store.ts`:
    - reconcilierea bloburilor orfane: la pornirea sincronizării, compară `GET /api/blobs` (listă de id-uri, rută nouă, doar id-uri și mărimi) cu documentele și logoul cunoscute, apoi șterge orfanii mai vechi de 24 de ore;
    - verifică dimensiunea textului cifrat descărcat (cel mult `MAX_BLOB_CIPHERTEXT_BYTES`) înainte de cache.

- [ ] **Step 1:** Scrie testele care pică pentru itemii 1–13. Câte un `it` per item, în fișierele de test existente ale modulelor.
- [ ] **Step 2:** `pnpm verify`. Așteptat: FAIL doar pe testele noi.
- [ ] **Step 3:** Implementează itemii în ordine; fiecare item e o schimbare minimă.
- [ ] **Step 4:** `pnpm verify`. Așteptat: PASS.
- [ ] **Step 5:** Mută itemii rezolvați în `docs/SECURITY-NOTES.md`, la o secțiune nouă „§7. Etapa 5 — constatări închise”, cu trimiteri la teste.
- [ ] **Step 6:** Commit `fix(securitate): închide constatările minore amânate pentru Etapa 5`.

---

### Task 9: Producție — `docker-compose.prod.yml`, Caddy, `SECURITY-CHECKLIST.md` și verificare Docker reală

**Precondiție de mediu:** Docker Desktop trebuie să ruleze, deci WSL 2 activ după repornirea Windows (instalat pe 14.12.2026, repornire în așteptare). Dacă `docker info` eșuează, task-ul se oprește și se raportează. Nu se marchează ca făcut.

**Files:**
- Create: `docker-compose.prod.yml`, `deploy/Caddyfile`, `deploy/.env.prod.example`, `docs/SECURITY-CHECKLIST.md`, `scripts/smoke-docker.mjs`
- Modify: `apps/api/Dockerfile` (user non-root `node`, `HEALTHCHECK` pe `/api/healthz`, fișierul de sistem citibil doar, cu `/tmp` ca `tmpfs`), `README.md`, `.dockerignore`

**Interfaces:**
- `docker-compose.prod.yml`:
  - Servicii:
    - `postgres` (fără porturi publicate);
    - `migrate` (rol proprietar, rulează și iese);
    - `api` (rol `terafolio_app`, fără porturi publicate, `TRUST_PROXY=true`, `PUBLIC_ORIGIN=https://${TERAFOLIO_DOMAIN}`);
    - `caddy` (porturile 80 și 443, volume `caddy_data`/`caddy_config`).
  - Imaginile `postgres:17-alpine` și `caddy:2-alpine` sunt fixate prin `@sha256:` (digest citit cu `docker buildx imagetools inspect` la implementare).
  - Toate serviciile au `read_only: true`, `cap_drop: [ALL]` (Caddy primește înapoi doar `NET_BIND_SERVICE`) și `security_opt: [no-new-privileges:true]`, plus `tmpfs` unde e nevoie.
  - Secretele vin din `.env`, cu `?` obligatoriu, ca în compose-ul de dev.
- `deploy/Caddyfile`:
  - `{$TERAFOLIO_DOMAIN}` cu `reverse_proxy api:8787`, `encode zstd gzip`;
  - `header` pentru `Strict-Transport-Security "max-age=63072000; includeSubDomains"`, fără `preload` până la validare (§13);
  - `-Server`;
  - loguri fără query string și fără antetul `Cookie`.
  - CSP-ul rămâne setat de API (sursă unică), nu de Caddy.
- `scripts/smoke-docker.mjs <baseUrl>`:
  - verifică `GET /api/healthz` = 200;
  - verifică antetele `Content-Security-Policy === EXACT_CSP`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` și `Cross-Origin-Opener-Policy`;
  - verifică `GET /` cu HTML care conține `<div id="root">`;
  - verifică `POST /api/auth/prelogin` pentru un email inexistent = 200 cu salt;
  - iese cu un cod nenul la prima abatere.

- [ ] **Step 1:** Rulează `docker info`. Așteptat: serverul răspunde. Dacă nu, oprește-te (vezi precondiția).
- [ ] **Step 2:** Pornește stack-ul de dev: `cp .env.example .env`, completează cele 4 secrete cu `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`, apoi `docker compose up --build -d`.
  - Rulează `node scripts/smoke-docker.mjs http://localhost:8787`. Așteptat: `OK`.
- [ ] **Step 3:** Rulează E2E pe containerul de dev: `TERAFOLIO_E2E_BASE_URL=http://localhost:8787 pnpm -F @terafolio/e2e test --grep "onboarding|offline"`.
  - Așteptat: PASS. Emailurile se citesc din Mailpit, prin helperul existent.
  - Dacă helperul nu suportă un URL extern, adaugă variabila în `apps/e2e/playwright.config.ts`, cu `webServer` dezactivat când e setată.
- [ ] **Step 4:** Scrie `docker-compose.prod.yml`, `deploy/Caddyfile` și `.env.prod.example`. Validează cu `docker compose -f docker-compose.prod.yml config`. Așteptat: fără erori, cu `read_only` și `cap_drop` vizibile.
- [ ] **Step 5:** Pornește prod-ul local cu `TERAFOLIO_DOMAIN=localhost` (Caddy emite un certificat intern). Rulează `node scripts/smoke-docker.mjs https://localhost`, cu `NODE_TLS_REJECT_UNAUTHORIZED=0` doar pentru acest smoke local.
  - Așteptat: `OK`, plus HSTS prezent.
  - Containerele sunt citibile doar: `docker compose exec api touch /app/x` trebuie să eșueze.
- [ ] **Step 6:** Scrie `docs/SECURITY-CHECKLIST.md`, cu bife concrete și comanda de verificare pentru fiecare:
  - HTTPS/TLS și HSTS, plus pașii pentru preload;
  - antete;
  - limitarea cererilor;
  - backup-uri DB criptate și rotite (`pg_dump | age`, retenție 30 de zile, aliniată cu textul din „Ce vede serverul”);
  - test de restaurare lunar;
  - actualizări de dependențe (`pnpm audit`, reîmprospătarea digest-urilor);
  - rotirea secretelor (`APP_ENCRYPTION_KEY` cu re-sigilare TOTP, `SERVER_HMAC_SECRET`, SMTP, DB);
  - SMTP cu SPF/DKIM/DMARC;
  - monitorizare `healthz`.
- [ ] **Step 7:** README final:
  - instalare de producție pas cu pas (VPS UE, DNS, `.env`, `docker compose -f docker-compose.prod.yml up -d`);
  - actualizare (migrații automate);
  - backup și restaurare;
  - trimitere la `SECURITY-CHECKLIST.md`;
  - nota de etapă înlocuită cu „Toate cele 5 etape sunt livrate”.
- [ ] **Step 8:** `docker compose down -v` pentru ambele stack-uri, apoi `pnpm verify`. Așteptat: PASS.
- [ ] **Step 9:** Commit `chore(prod): docker-compose.prod.yml cu Caddy, SECURITY-CHECKLIST și smoke test Docker`.

---

### Task 10: E2E, revizie vizuală, audit final și documentație

**Files:**
- Create: `apps/e2e/tests/settings-backup.spec.ts`, `apps/e2e/tests/account-delete.spec.ts`
- Modify: `apps/e2e/capture/surfaces.capture.ts` (test „capture every Phase 5 surface”), `apps/web/DESIGN.md`, `apps/web/.impeccable/design.json`, `docs/SECURITY-NOTES.md` (§8 Revizia Etapei 5)

- [ ] **Step 1:** Scrie `settings-backup.spec.ts`:
  - creează un dosar cu protocol și un document;
  - exportă backup-ul și verifică că fișierul descărcat nu conține codul clientului;
  - șterge dosarul;
  - importă cu „Adaugă doar ce lipsește” și verifică că dosarul și documentul revin, iar documentul se deschide;
  - importul cu parola greșită afișează eroarea;
  - verifică 0 CSP.
- [ ] **Step 2:** Scrie `account-delete.spec.ts`:
  - două contexte de browser cu același cont;
  - în primul, Securitate → Sesiuni → revocă al doilea, iar al doilea ajunge la `/autentificare`;
  - ștergerea contului cu `sterg` duce la `/autentificare`, cu IndexedDB `terafolio` gol;
  - login-ul cu vechile date eșuează.
- [ ] **Step 3:** `pnpm build && pnpm -F @terafolio/e2e test`. Așteptat: toate testele trec, pe mobil și desktop.
- [ ] **Step 4:** Captura Phase 5 cuprinde stările:
  - `security-sessions`, `security-audit`;
  - `backup-screen`, `backup-banner`;
  - `delete-account`;
  - `server-view`.

  Rulează `TERAFOLIO_AUDIT=1 pnpm exec playwright test --config capture.config.ts --grep "Phase 5"`. Așteptat: 4/4 proiecte, 0 axe, fără ținte mici, fără overflow.
- [ ] **Step 5:** Audit de securitate independent pe tot diff-ul Etapei 5 (subagent `security-reviewer`, doar citire). Puncte de verificat:
  - izolarea sesiunilor și a auditului între conturi;
  - completitudinea cascadei la ștergere;
  - parola de backup nu ajunge niciodată pe server sau în loguri;
  - lipsa textului clar în fișierul de backup;
  - Caddyfile și compose prod.

  Remediază critice și importante, cu teste.
- [ ] **Step 6:** Actualizează `DESIGN.md` (componentele Sesiuni, Jurnal, Backup, Banner backup, Ștergere cont, Ce vede serverul), `design.json` și `SECURITY-NOTES.md` §8.
- [ ] **Step 7:** `pnpm verify && pnpm build && pnpm -F @terafolio/e2e test`. Așteptat: PASS.
- [ ] **Step 8:** Commit `chore(etapa5): E2E setări și cont, revizie vizuală, audit final și documentație`.
