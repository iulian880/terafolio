# Note de securitate — Revizia Etapei 1

> **Actualizare din 17 decembrie 2026.** Revizia de mai jos descrie versiunea inițială. Acum, după verificarea emailului, titularul unui cont nou poate omite 2FA. Conturile cu 2FA activ rămân protejate. La activarea ulterioară se cere parola, apoi un cod TOTP, iar celelalte sesiuni se revocă.
>
> Fiecare browser poate folosi un PIN local sau, prin alegere explicită, butonul „Deschide seiful”. Fără PIN, blocarea elimină datele decriptate din interfață, dar oricine are acces la profilul de browser cu sesiune activă poate redeschide seiful online. Acest mod este nepotrivit pentru dispozitive partajate.
>
> În modul fără PIN, IndexedDB păstrează o cheie HKDF neexportabilă și o copie a DEK-ului criptată cu AES-GCM. La fiecare deschidere, ruta `POST /api/auth/unlock/device` validează sesiunea completă și furnizează o contribuție derivată prin HMAC din cookie-ul sesiunii și identificatorul utilizatorului. Clientul folosește valoarea ca sare HKDF și nu o persistă. O sesiune diferită produce altă valoare. Activarea PIN-ului șterge scurtătura, iar deconectarea reușită șterge replica locală. Deblocarea offline necesită un PIN configurat anterior.

Acest document rezumă revizia de securitate efectuată la finalul Etapei 1 (fundație: criptografie zero-knowledge, autentificare cu 2FA obligatoriu, recuperare, sincronizare criptată și PWA offline), remedierile aplicate în **Val A** (backend, contracte partajate și infrastructură) și **Val B** (frontend, criptografie client, stocare locală și PWA), deciziile asumate de design, precum și lista constatărilor **Minore** planificate pentru întărire în **Etapa 5 (producție)**.

---

## 1. Rezumatul reviziei și remedierilor aplicate

### Val A — Backend, contracte partajate și infrastructură

1. **Încredere controlată în antetele de proxy (`TRUST_PROXY`):** `getRequestMeta()` ignoră `X-Forwarded-For` și `X-Real-IP` când `TRUST_PROXY=false` (implicit), eliminând posibilitatea ocolirii rate-limit-ului și falsificării `sessions.ip_trunc`.
2. **Acoperire completă de rate-limiting pe rutele critice:** s-au introdus limite explicite (`429 rate_limited`) pe `2fa/setup`, `2fa/confirm`, `2fa/backup-codes/regenerate`, `password/change`, `recovery-code/rotate`, `verify-email`, `device-reset/complete`, `sync/pull`, `2fa/lost/confirm`, `recovery/complete` (per IP și per email), precum și limitare silențioasă per IP pe `recovery/request` și `2fa/lost/request` (răspunzând în continuare `204`).
3. **Limitare strictă a dimensiunii corpurilor JSON și a schemelor de intrare:** `readLimitedText()` limitează corpurile pe rutele de autentificare la 64 KiB atât prin `Content-Length`, cât și în streaming (chunked), iar schemele partajate validează strict dimensiunile pentru `backupCode` și `WrappedDekEnvelopeSchema`.
4. **Anti-enumerare uniformă pe fluxurile neautentificate:** rutele de recuperare și resetare 2FA returnează uniform `400 invalid_code` la eșecuri de cod (invalid, expirat sau prea multe încercări), iar erorile SMTP din `recovery/request` și `2fa/lost/request` sunt tratate fără a expune existența contului (răspuns `204`).
5. **Prevenirea ocolirii 2FA după resetarea de 7 zile:** `POST /api/auth/recovery/complete` emite o sesiune în stadiul `stage: 'onboarding'` atunci când `totpEnabledAt === null`, forțând reconfigurarea 2FA înainte de accesul complet la seif și sincronizare.
6. **Întărirea sesiunilor SSE (`/api/sync/events`) și a fluxului de sincronizare:** deconectarea activă a stream-urilor SSE la `logout`, `password/change`, `recovery/complete`, `device-reset/complete`, limită de conexiuni concurente per utilizator (10), redactarea erorilor din `onError` pe stream-ul SSE (fără stack trace sau detalii interne în loguri), și validarea strictă a dimensiunilor pe `sync/push`.
7. **Separarea privilegiilor, mentenanță și configurare sigură în producție:** separarea punctului de intrare `migrate.ts` (rulat cu `DATABASE_URL_MIGRATOR`) față de procesul aplicației (`DATABASE_URL` cu privilegii minime) și actualizarea `docker-compose.yml`, curățarea periodică a intrărilor `rate_limits` mai vechi de 24h în `runMaintenance()`, precum și respingerea la pornire a oricărui `MAIL_TRANSPORT` diferit de `'smtp'` când `NODE_ENV=production`.

### Val B — Frontend, criptografie client și PWA

1. **Ștergere completă a IndexedDB la `logout()`:** după `POST /api/auth/logout` (tolerând erorile de rețea sau `401` când nu există modificări nesincronizate) și `lock()` (care notifică toate tab-urile și eliberează blocarea partajată), se achiziționează blocarea exclusivă Web Lock `'terafolio-replica'` și se apelează `wipeLocal()`, garantând zero înregistrări criptate, zero metadate și zero date PIN pe disc după deconectare.
2. **Eliminarea blocajului în onboarding când seiful se blochează sau pagina se reîncarcă:** `decideRoute()`, `advance()`, `AuthGate`, `KitStep` și `SetPinScreen` nu permit niciodată rutarea către `/inregistrare/kit-recuperare` sau `/inregistrare/pin` cât timp `!vault.isUnlocked()`, direcționând mai întâi către `/deblocare?mod=parola` și reluând pasul de onboarding după deblocare. `ForgotPasswordScreen` acceptă `stage: 'onboarding'` din `/api/auth/recovery/complete` (după resetarea 2FA de 7 zile) și direcționează curat spre `/inregistrare/2fa`.
3. **Eliminarea adresei de email în clar din `localDb.meta`:** s-a eliminat scrierea cheii `email` din `openVault()`, astfel încât adresa de email a psihoterapeutului (PII) nu este niciodată persistată în IndexedDB.
4. **Întărirea punctelor de control obligatorii (`BackupCodesScreen` / `RecoveryKitScreen`) și a foilor de securitate:**
   - `boot()`, `decideRoute()` și `enter()` verifică `backup-pending-<userId>` și `kit-pending-<userId>` pentru a împiedica sărirea peste salvarea codurilor de rezervă sau a kitului de recuperare prin reîncărcarea paginii.
   - `KitStep` și `ConfirmTotp` fac rollback pe flag-ul `pending` dacă cererea către server eșuează înainte de confirmare.
   - `SecurityScreen` dezactivează închiderea foii (`isDismissable={false}` — fără Escape, fără clic în afară, fără buton X) cât timp sunt afișate noile coduri de rezervă sau noul cod de recuperare `R`, până la descărcarea și confirmarea explicită a utilizatorului.
5. **Atomicitatea `vault.unlock()` și izolarea buffer-ului DEK:** `vault.unlock()` clonează `dekRaw` (`new Uint8Array(dekRaw)`) pentru ca zeroizarea din blocul `finally` al apelantului să nu poată corupe buffer-ul activ al seifului; în caz de eșec în `saveQueue.resume(userId)` (sau pe orice pas intermediar), copia este zeroizată, starea internă este resetată (`raw = null`, `key = null`, `userId = null`, `epoch++`), iar blocarea partajată `'terafolio-replica'` este eliberată.
6. **Verificare imediată la revenirea în tab (`visibilitychange`):** `startIdleLock()` ascultă `visibilitychange` pe `document` și verifică imediat pragul de inactivitate la revenirea în starea `'visible'`, evitând fereastra de până la 5 secunde dintre tick-urile `setInterval`.
7. **Reîmprospătarea sesiunii `/api/auth/me` la reconectare după deblocare offline cu PIN:** atât `enter()` (când aplicația este online și `me === null`), cât și listener-ul `online` din `AuthGate` declanșează `refreshMeIfOnline()`, permițând afișarea imediată a `PendingTotpResetBanner` la revenirea conexiunii (și tratarea expirării `401` prin evenimentul `tf-unauthorized`).
8. **Izolarea `hasPin(userId?)` per cont:** `hasPin(userId?)` verifică potrivirea proprietarului (`userId ?? vault.userId`), împiedicând tratarea unui PIN aparținând altui cont drept valid pentru utilizatorul curent.
9. **Afișarea corectă a erorilor React Aria `validate` în `PasswordField` și `TextField`:** s-a eliminat suprascrierea `isInvalid={false}` atunci când `errorMessage` lipsește (`const invalid = isInvalid ?? (errorMessage ? true : undefined)`) și s-a păstrat randarea `<FieldError>` pentru mesajele de validare nativă/React Aria (ex. neconcordanță parolă/PIN în `NewPassword` și `NewPin`).

---

## 2. Decizii conștiente de design și compromisuri asumate

### 2.1. Stocarea `meta.autoLockMin` în IndexedDB
- **Decizie:** cheia `autoLockMin` (`1 | 2 | 5 | 10`, valoare numerică strictă, fără date cu caracter personal / non-PII) rămâne oglindită în `localDb.meta`, conform specificației din Sarcina 18.
- **Justificare:** intervalul de blocare automată trebuie să fie disponibil înainte de deblocarea seifului (de exemplu pe ecranele de onboarding/recuperare sau imediat după deblocare, înainte de hidratarea completă a profilului criptat din IndexedDB). `AuthGate` folosește valoarea din profilul criptat hidratat atunci când este disponibilă și revine automat la `meta.autoLockMin` (validată împotriva `AUTO_LOCK_MINUTES`) ca fallback. La `logout()`, `wipeLocal()` șterge inclusiv această cheie.

### 2.2. Răspunsul `409 email_taken` pe `/api/auth/register`
- **Decizie:** ruta `/api/auth/register` continuă să returneze `409 email_taken` când adresa de email există deja.
- **Justificare:** compromis asumat pentru claritatea UX a psihoterapeutului la înregistrare (evită confuzia unui cont aparent creat fără email de verificare). Suprafața de enumerare este atenuată prin rate-limiting strict per IP, protejat de configurarea explicită `TRUST_PROXY` astfel încât antetele `X-Forwarded-For` nu pot fi falsificate.

---

## 3. Constatări Minore de urmărit și întărit în Etapa 5 (producție)

Următoarele elemente nu blochează Etapa 1 și au fost centralizate pentru implementare sistematică în etapa de pregătire pentru producție (Etapa 5):

> **Stare:** toate elementele de mai jos sunt închise în Etapa 5 (vezi §7), cu excepția întăririi containerelor, care se face odată cu `docker-compose.prod.yml`.

### 3.1. Backend și infrastructură
- **Igienizare `User-Agent` în emailul de dispozitiv nou (`tplNewDevice`):** eliminarea caracterelor CR/LF și trunchierea șirului `User-Agent` înainte de interpolare în corpul mesajului.
- **Servirea fișierelor statice (`/assets/*`):** asigurarea că răspunsurile `404` pentru rute inexistente sub `/assets/*` nu moștenesc antetul `Cache-Control: immutable`, precum și verificarea `realpath` pentru protecție împotriva symlink-urilor în afara directorului de distribuție.
- **AAD pe criptarea server-side pentru TOTP (`sealServer` / `openServer`):** legarea criptografică a secretelor TOTP criptate pe server de `userId` și scop (`totp_secret` / `totp_pending`) prin Additional Authenticated Data.
- **Fixare explicită a parametrilor Argon2id în `hashAuthKey`:** declararea explicită în cod a parametrilor Argon2id (`memoryCost`, `timeCost`, `parallelism`) folosiți pentru hash-ul `authKey`, fără a depinde de valorile implicite ale bibliotecii.
- **Limite superioare și minime pe `KdfParamsSchema`:** introducerea limitelor minime și maxime explicite pentru `t` (iterații) și `p` (paralelism) în schema partajată `KdfParamsSchema`, complementare pragului minim de memorie `m`.
- **Igienizare automată `totp_reset_requests` și audit extins:** anularea automată a cererilor active de resetare TOTP (`totp_reset_requests`) la reconfigurarea voluntară a 2FA și adăugarea de evenimente în jurnalul de audit pentru eșecurile de verificare 2FA și deblocare (`/auth/unlock`).
- **Egalizare temporală și coadă asincronă SMTP:** mutarea trimiterii SMTP pe o coadă asincronă cu prag inferior constant de latență (constant latency floor) pe `/api/auth/recovery/request` și `/api/auth/2fa/lost/request`, pentru a reduce și mai mult canalele laterale de timp.
- **Întărirea containerelor de producție (`docker-compose.prod.yml`):** fixarea imaginilor Docker prin digest SHA-256 și activarea politicilor `read_only: true`, `cap_drop: [ALL]` și `security_opt: [no-new-privileges:true]`.

### 3.2. Frontend și criptografie client
- **Rezolvat în Etapa 2.** Descărcările prin URL-uri `blob:` sunt revocate la blocarea seifului și la `pagehide`, în completarea temporizatorului.
- **Curățare stare `pending` pe erori 4xx permanente în `ForgotPasswordScreen`:** resetarea stării `pending` la erori `4xx` nerecuperabile din `/auth/recovery/complete`, astfel încât utilizatorul să poată corecta fluxul fără a retrimite un payload respins permanent.
- **Gardă `busy` și `try/catch` în `UpdatePrompt`:** prevenirea apelurilor concurente la actualizarea Service Worker-ului și tratarea grațioasă a eventualelor erori de actualizare.
- **Reducerea duratei de viață a secretelor în starea UI:** curățarea mai timpurie a stării `setup` (secret TOTP + QR) în `Setup2faScreen` și `Reconfigure2faSheet` imediat după confirmare, precum și golirea câmpurilor sensibile din `/autentificare` și `/deblocare` la expirarea timer-ului de inactivitate.
- **Rotirea `deviceSecret` la `setPin()` și zeroizare defensivă în `account.ts`:** generarea unui nou `deviceSecret` aleator la fiecare apel `setPin()` (în loc de reutilizarea celui anterior) și zeroizarea garantată a `authKey` și `dekRaw` pe toate căile de eroare din `apps/web/src/crypto/account.ts`.

## 4. Revizia Etapei 2

Reviziile independente ale API-ului și aplicației web au urmărit izolarea conturilor, reutilizarea numerelor de protocol și păstrarea datelor clinice la sincronizare, blocare și deconectare.

### Contoare și reutilizarea numerelor

Migrarea `0004` activează și impune RLS pe `counters`, cu verificarea utilizatorului la citire și scriere. Rutele cer sesiune completă, validează numele contorului sau cererea de eliberare și împart limita de 120 de cereri în 60 de secunde per utilizator. Serverul vede valorile contoarelor, identificatorul aleator al alocării de protocol și metadatele sincronizării, inclusiv dimensiunea plicurilor.

Verificarea exclusivă a ultimului număr permitea repetarea unei cereri vechi după realocare. Corecția `abd2ef3` condiționează decrementarea atomică de utilizator, valoare și `allocationId`. Aplicația cere eliberarea după confirmarea sincronizării ștergerii unei ciorne goale. Serverul nu poate verifica dacă textul criptat era gol. O întrerupere sau o alocare fără identificator poate lăsa un gol în numerotare. Migrarea `0005_protocol_allocation` trebuie aplicată înainte ca noul API să primească cereri.

### Sincronizare și protecția copiei locale

Corecția `1cffe50` limitează loturile de sincronizare după număr și dimensiune. Pentru ședințe prea mari, clientul încearcă gzip înainte de criptare. Marcajul formatului este în plicul autentificat. În lipsa suportului nativ de decompresie, `b3a893a` folosește `fflate`. Decodarea limitează conținutul decomprimat la 8 MiB. Dacă plicul depășește în continuare limita de 262.144 de caractere pentru textul cifrat, înregistrarea rămâne locală, este semnalată eroarea, iar celelalte modificări pot fi trimise. Ștergerea manuală a datelor navigatorului poate pierde modificările nesincronizate.

Deconectarea încearcă salvarea și sincronizarea înainte de ștergerea locală. O eroare de salvare sau modificările netrimise împiedică ștergerea. Aplicația reverifică identitatea contului și dispozitivului înainte de curățarea replicii. Blocarea oprește sincronizarea, elimină înregistrările decriptate din starea aplicației, închide dialogurile și căutarea rapidă și revocă URL-urile descărcărilor. Navigatorul controlează recuperarea memoriei. Fișierele exportate, copiile partajate și coada de imprimare rămân în afara seifului.

### Verificări și limite

Testele pentru contoare acoperă izolarea și repetarea eliberării. Testele web acoperă sincronizarea plicurilor mari, citirea fără decompresie nativă, protecția la deconectare și revocarea descărcărilor. Testul E2E al căutării verifică absența unor valori clinice sintetice în URL, `localStorage`, cheile și valorile IndexedDB, apoi în DOM după blocare. Rutele folosesc identificatori opaci. Codurile, textele, istoricul și interogările de căutare nu trebuie trimise în jurnale. Testele monitorizează și evenimentele CSP. Aceste verificări acoperă scenariile exercitate. În Etapa 5 trebuie verificate separat jurnalele infrastructurii de producție și recuperarea datelor locale care depășesc limita de sincronizare.

## 5. Revizia Etapei 3

Revizia de securitate a Etapei 3 a verificat calendarul cu programări recurente, exportul `.ics`, panoul financiar lunar, exportul `.csv` și extinderea căutării rapide (`Ctrl+K`).

### Zero-knowledge E2EE pentru programări și plăți

Programările (`kind: 'appointment'`) și câmpurile de plată ale ședințelor sunt stocate și sincronizate exclusiv în plicuri criptate E2EE prin `vault.encrypt()` / `vault.decrypt()` cu AAD legat de `(userId, recordId)`, fără migrații de schemă pe server și fără expunere în clar în IndexedDB, `localStorage` sau URL. Preferința de afișare a calendarului (`agenda` / `saptamana` / `luna`) este singura cheie non-PII salvată în `localStorage`.

### Confidențialitatea exporturilor `.ics` și `.csv`

Exportul `.ics` omite codurile de client, notițele și detaliile clinice, generând titluri strict numerice (`SUMMARY:Ședință #001`) și afișând un avertisment explicit pre-descărcare privind părăsirea seifului criptat. Exportul `.csv` folosește UTF-8 cu BOM, separator `;`, identificator exclusiv numeric (`#001`, fără cod client sau conținut clinic) și protecție împotriva CSV-injection (neutralizarea celulelor care încep cu `=`, `+`, `-`, `@`, tab sau CR). Toate handlerele de descărcare `.ics` și `.csv` verifică `vault.isUnlocked()` înainte de generarea fișierului.

### Ștergere în cascadă, izolare clinică și navigare fără date în URL

Ștergerea unui dosar propagă ștergerea în cascadă și peste toate programările asociate clientului. Editarea statusului sau metodei de plată actualizează câmpurile financiare fără a crea revizii clinice parazite ale protocolului. Navigarea din Command Palette către o programare sau către formularul `+ Programare nouă` a fost remediată pentru a folosi exclusiv `location.state` (curățat imediat cu `replace: true, state: null`), eliminând complet datele și identificatorii de programare din bara de adrese și istoricul navigatorului. În plus, `vault.clear()` apelează suplimentar `revokeDownloads()` în blocul `finally`, iar fluxurile asincrone `markAttendanceAndOpenProtocol` folosesc garda `isActive()` pe ramura `catch` pentru a preveni notificările reziduale în tranziția de blocare.

## 6. Revizia Etapei 4

Revizia independentă a Etapei 4 a verificat scalele clinice, documentele criptate, logoul cabinetului, rezumatul de supervizare și dashboardul `Rapoarte`. Nu au rezultat constatări critice. Cele două constatări importante au fost remediate și acoperite de teste.

### Documente și logo criptate (tabela `blobs`)

- Tabela `blobs` are RLS `ENABLE` + `FORCE` și politica `blobs_owner` cu `USING` și `WITH CHECK` pe `app.user_id` (`0007_blobs_rls.sql`). Cheia primară `(user_id, id)` face ca accesul la blobul altui cont să întoarcă 404.
- Încărcarea este refuzată (403 `email_unverified`) pentru conturile cu email neverificat. Cota de 250 MB se verifică și se actualizează în aceeași tranzacție, după `SELECT … FOR UPDATE` pe rândul utilizatorului. Aceeași blocare serializează și push-urile de sincronizare și ștergerile, deci încărcările concurente nu pot depăși cota.
- Serverul nu poate inspecta conținutul cifrat. Tipul se verifică pe client, după octeții magici (PDF, PNG, JPEG, WebP, TXT fără prefix `<svg`/`<html`/`<!doctype`), deci SVG și HTML sunt respinse. Serverul impune limita de dimensiune prin citire în flux limitată și un IV de exact 12 octeți.
- Criptarea folosește AES-GCM cu IV aleator și AAD `aadBlob(userId, blobId)`. `localDb.blobs` reține doar `iv` și `ciphertext`. `vault.lock()` revocă toate URL-urile `blob:` (descărcări și previzualizări). `logout()` golește și `localDb.blobs`. Blocarea simplă păstrează cache-ul cifrat, pentru utilizarea offline.
- **Remediat (I1):** la deschidere, tipul fișierului se redetectează din octeții decriptați, în loc să se folosească eticheta MIME sincronizată. Un fișier care nu trece verificarea se salvează ca `application/octet-stream` și nu se deschide niciodată în originea aplicației. Deschiderea în tab nou folosește `noopener`.

### Rezumatul de supervizare

PDF-ul conține doar numărul și codul dosarului, statusul, vârsta, data de început, frecvența, motivul, planul (opțional), răspunsurile q1–q5 și scorurile scalelor. Nu conține numele terapeutului, notițe, onorarii sau date de plată. Exportul este blocat pentru numere provizorii.
**Remediat (I2):** câmpurile libere se exportă textual, deci pot conține nume. Generarea cere acum bifarea obligatorie a confirmării „Am verificat că … nu conțin nume sau alte date care identifică clientul”.

### Grafice și CSP

Graficele scalelor și ale dashboardului sunt SVG desenat manual: geometria e în atribute și culorile în clase CSS, fără `style=` inline și fără `<style>` injectat. Testele E2E rulează cu fixture-ul CSP și au înregistrat 0 încălcări.

### Constatări minore de urmărit în Etapa 5

> **Stare:** închise în Etapa 5, vezi §7.

- Limita de 1 MB pentru logo se aplică doar pe client; serverul aplică plafonul general de 10 MB.
- Rescrierea repetată a aceluiași blob poate genera volum mare de scrieri (120 cereri/min × 10 MB). Ar fi bine o limită de rată dedicată încărcărilor.
- O ștergere la distanță eșuată sau făcută offline lasă un blob orfan, care rămâne în cotă. Ar fi bine o coadă offline sau o reconciliere periodică.
- Dimensiunea textului cifrat descărcat nu se reverifică înainte de cache (risc redus: serverul e autentificat).

## 7. Etapa 5 — constatări închise

Constatările minore amânate din §3 și §6 sunt închise. Fiecare are un test care pica înainte de remediere.

### Backend

| Constatare | Remediere | Test |
|---|---|---|
| `User-Agent` netratat în `tplNewDevice` | Caracterele de control, CR/LF și U+2028/U+2029 devin spații; șirul se trunchiază la 200 de caractere. | `apps/api/test/mail.test.ts`: „new-device mail strips CR/LF…” |
| 404 sub `/assets/*` cu `immutable`; symlink-uri în afara `dist` | Un asset lipsă răspunde 404 cu `no-store`. Orice cale e rezolvată cu `realpath`; dacă iese din `dist`, răspunsul e 404. | `apps/api/test/static.test.ts`: „does not cache a missing asset immutably”, „refuses files reached through a symlink…” |
| Secretul TOTP nu e legat de cont | `sealServer`/`openServer` primesc AAD `totp:<userId>:secret`, același pentru secretul în așteptare și cel activ. Un secret sigilat fără AAD nu se mai deschide deloc (vezi §8, I-3). | `apps/api/test/skeleton.test.ts`: „sealServer binds AAD…”; `auth.totp-login.test.ts`: „copied to another user…”, „…without the user-bound AAD never verifies…” |
| Parametrii Argon2id impliciți | `AUTH_HASH_PARAMS = { memoryCost: 19456, timeCost: 2, parallelism: 1 }`. Hash-urile vechi se verifică în continuare. | `apps/api/test/auth.register.test.ts`: „pins explicit Argon2id params…” |
| `KdfParamsSchema` fără plafoane | `t` între 1 și 10, `p` între 1 și 4, `m` cel mult 1 048 576 KiB. | `packages/shared/test/contracts.test.ts`: „bounds t…” |
| Cereri „2FA pierdut” rămase active; eșecuri neauditate | Reconfigurarea voluntară a 2FA anulează cererile active și înregistrează `2fa_pierdut_anulat`. Se auditează `deblocare_esuata` (parolă greșită pe `/auth/unlock`) și `2fa_verificare_esuata` (al doilea factor greșit la reconfigurarea 2FA sau la regenerarea codurilor). | `apps/api/test/account.test.ts`: trei teste noi |
| Diferențe de timp pe `recovery/request` și `2fa/lost/request` | Răspunsul pleacă după cel puțin 400 ms (`withLatencyFloor`). Emailul se trimite în afara căii de răspuns (`sendMailInBackground`), iar o eroare de trimitere apare în jurnal doar prin numele erorii. | `apps/api/test/security.remediations.test.ts`: „answers after the same 400 ms floor…”, „a failing mailer…” |
| Logo plafonat doar pe client; scrieri repetate de bloburi | `PUT /api/blobs/:id` are limita lui de 30 de cereri pe minut per cont. Antetul `X-Terafolio-Blob-Kind: logo` plafonează textul cifrat la 1 MiB + 16 octeți. Antetul lipsă înseamnă `document`, pentru clienții vechi. | `apps/api/test/blobs.test.ts`: „PUT has its own 30/min…”, „X-Terafolio-Blob-Kind: logo caps…” |

### Frontend

| Constatare | Remediere | Test |
|---|---|---|
| `pending` blocat după un 4xx permanent | `ForgotPasswordScreen` renunță la cererea în așteptare când primește un 4xx (în afară de 408 și 429). Încercarea următoare pornește o cerere nouă. | `recovery.test.tsx`: „a permanent 4xx from complete…” |
| `UpdatePrompt` fără gardă | O gardă `busy` (ref și state) blochează a doua apăsare. Eroarea afișează un toast și permite o nouă încercare. | `shell/update-prompt.test.tsx` |
| Secretul TOTP păstrat în starea UI | `useTotpEnrollment` șterge secretul și codul QR când primește codurile de rezervă. Când expiră temporizatorul de inactivitate, `IDLE_EVENT` golește câmpurile din `/autentificare` și `/deblocare`. | `onboarding/totp-enrollment.test.tsx`; `auth.test.tsx`: „clears typed credentials…” |
| `deviceSecret` reutilizat; chei nezeroizate pe erori | `setPin()` generează un `deviceSecret` nou la fiecare apel. `createAccountKeys` și `rewrapForPassword` zeroizează `authKey` și `dekRaw` pe orice cale de eroare; pe calea reușită, cheile trec în grija apelantului. | `local/pin.test.ts`: „rotates the device secret…”; `crypto/account-zeroize.test.ts` |
| Bloburi orfane; dimensiunea descărcărilor neverificată | Ruta nouă `GET /api/blobs` întoarce doar id-uri, mărimi și date de creare. `reconcileOrphanBlobs` rulează o dată per motor de sincronizare, după prima sincronizare completă fără modificări în așteptare. Șterge bloburile pe care nu le referă niciun document și nici logoul, dacă sunt mai vechi de 7 zile. Descărcările mai mari decât plafonul serverului sunt refuzate înainte de cache. | `local/blob-orphans.test.ts`; `sync/engine.test.ts`: „runs the after-sync hook once…”; `apps/api/test/blobs.test.ts`: „GET /api/blobs lists only…” |

**Perioadă de grație de 7 zile în loc de 24 de ore:** un dispozitiv offline poate urca un blob fără să fi apucat să trimită documentul care îl referă. După 24 de ore, alt dispozitiv l-ar putea șterge ca orfan, iar documentul ar rămâne fără conținut. Un orfan real ocupă cota doar câteva zile în plus.

## 8. Revizia Etapei 5

Revizie independentă, doar citire, pe tot diff-ul Etapei 5 (subagent `security-reviewer`). Puncte verificate:
- izolarea sesiunilor și a jurnalului între conturi;
- cascada la ștergerea contului;
- parola și conținutul backup-ului;
- Caddyfile și compose-ul de producție;
- restul diff-ului.

Nu au ieșit constatări critice.

### Constatări importante, remediate

| Constatare | Remediere | Test |
|---|---|---|
| I-1. Revocarea unei sesiuni nu închidea fluxul SSE deja deschis: dispozitivul revocat primea în continuare notificări `changed` și ocupa un loc din limita de conexiuni. | `POST /auth/sessions/:id/revoke` închide fluxul acelei sesiuni (`disconnectSession`). `revoke-others` le închide pe toate, cu excepția sesiunii curente (`disconnectUser`). | `apps/api/test/account.test.ts`: „closes the live sync stream of a revoked session…” |
| I-2. Un fișier de backup ostil putea cere Argon2id cu 1 GiB și 10 treceri înainte de orice autentificare, iar fișierul era citit integral oricât de mare era. | Importul acceptă cel mult `m` 262 144 KiB, `t` 6 și `p` 2 (exportul folosește 65 536 / 3 / 1). Fișierele mai mari decât `MAX_BACKUP_BYTES` (toată cota de documente în base64 + 64 MiB) sunt refuzate înainte de citire. | `apps/web/src/local/backup.test.ts`: „refuses hostile KDF costs and oversized files…” |
| I-3. `openServerCompat` accepta permanent secrete TOTP sigilate fără AAD, așa că legarea de cont se putea ocoli mutând un blob vechi pe alt rând. | Fallback-ul a fost eliminat. v2 nu a rulat niciodată în producție, deci nu există rânduri vechi de migrat. Un secret fără AAD-ul contului nu mai trece verificarea. | `apps/api/test/auth.totp-login.test.ts`: „…without the user-bound AAD never verifies (no legacy fallback)”; `skeleton.test.ts`: „sealServer binds AAD…” |

### Găsite la testele E2E și la auditul vizual, remediate

| Constatare | Remediere | Test |
|---|---|---|
| Un dispozitiv cu sesiunea revocată rămânea în spațiul de lucru deblocat, cu „Nu am putut încărca sesiunile”, până la următoarea sincronizare. | Apelurile din `account-api` (sesiuni, jurnal, revocare) emit `tf-unauthorized` la `401 unauthorized`, la fel ca motorul de sincronizare. Aplicația se blochează și cere autentificare. | `apps/web/src/features/settings/account-api.test.ts`; `apps/e2e/tests/account-delete.spec.ts` |
| Linkul „Ce vede serverul” din Securitate avea sub 44 px pe mobil. Linkurile din conținut nu se deosebeau vizual de text. | Clasa `.tf-server-link`. Linkurile sunt subliniate brass, cu greutate 600 și înălțime de 44 px. | Captura Phase 5 cu `TERAFOLIO_AUDIT=1`: 4/4 proiecte, 0 încălcări axe, fără ținte mici și fără overflow |

### Constatări minore, amânate

- **M-1.** Cheile de rate limit pentru recuperare și „2FA pierdut” conțin emailul normalizat în clar. Rămân în `rate_limits` până la curățarea zilnică, chiar și după ștergerea contului. De întărit cu `hmac(serverHmacSecret, email)`.
- **M-2.** `POST /auth/register` răspunde `409 email_taken`, deci arată dacă un email are cont. Compromis de produs asumat; limita per IP rămâne.
- **M-3.** În `docker-compose.prod.yml`, toate serviciile sunt într-o singură rețea. O rețea `internal` doar pentru Postgres, migrare și API ar adăuga un strat de apărare.
- **M-4.** Logurile Caddy păstrează IP-ul complet (`remote_ip`, `client_ip`) și antetele `Referer`/`Origin`. De șters sau trunchiat, ca politica „IP trunchiat” să fie valabilă și pentru proxy.
- **M-5.** `BackupPayloadSchema` nu verifică dacă `record.id` este un UUID. Un fișier valid, dar construit manual, ar bloca sincronizarea doar pentru propriul cont.
- **M-6.** Parola de backup are minimum 10 caractere, fără indicator de putere și fără avertisment că nu trebuie să fie parola contului.

### Revizia finală a ramurii, remediată

Revizorul final a găsit o problemă critică și patru importante, toate în fluxul de backup. Fiecare are un test care a picat înainte de reparație:

- **Limita de rată la import și export.** Peste 30 de documente, importul cădea la limita de 30 de PUT pe minut. Acum, upload-urile și descărcările așteaptă `Retry-After`.
- **Plafonul de mărime al fișierului.** Plafonul ține acum cont de base64 dublu (16/9), astfel încât un backup la cota plină se poate importa.
- **`lastBackupAt`.** Data backup-ului se scrie abia după ce fișierul a fost predat browserului (`markBackupSaved`).
- **„Înlocuiește tot” fără logo.** Importul golește logoul curent, ca profilul să nu mai indice un blob șters.
- **Numerotarea la import.** Contoarele contului urcă peste numerele restaurate, prin ruta nouă `POST /api/counters/:name/ensure`, care nu scade niciodată un contor. La „Adaugă doar ce lipsește”, un număr deja ocupat devine provizoriu, iar un cod folosit de un dosar activ aduce dosarul importat ca încheiat.

Minorele rămase, amânate (vezi ledger-ul):
- data ultimului backup este per dispozitiv;
- fluxul cu al doilea dispozitiv activ la ștergerea contului nu are acoperire E2E;
- progresul nu se mișcă în timpul criptării finale;
- noile rute de cont nu trimit `X-Terafolio-User`;
- evenimentul de cont șters poate fi tratat de două ori.


## 9. Etapa 6 — întărire înainte de date reale

Etapa a închis constatările minore amânate din §8. Fiecare reparație are un test care a picat înainte de ea.

### Închise

| Constatare | Remediere | Test |
|---|---|---|
| M-1. Emailul în clar în cheile `rate_limits`. | Cheile per email sunt `prefix:hmac(SERVER_HMAC_SECRET, email)` (`emailRateKey`), pentru login, recuperare și „2FA pierdut”. | `apps/api/test/rate-limit-keys.test.ts` |
| M-3. O singură rețea Docker în producție. | Rețeaua `backend` e `internal: true` (Postgres, migrare, API); `edge` leagă API-ul de Caddy și de SMTP. Verificat pe stack-ul pornit: Postgres nu iese în afară, API-ul da. | Verificare manuală, pașii sunt în `SECURITY-CHECKLIST.md` §3 |
| M-4. IP-ul complet, `Referer` și `Origin` în logurile Caddy. | `ip_mask 24 48` pe `remote_ip`/`client_ip`, ca trunchierea din API; `Referer`, `Origin`, `X-Forwarded-For`, `X-Real-Ip` șterse. | `caddy adapt` + linie de log verificată pe stack-ul pornit |
| M-5. Id-urile din backup nu erau verificate ca UUID. | `BackupPayloadSchema` cere `id` UUID pentru fiecare înregistrare. | `account-backup.test.ts`, `backup.test.ts`: „refuses a correctly encrypted file whose record ids are not UUIDs” |
| M-6. Parola de backup fără indicator. | Descrierea câmpului spune, în cuvinte, „Parolă slabă / acceptabilă / bună” și sfătuiește o frază lungă, diferită de parola contului. Minimul rămâne 10. | `backup-password.test.ts`, `backup-screen.test.tsx` |
| Data ultimului backup era per dispozitiv. | `lastBackupAt` e câmp sincronizat al profilului (§8 din specificație). Un import mai vechi nu coboară data. Valoarea locală veche contează în continuare, dacă e mai nouă. | `backup.test.ts`, `backup-screen.test.tsx`, `contracts.test.ts` |
| Rutele de sesiuni, jurnal și cont nu trimiteau `X-Terafolio-User`. | Clientul le adaugă; serverul răspunde 401 dacă tabul aparține altui cont. | `client.test.ts` |
| Evenimentul „cont șters” putea porni ștergerea locală de două ori. | `accountDeleted()` rulează o singură dată; doar primul apel arată toast-ul. | `account.test.tsx` |
| Al doilea dispozitiv deschis nu afla de ștergerea contului decât la sincronizarea periodică (până la 60 s), iar testul E2E lipsea. | Când fluxul SSE cade (serverul îl închide la revocare și la ștergere), motorul sincronizează imediat și primește `account_deleted`. | `engine.test.ts`; E2E `account-delete.spec.ts`: „deleting the account wipes a second device…” |
| Progresul stătea pe loc în timpul criptării finale; testul de eșec la export avea un singur document. | Faza „Se criptează backup-ul…” (și „Se verifică parola și fișierul…” la import); test cu trei documente, al doilea lipsă. | `backup.test.ts`, `backup-screen.test.tsx` |

### Asumate, neschimbate

- **M-2.** `POST /auth/register` răspunde `409 email_taken`. Un răspuns fals de succes ar cere o sesiune de onboarding pentru un cont inexistent, adică un redesign al înregistrării. Limita per IP rămâne.
- **Dispozitivul a cărui sesiune a fost deja curățată de pe server** nu află de ștergerea contului. Datele lui locale rămân criptate cu cheia derivată din parolă, iar contul nu mai poate fi deblocat.

### Revizia finală a ramurii

Un revizor nou, pe toată ramura, n-a găsit probleme critice și a găsit una importantă. Problema importantă e reparată, cu un test care a picat înainte de reparație. Fără rețea, browserul reîncearcă fluxul live la circa 3 s, iar fiecare încercare pornea o sincronizare, cu indicatorul `aria-live` schimbându-se de fiecare dată. Acum fluxul se consideră pierdut doar când browserul a renunțat la el (`readyState === CLOSED`), adică exact la revocare și la ștergerea contului (`client.test.ts`).

Minore amânate:
- Un import fără dată de backup poate scrie `lastBackupAt = null` cu ceas nou și poate înlocui data mai nouă, încă nesincronizată, a altui dispozitiv.
- Un client vechi, dinainte de această versiune, elimină câmpul `lastBackupAt` la citire și îl pierde dacă editează profilul. Fereastra e scurtă, datorită actualizării PWA.
- `markBackupSaved()` ar putea arunca după descărcare dacă seiful s-ar bloca exact atunci. Azi nu e posibil.
- Vechea valoare locală a datei de backup rămâne citită, fără migrare.
- După o eroare fatală (502, 429, 401), fluxul live nu se redeschide până la următoarea deblocare. Sincronizarea la 60 s rămâne (preexistent).
