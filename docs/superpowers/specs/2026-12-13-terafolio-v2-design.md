# Terafolio v2 — document de design

**Data:** 2026-12-13 · **Stare:** în validare la utilizator (după verificarea reviewer-ului și răspunsurile utilizatorului)
**Sursa cerințelor:** cererea utilizatorului din 2026-12-13, copiată fidel în [`2026-12-13-terafolio-v2-requirements.md`](2026-12-13-terafolio-v2-requirements.md) (secțiunile 1–5), plus deciziile din conversație consemnate aici. Unde acest document și spec-ul diferă, **acest document câștigă** (deciziile au fost luate după spec). Deciziile luate de asistent (nu de utilizator) sunt marcate „*(decizia asistentului)*” și adunate în §17.

---

## 1. Intenție și de ce

O aplicație web completă, în limba română (cu diacritice corecte: ș/ț cu virgulă, U+0219/U+021B), pentru psihoterapeuți. Fiecare terapeut își ține dosarele clienților, protocoalele de ședință în standardul ACCPI, programările, plățile, scalele clinice și materialele de supervizare.

**De ce v2:** v1 era un fișier HTML local pe un singur telefon, fără conturi și fără sincronizare. v2 este un produs: conturi, mai multe dispozitive sincronizate, desktop complet și funcționare offline. Promisiunea de confidențialitate rămâne: **serverul nu poate citi conținutul clinic**.

**v2 pornește de la zero.** Nu reutilizează codul, stilul sau datele din v1 și nu are importator din v1.

**Pentru cine:** mai mulți terapeuți, fiecare cu propriul cont și propriile date. Înregistrarea e deschisă, cu email verificat. Nu există plăți sau abonamente în aplicație și nici dosare partajate între terapeuți. (Decizie propusă de asistent, neobiectată de utilizator.)

**Mărimea estimată** *(decizia asistentului)*: zeci până la câteva sute de terapeuți, pe un singur server. Arhitectura nu urmărește scalarea orizontală.

**Contra abuzului** (cu înregistrare deschisă, stocarea criptată ar putea deveni găzduire anonimă de fișiere):
- niciun upload înainte de verificarea emailului;
- cotă de **250 MB** per cont;
- maximum 10 MB per document;
- limită de înregistrări per IP;
- un script CLI al operatorului pentru dezactivarea unui cont.

## 2. Obiective, non-obiective, anti-obiective

### Obiective
- Toate funcțiile din spec, secțiunile 2–4: raftul/lista de dosare, hub-ul dosarului, protocolul ACCPI cu PDF și printare, calendarul cu recurențe, evidența financiară, scalele clinice, supervizarea, rapoartele și setările.
- **E2EE / zero-knowledge** pentru tot conținutul utilizatorului (vezi §5). Serverul stochează doar texte criptate și metadatele minime enumerate în §5.6.
- **Recuperarea parolei prin email** fără ca serverul să poată decripta datele (varianta „2” aleasă de utilizator, §5.4).
- **Offline-first PWA** instalabil, cu sincronizare automată între dispozitive (§6).
- Mobile-first: bară de navigare jos, bottom sheets, safe-area iOS. Pe desktop: sidebar colapsabil și ecran master-detail.
- Design nou, creat cu skill-urile **impeccable** și **ui-ux-pro-max**. Utilizatorul aprobă machetele înainte de implementarea UI-ului (§9).
- Livrabile: schema DB, arhitectura de criptare, codul complet fără placeholdere, Docker Compose pentru rulare locală și checklist de securitate pentru producție.

### Non-obiective
- Import din v1.
- Plăți, abonamente, facturare către terapeuți.
- Cabinete cu mai mulți terapeuți și dosare partajate.
- Panou de administrare. Operatorul folosește scripturi CLI, de exemplu pentru ștergerea unui cont sau statistici agregate fără conținut.
- Feed `.ics` la care te abonezi de pe server. Ar cere ore în clar pe server. Există doar export `.ics` generat pe dispozitiv.
- Aplicații native. PWA-ul acoperă mobilul.
- Texte juridice (termeni de utilizare, DPA). Aplicația are o pagină factuală „Ce vede serverul”. Textele juridice le furnizează utilizatorul.
- Multi-limbă. Aplicația e doar în română, dar toate textele stau centralizate.

### Anti-obiective (eșec chiar dacă „merge”)
- Orice conținut clinic, cod de client, motiv, notiță, sumă sau dată de programare ajunge în clar pe server, în loguri, în emailuri sau în URL-uri.
- Serverul **stochează** vreodată ceva care, singur, decriptează cheia de date (DEK).
  - Singura excepție acceptată de utilizator prin varianta 2: codul de recuperare R **trece** prin server și prin furnizorul SMTP o dată la fiecare trimitere de email. Nu se păstrează și nu se loghează.
- Pierderea de date la o salvare eșuată sau la un conflict de sincronizare. Un text clinic nu se suprascrie niciodată în tăcere.
- Dialoguri native (`alert`/`confirm`/`prompt`).
- Diacritice cu sedilă (ş/ţ) în interfață sau în PDF.
- Date decriptate care rămân în memorie sau pe ecran după blocare.

## 3. Constrângeri

- Limba interfeței: română. Formate ro-RO: `dd.mm.yyyy`, săptămâna începe luni, fusul `Europe/Bucharest`, moneda RON.
- Clienții sunt identificați doar prin cod (max. 4 caractere) și număr de dosar (`#001`). Aplicația nu cere niciun nume real.
- Culorile protocolului ACCPI și ale statusurilor sunt **fixe** (din spec), pentru că sunt standardul:
  - Statusuri: Activ `#2e9e4f`, În pauză `#3b82f6`, Încheiat `#8a8a8a`.
  - Protocol: titlu `#1b3a5c`, chenar „PROTOCOL Nr.” `#8c1d40`.
  - Cele 5 casete (fundal / accent):

    | # | Întrebare | Fundal | Accent |
    |---|---|---|---|
    | 1 | Cum este clientul astăzi? | `#e8f5f2` | `#0f9aa0` |
    | 2 | Ce se conturează în această ședință? | `#f1ecf8` | `#6b3fa0` |
    | 3 | Ce am lucrat astăzi? | `#e9f0f8` | `#1f4e79` |
    | 4 | Ce am făcut ca terapeut? | `#fff6e6` | `#d9701a` |
    | 5 | Cu ce rămân după această ședință și ce urmăresc mai departe? | `#fbeaf0` | `#8c1d40` |

- Restul identității vizuale (paletă, tipografie, aspectul raftului, dark mode) este **design nou** (§9). Paleta din spec (`#f4f1ec`, verde `#1f7a5a` etc.) e un punct de plecare, nu o obligație.
- Accesibilitate: WCAG 2.2 AA. Navigare completă din tastatură, focus vizibil, `prefers-reduced-motion` respectat.
- Găzduire: Docker Compose pe un server închiriat într-o regiune UE. Emailul pleacă printr-un furnizor SMTP configurabil.

## 4. Abordări luate în considerare

1. **Aleasă — Vite + React + TypeScript (SPA/PWA) + API Node mic (Hono) + PostgreSQL (Drizzle), monorepo.** Toată logica rulează pe dispozitiv: decriptare, căutare, rapoarte, PDF, calendar. Serverul e un „seif” pentru texte criptate, conturi și emailuri.
   - De ce: aplicația statică se instalează complet și merge offline în mod natural. CSP-ul strict e simplu (fișiere statice, fără scripturi inline). Serverul are suprafață mică.
   - Cost: două părți de rulat, dar API-ul servește și build-ul aplicației, deci rămâne o singură imagine în Compose.
2. **Next.js full-stack** — respinsă.
   - Randarea pe server nu aduce nimic, pentru că serverul vede doar texte criptate.
   - CSP-ul cu nonce cere randare dinamică pe fiecare cerere (verificat în documentația Next.js), ceea ce e în conflict cu funcționarea offline.
   - Mai mult cod pe server înseamnă mai multă suprafață de atac.
3. **Motor de sincronizare gata făcut (PowerSync, ElectricSQL, Zero etc.)** — respins. Valoarea lor vine din citirea rândurilor pe server pentru filtrare, permisiuni și conflicte. Cu E2EE serverul vede doar texte criptate, deci rămâne doar dependența.

Utilizatorul a ales varianta 1.

## 5. Arhitectura de criptare (E2EE, DEK/KEK)

### 5.1 Chei

| Cheie | Ce e | Unde trăiește |
|---|---|---|
| **DEK** | cheie AES-GCM-256 aleatorie, una per cont, generată pe client la înregistrare | doar în memorie pe client, cât timp aplicația e deblocată; pe server și pe disc doar „împachetată” |
| **masterKey** | `Argon2id(parolă, kdfSalt, m=64 MiB, t=3, p=1) → 32 o` (WASM în browser); parametrii stocați per cont, ca să poată fi crescuți ulterior | doar momentan în memorie |
| **authKey** | `HKDF-SHA256(masterKey, info="dc/v1/auth")` | trimisă la server ca acreditare de login; serverul stochează doar `Argon2id(authKey)` (`@node-rs/argon2`) |
| **KEK_parolă** | `HKDF-SHA256(masterKey, info="dc/v1/kek")` | nu pleacă de pe dispozitiv; împachetează DEK |
| **cod de recuperare R** | 160 de biți aleatori, afișați ca 32 de caractere base32 în grupuri de câte 4 | la utilizator: email + PDF; serverul **nu** îl stochează |
| **KEK_recuperare** | `HKDF-SHA256(R, salt=recoverySalt, info="dc/v1/recovery")` | doar momentan în memorie |
| **KEK_PIN** | `HKDF-SHA256(Argon2id(PIN, pinSalt) ‖ deviceSecret, info="dc/v1/pin")` | doar momentan în memorie; `deviceSecret` = 32 o aleatori, în IndexedDB-ul dispozitivului |
| **dekProof** | `HKDF-SHA256(DEK, info="dc/v1/dek-proof")`, 32 o | se trimite la server doar în fluxurile de recuperare și resetare, ca dovadă că clientul chiar deține DEK; serverul stochează doar `SHA-256(dekProof)` *(decizia asistentului)* |

### 5.2 Plicuri (envelopes)

- `wrappedDekPassword = AES-GCM(KEK_parolă, DEK)` și `wrappedDekRecovery = AES-GCM(KEK_recuperare, DEK)`, ambele pe server.
- `wrappedDekPin = AES-GCM(KEK_PIN, DEK)` doar local, în IndexedDB.
- Fiecare plic are IV aleator de 12 o și AAD = `userId | tipul plicului | keyVersion`.
- Fiecare înregistrare de date: `AES-GCM(DEK, JSON)` cu IV aleator **nou la fiecare salvare** și AAD = `userId | recordId | keyVersion`. AAD-ul împiedică mutarea unui text criptat pe alt id sau alt cont.
- Schimbarea parolei, a PIN-ului sau a codului de recuperare **reîmpachetează doar DEK**. Datele nu se recriptează.
- `keyVersion` există pentru o eventuală rotire completă a DEK în viitor. Rotirea nu face parte din v2.

### 5.3 Autentificare și sesiune

1. **Prelogin:** `POST /auth/prelogin {email}` întoarce `{kdfSalt, kdfParams}`. Pentru emailuri inexistente întoarce un salt determinist fals, `HMAC(serverSecret, email)`, ca să nu se poată afla ce conturi există.
2. **Login:** clientul calculează `authKey` și trimite `POST /auth/login {email, authKey, totp | backupCode}`. Serverul verifică Argon2id, apoi **obligatoriu** TOTP sau un cod de rezervă. Răspunsul conține cookie-ul de sesiune și `wrappedDekPassword`. Clientul despachetează DEK.
3. **Sesiunea:** id opac, cu doar hash-ul lui în DB. Cookie `HttpOnly; Secure; SameSite=Strict; Path=/api`. Expiră după 30 de zile de inactivitate și după 90 de zile absolut. Cererile care modifică date verifică și antetul `Origin`.
4. **2FA (TOTP) — obligatoriu** (decizia utilizatorului):
   - **Configurarea face parte din înregistrare**, imediat după verificarea emailului și înainte de orice acces la date. Contul nu e utilizabil fără 2FA. Nu există opțiune de dezactivare.
   - Secretul TOTP e citibil de server (trebuie, ca să verifice codul), dar e stocat criptat cu o cheie a serverului (`APP_ENCRYPTION_KEY`). E o cheie de autentificare, nu de date, deci nu încalcă zero-knowledge.
   - La configurare se generează **10 coduri de rezervă** de unică folosință, stocate ca hash. Onboarding-ul cere descărcarea sau copierea lor și bifarea „Le-am salvat”.
   - **Telefon nou** (din Setări, cu sesiune activă și codul TOTP curent sau un cod de rezervă): reconfigurare TOTP. Tot de acolo se pot regenera codurile de rezervă.
   - **„Am pierdut 2FA și toate codurile de rezervă”** *(decizia asistentului)*:
     - Cererea pornește cu cod pe email și deschide o **așteptare de 7 zile**.
     - În acest timp: emailuri de notificare la 0, 3 și 6 zile, plus banner pe toate dispozitivele autentificate, cu buton „Anulează, nu am fost eu”.
     - După 7 zile, 2FA se șterge, iar la următorul login reconfigurarea e obligatorie.
     - Datele tot nu se pot citi fără parolă sau R.
5. **PIN-ul (4–12 cifre)** se setează pe fiecare dispozitiv după primul login:
   - Deblocarea cu PIN funcționează **offline**.
   - Ecranul de blocare arată câte o bulină pentru fiecare cifră a PIN-ului. Pentru asta, numărul de cifre, nu și PIN-ul, se păstrează necriptat pe dispozitiv.
   - După 5 încercări greșite: blocare 30 s.
   - După **10** încercări greșite consecutive: materialul de cheie local se șterge (`wrappedDekPin`, `deviceSecret`) și e nevoie de login complet cu parola.
   - **Risc rezidual documentat:** cine extrage forensic stocarea browserului poate încerca PIN-uri offline. PIN-ul protejează contra accesului ocazional la dispozitiv, nu contra extragerii forensice.
6. **Auto-blocare** la inactivitate: 1, 2, 5 sau 10 minute, implicit 2.
   - La blocare se șterg DEK, toate entitățile decriptate și starea UI care conține text. Dialogurile se închid, iar ecranul trece pe ecranul de blocare.
   - Sesiunea de server rămâne validă, deci sincronizarea textelor criptate din outbox continuă și când aplicația e blocată.
   - Înainte de blocare se face salvarea forțată.

### 5.4 Recuperare (varianta 2, aleasă de utilizator)

**Coduri introduse în aplicație, nu linkuri** *(decizia asistentului)*:
- Toate confirmările prin email (verificare, recuperare, resetare de pe dispozitiv) folosesc un **cod de 8 cifre** pe care utilizatorul îl tastează în aplicația deja deschisă.
- Motivul: pe iOS, un link din Mail se deschide în Safari, nu în PWA-ul instalat, iar cele două nu împart stocarea.
- Reguli pentru cod: unică folosință, hash în DB, valabil 15 minute, maximum 5 încercări, apoi trebuie cerut un cod nou.

**La înregistrare:**
1. Clientul generează DEK, R, `recoverySalt` și `kdfSalt`, apoi trimite `authKey`, plicurile și `SHA-256(dekProof)`. Contul e creat **neverificat**.
2. Serverul trimite pe email un cod de verificare, iar utilizatorul îl tastează în aplicație. Contul devine verificat.
3. **Abia apoi** clientul trimite R. Serverul trimite emailul „Kitul tău de recuperare”, care conține R, și îl uită: nu se loghează, nu se scrie în DB și e redactat din orice log de eroare.
   - Ordinea asta împiedică trimiterea lui R la o adresă greșită.
4. Onboarding-ul obligă și la descărcarea „Kitului de recuperare” (PDF generat pe client) și la bifarea „Am salvat codul”.
5. Un cont neverificat nu poate urca fișiere, nu poate fi recuperat și se șterge automat după 7 zile.

**„Am uitat parola”:**
1. În aplicație, utilizatorul introduce emailul și primește un cod.
2. Aplicația cere codul de pe email, R și codul TOTP sau un cod de rezervă (obligatoriu).
3. Serverul verifică codul și TOTP-ul, apoi întoarce `wrappedDekRecovery` + `recoverySalt`.
4. Clientul despachetează DEK cu R. Dacă despachetarea eșuează: „Cod de recuperare greșit.”
5. Utilizatorul alege parola nouă.
6. Clientul trimite: `dekProof` (serverul verifică `SHA-256(dekProof)`), `authKey` nou, `wrappedDekPassword` nou, **un R′ nou** (codul folosit se rotește) și `wrappedDekRecovery` nou.
   - Fără un `dekProof` valid, serverul refuză. Așa, cine are doar emailul nu poate înlocui plicurile cu gunoi și nu poate bloca proprietarul afară.
7. Serverul revocă toate sesiunile și trimite emailul cu R′, plus notificarea „parola a fost schimbată”.
8. Evenimentul intră în jurnalul de audit.

**Resetare de pe un dispozitiv deja autentificat** („am uitat parola, dar telefonul e deblocat cu PIN”):
1. Din Setări, „Resetează parola de pe acest dispozitiv” trimite un cod pe email.
2. Utilizatorul îl tastează pe același dispozitiv, unde DEK e deja în memorie.
3. Alege parola nouă. Clientul trimite `dekProof` și plicul nou, **fără R**.
- **PIN uitat:** login cu parola și setarea unui PIN nou. Nu se pierde nimic.
- **Pierdere totală:** fără parolă, fără email/PDF cu R și fără niciun dispozitiv autentificat, datele sunt pierdute. Aplicația spune asta clar la onboarding și în Setări.
- **Regenerare cod:** Setări → „Generează un cod de recuperare nou” reîmpachetează DEK cu R′, trimite emailul și descarcă PDF-ul. Codul vechi devine invalid.

### 5.5 Ce e criptat

Tot ce introduce utilizatorul: codurile clienților, statusurile, vârstele, motivele, observațiile, planurile, protocoalele, programările (inclusiv orele), plățile și sumele, scalele, documentele atașate, logo-ul, numele terapeutului și setările de profil.

### 5.6 Ce vede serverul (metadate acceptate, afișate în pagina „Ce vede serverul”)

- Emailul contului și datele contului: creare, verificare, ultima autentificare.
- Hash-ul `authKey`, plicurile DEK, `SHA-256(dekProof)`, saltul KDF și parametrii, secretul TOTP criptat.
- Numărul, mărimea și momentul modificării înregistrărilor criptate. Nu vede tipul lor.
- Valoarea contoarelor de protocoale și de dosare (§6.4), adică câte protocoale și câte dosare au fost create.
- Codul de recuperare R, **în tranzit**, o dată la fiecare trimitere de email (§5.4). Nu e stocat.
- IP-ul trunchiat și user-agent-ul la autentificări (jurnal de audit, păstrat 90 de zile).

## 6. Date locale și sincronizare

### 6.1 Model

- **Replică completă per cont pe fiecare dispozitiv.**
- În IndexedDB (Dexie) stau doar plicuri criptate, identice cu cele de pe server, plus outbox-ul și meta-datele de sincronizare.
- La deblocare, toate înregistrările se decriptează într-un store în memorie (Zustand). Căutarea, filtrele, rapoartele și calendarul lucrează pe datele din memorie.
- La blocare, store-ul se golește.

### 6.2 Salvare

- Fiecare modificare: debounce 400 ms → criptare → scriere în IndexedDB → intrare în outbox → încercare de sincronizare.
- La `visibilitychange` → `hidden`, la `pagehide` și înainte de blocare: flush imediat.
- O salvare eșuată afișează o eroare persistentă și păstrează datele în memorie. Nu suprascrie niciodată cu gol.

### 6.3 Protocolul de sincronizare

- **Server:**
  - Tabela `records` are `(user_id, id)`, `seq` (monoton per cont), `ciphertext`, `iv`, `key_version`, `deleted` (tombstone) și `updated_at`.
  - `GET /api/sync?since=<seq>&limit=500` e paginat.
  - `POST /api/sync` primește un lot `{id, baseSeq, ciphertext, iv, deleted}`.
  - Dacă seq-ul curent al înregistrării e egal cu `baseSeq` (sau înregistrarea nu există și `baseSeq=0`), serverul acceptă și alocă un seq nou. Altfel întoarce un **conflict** cu versiunea curentă.
- **Rezolvarea conflictelor se face pe client:**
  - Fiecare entitate decriptată poartă per câmp un timestamp HLC (hybrid logical clock) + `deviceId`. Îmbinarea câmp cu câmp e last-writer-wins.
  - **Excepție pentru textele lungi:** câmpurile protocolului (q1–q5), observațiile, câmpurile planului și notițele de programare. Dacă ambele părți le-au modificat de la baza comună, câștigă una, iar cealaltă se păstrează în `conflicts[]` pe entitate.
  - UI-ul arată un banner: „Există o versiune paralelă de pe alt dispozitiv”, cu comparare și buton de preluare sau combinare.
  - Clientul retrimite înregistrarea îmbinată.
- **Declanșare:**
  - La pornire, la deblocare, la revenirea conexiunii (`online`), la focus, după fiecare salvare și la fiecare 60 s.
  - Un canal SSE `GET /api/sync/events` trimite doar semnalul „s-a schimbat ceva” (fără date), ca celelalte dispozitive să tragă imediat.
- **Indicator în UI:** sincronizat / în curs / offline (N modificări în așteptare) / eroare.

### 6.4 Numerotarea protocoalelor (global, `0001`)

- Contorul e pe server: tabela `counters`, cheia `protocol`.
- **Online:** `POST /api/counters/protocol/next` incrementează atomic și întoarce numărul.
- **Offline:** numărul e provizoriu (max local + 1, marcat `provisional`) și se afișează cu un indicator „provizoriu”. La sincronizare, protocoalele provizorii primesc numere oficiale, în ordinea creării.
- **Exportul PDF și printarea sunt dezactivate** cât numărul e provizoriu, cu mesaj explicativ.
- Ștergerea unei ședințe goale și nefinalizate („Salvează și închide”) eliberează numărul prin `POST /api/counters/protocol/release {value}`. Contorul scade **doar dacă** `value` e ultimul alocat, ca să nu apară duplicate.
- Numărul ședinței per client = max(ședințele clientului) + 1. Conflictele (rare: același client, două dispozitive offline) se rezolvă la îmbinare. Ședințele nefinalizate se renumerotează după `createdAt`, cele finalizate își păstrează numărul.
- **Numărul dosarului (`#001`)** folosește același mecanism *(decizia asistentului)*:
  - contorul e pe server, cu cheia `client`;
  - offline numărul e provizoriu și marcat ca atare;
  - la sincronizare primește numărul oficial;
  - eticheta `clientLabel` a ședințelor create cât numărul era provizoriu se actualizează la confirmare;
  - PDF-urile și exporturile acelui dosar sunt dezactivate până la confirmare.
  - Ștergerea unui dosar **nu** eliberează numărul.

## 7. Modelul de domeniu (entități decriptate, pe client)

Toate entitățile au `id` (UUID v7), `createdAt`, `updatedAt`, `deletedAt?` și metadate HLC per câmp.

- **Client (dosar):**
  - `number` (secvență per cont, afișat `#001`), `code` (1–4 caractere, unic între dosarele active).
  - `status` (`activ` | `pauza` | `incheiat`), `pinned`, `age?`, `startDate`, `fee` (RON, tarif implicit), `frequency` (`saptamanal` | `bilunar` | `lunar` | `la_cerere`).
  - `reason`, `notes`, `plan {goals, approach, evolution, followUp}`, `supervision` (bool, dosar marcat pentru supervizare).
- **Session (ședință/protocol):**
  - `clientId`, `protocolNo`, `protocolProvisional`, `sessionNo`, `date`, `durationMin` (implicit 50), `therapistName` (preluat din profil), `clientLabel` (`#001 · AB`, înghețat la creare).
  - `q1`…`q5`, `status` (`in_lucru` | `finalizata`), `finalizedAt?`, `supervision` (bool).
  - `editedAfterFinalizeAt?`, `revisions[]`. Fiecare revizie e `{id, savedAt, deviceId, q1…q5, date}`, append-only. La îmbinarea de sincronizare se face reuniunea după `id` (§10.3).
  - `payment {status: platita|neplatita|pro_bono, method?: cash|card|transfer, amount}`. `amount` e implicit tariful clientului, iar `status` e implicit `neplatita`.
  - `appointmentId?`.
- **Appointment (programare):**
  - `clientId`, `start` (oră locală + `tz`), `durationMin`.
  - `series?` (`{freq: weekly|biweekly, until?|count?}`), `status` (`programata` | `confirmata` | `efectuata` | `anulata` | `neprezentare`), `note`.
  - Pentru serii: `overrides` per ocurență (status, oră mutată, anulare), indexate după data originală.
  - Recurențele se expandează pe client, în ora locală `Europe/Bucharest` (corect la trecerea la ora de vară/iarnă).
  - Marcarea „Efectuată” oferă „Deschide protocolul”, care creează o ședință legată, cu data programării.
- **ScaleResult:** `clientId`, `sessionId?`, `scale` (`phq9` | `gad7` | `stres10`), `answers[]`, `score`, `date`.
- **Document:** `clientId`, `name`, `mime`, `size`, `blobId`.
  - Fișierul e criptat pe client și urcat ca blob separat. Maximum 10 MB per fișier, cotă de 250 MB per cont.
  - **Doar metadatele documentului** fac parte din replica completă *(decizia asistentului)*. Conținutul blob-ului:
    - se descarcă la cerere;
    - stă local într-un cache LRU de 50 MB;
    - documentele marcate „Disponibil offline” rămân permanent pe dispozitiv;
    - offline se deschid doar documentele din cache.
- **Profile/Settings** (o singură entitate):
  - `therapistName`, `practiceName?`, `logo?` (imagine criptată, max. 1 MB), `autoLockMin`, `defaultDurationMin`, `defaultFee`, `theme` (`system` | `light` | `dark`), `lastBackupAt`.

Setările strict locale (ex. dispozitivul curent, încercările de PIN) stau în IndexedDB și nu se sincronizează.

## 8. Schema PostgreSQL (server)

Toate tabelele cu date per cont au `user_id uuid not null references users on delete cascade`.

- **`users`**
  - `id uuid pk`, `email citext unique`, `email_verified_at`, `auth_hash text`, `kdf_salt bytea`, `kdf_params jsonb`.
  - `wrapped_dek_password bytea`, `wrapped_dek_password_iv bytea`, `wrapped_dek_recovery bytea`, `wrapped_dek_recovery_iv bytea`, `recovery_salt bytea`.
  - `key_version smallint`, `dek_proof_hash bytea`, `totp_secret_enc bytea null`, `totp_enabled_at`, `last_seq bigint default 0`, `storage_bytes bigint default 0`, `disabled_at null`, `created_at`, `updated_at`.
- **`totp_backup_codes`:** `id`, `user_id`, `code_hash`, `used_at`.
- **`sessions`:** `id` (hash-ul token-ului), `user_id`, `created_at`, `last_seen_at`, `idle_expires_at`, `absolute_expires_at`, `ip_trunc`, `user_agent`, `revoked_at`.
- **`email_codes`:** `id`, `user_id`, `purpose` (`verify` | `recovery` | `device_reset`), `code_hash`, `attempts smallint`, `expires_at`, `used_at`.
- **`records`:**
  - Câmpuri: `user_id`, `id uuid`, `seq bigint`, `ciphertext bytea`, `iv bytea`, `key_version smallint`, `deleted bool`, `updated_at`.
  - PK `(user_id, id)`, index `(user_id, seq)`.
- **`blobs`:** `user_id`, `id uuid`, `ciphertext bytea`, `iv bytea`, `size int`, `created_at`. PK `(user_id, id)`.
- **`counters`:** `user_id`, `name text`, `value int`. PK `(user_id, name)`.
- **`audit_events`:**
  - Câmpuri: `id`, `user_id`, `type` (login, login_esuat, parolă_schimbată, recuperare, 2fa_configurat, 2fa_pierdut_cerere, 2fa_pierdut_anulat, coduri_rezervă_regenerate, sesiune_revocată, cod_recuperare_regenerat), `created_at`, `ip_trunc`, `user_agent`.
- **`totp_reset_requests`:** `id`, `user_id`, `requested_at`, `effective_at`, `cancelled_at`, `completed_at`.
  - Fără conținut. Păstrare 90 de zile.
- **`rate_limits`:** stocarea pentru limitatorul de cereri (fără Redis).

**`seq`:** e alocat în aceeași tranzacție cu `UPDATE users SET last_seq = last_seq + 1 … RETURNING`, ca să fie monoton per cont.

**Izolare între conturi:**
- Fiecare funcție de repository primește `userId` din sesiune.
- În plus, **Row-Level Security** pe `records`, `blobs`, `counters`, `audit_events` cu politica `user_id = current_setting('app.user_id')::uuid`. Variabila se setează per tranzacție.
- API-ul se conectează cu un rol fără drept de ocolire a RLS. Migrațiile rulează cu rolul proprietar.

Migrațiile se fac cu drizzle-kit.

## 9. Design și UX

- **Proces** (obligatoriu, înaintea oricărui ecran):
  1. `impeccable init` scrie `PRODUCT.md`.
  2. `impeccable` new-work, cu o lume vizuală nouă.
  3. **ui-ux-pro-max** dă recomandări de sistem de design: paletă, tipografie, reguli UX.
  4. Machetele pentru ecranele-cheie se arată utilizatorului, care **le aprobă**.
  5. Se scrie `DESIGN.md` și se fac tokenii.
  6. Abia apoi urmează implementarea.
- **Ecrane-cheie pentru machete:**
  - biblioteca (raft + listă);
  - dosarul;
  - protocolul ACCPI;
  - calendarul;
  - dashboard-ul;
  - ecranul de blocare/PIN;
  - layout-ul desktop cu split-view.
  - Fiecare în light și în dark.
- **Moduri impeccable:** „Operate” pentru aplicație. Protocolul păstrează aspectul de formular de hârtie: antet cu logo, titlul „PROTOCOL DE ȘEDINȚĂ TERAPEUTICĂ”, chenarul „PROTOCOL Nr.”, subtitlul cursiv (ședință standard 50 min) și grila 2×2 (Data, Psihoterapeut, ID client, Ședința nr.). Cele 5 casete au culorile fixe din §3, textarea cu auto-expand și linii orizontale.
- **Dark mode:** tonuri calde de antracit, nu negru pur. Urmează sistemul, cu comutator manual.
- **Mobil:** bară de navigare jos (Bibliotecă · Calendar · Rapoarte · Setări), bottom sheets, safe-area iOS.
- **Desktop:** sidebar colapsabil. Ecran master-detail: lista în stânga, dosarul sau protocolul în dreapta.
- **Command palette (`Ctrl/Cmd+K`):** caută dosare (cod, număr, motiv), protocoale (număr), programări (dată, dosar) și acțiuni („+ Client nou”, „+ Ședință nouă”, „+ Programare”, „Blochează acum”, „Mod Focus”).
- **Mod Focus (Zen)** pentru protocol: ascunde navigația. Se iese cu Esc.
- **Fără dialoguri native.** Dialogurile, confirmările, toast-urile și sheet-urile sunt componente accesibile. Ștergerea unui dosar cere dublă confirmare: dialog + tastarea codului dosarului.
- **Primitive accesibile:** React Aria Components (dialoguri, meniuri, câmpuri de dată în `ro-RO`). Stilizare cu Tailwind CSS.
- **Grafice:** componente SVG proprii, mici, după skill-ul `dataviz`, fără bibliotecă de grafice.

## 10. Funcționalități — reguli de comportament

### 10.1 Bibliotecă
- Mod Raft și mod Listă/Tabel. Comutatorul se ține minte per dispozitiv. Pe desktop, implicit e Lista când sunt peste 40 de dosare.
- Căutare live după cod, motiv și număr. Filtru după status.
- Antet: „N dosare • M cu programare azi”.
- Dosarele marcate (pinned) apar primele, cu semn albastru.

### 10.2 Dosar
- **Antet:** `Dosar #001 · COD`, status, număr de ședințe, butoanele Marchează și Șterge dosarul (confirmare dublă; tombstone sincronizat).
- **Ștergerea dosarului** *(decizia asistentului)*:
  - Șterge tot ce ține de el: ședințe, plăți, programări, scale, documente.
  - Rapoartele și CSV-urile ulterioare nu le mai conțin.
  - Dialogul spune asta explicit și oferă „Exportă CSV-ul financiar înainte”.
  - Închiderea normală a unui caz se face cu statusul „Încheiat”, care păstrează totul.
- **Taburi:** Date generale, Ședințe, Plan terapeutic, Programări, Scale & Evoluție, Documente.
  - **Ședințe:** cronologie cu insignă Finalizată/În lucru, nr. protocol, preview de 140 de caractere din primul câmp completat, insigna „Supervizare” și insigna de plată.

### 10.3 Protocol
- **„Finalizează și deschide ședința următoare”:** marchează ședința finalizată și creează ședința următoare (număr nou de protocol, `sessionNo + 1`).
- **„Salvează și închide”:** dacă ședința e goală (toate q1–q5 goale după trim) și nefinalizată, o șterge și eliberează numărul (§6.4).
- **Editare după finalizare** (varianta b, decizia utilizatorului):
  - Un protocol finalizat rămâne editabil.
  - **Prima modificare** dintr-o deschidere a protocolului după finalizare salvează automat o revizie cu starea de dinainte (q1–q5 și data), în `revisions[]`. Urmează cel mult o revizie per deschidere, nu una per tastă.
  - Antetul arată „Modificat după finalizare · {data}”.
  - „Versiuni anterioare” afișează reviziile, doar pentru citire, cu marcarea diferențelor.
  - Reviziile nu se pot șterge individual. Dispar doar odată cu ședința sau cu dosarul.
  - PDF-ul și printarea includ în subsol „Modificat după finalizare la {data}”, dacă e cazul.
  - Bannerul de conflict (§6.3) funcționează și pe protocoalele finalizate.
- **PDF A4:**
  - Generat pe client, încărcat leneș, cu fontul încorporat care are ș/ț corecte și cu paginare automată.
  - Numele fișierului: `Protocol-{nr}-{cod}-sed{nr}.pdf`.
  - Web Share API, dacă dispozitivul poate partaja fișiere; altfel descărcare.
- **Printare:** `@media print` dedicat, cu aceeași machetă A4.

### 10.4 Calendar
- **Vizualizări:**
  - Agenda: grupată pe zile, cu „· Azi”.
  - Săptămâna și luna.
- **Programări:**
  - Se pot crea, muta și anula, ca serie întreagă sau doar ocurența curentă.
  - Recurențele sunt săptămânale sau bilunare.
- **Export `.ics`:**
  - Generat pe dispozitiv, pentru intervalul ales (implicit următoarele 3 luni).
  - Titluri strict `Ședință #001`, fără cod, motiv sau notițe.
  - Fișierul conține ore, deci aplicația avertizează înainte de descărcare.

### 10.5 Financiar
- Plata se marchează pe ședință. Tariful implicit vine din dosar.
- Sumar lunar: încasat, restanțe (neplătite), număr de sesiuni pro bono, defalcare pe metodă.
- Export CSV cu separator `;` și UTF-8 cu BOM, pentru Excel în română.
  - Coloane: data, dosar (`#001`), sumă, status, metodă.
  - **Fără** cod de client sau conținut clinic.

### 10.6 Scale
- PHQ-9 (0–27), GAD-7 (0–21), stres 1–10.
- Benzile de severitate standard:
  - PHQ-9: 0–4 / 5–9 / 10–14 / 15–19 / 20–27.
  - GAD-7: 0–4 / 5–9 / 10–14 / 15–21.
- Dacă **PHQ-9 itemul 9 > 0**, rezultatul și dosarul primesc un semnal vizibil pentru terapeut.
- Grafic de evoluție în tabul „Scale & Evoluție”.
- **Textele itemilor** sunt versiunile oficiale românești ale autorilor, copiate exact în [`docs/reference/scale-phq9-gad7-ro.md`](../../reference/scale-phq9-gad7-ro.md).
  - Singurele modificări permise: normalizarea ş/ţ → ș/ț și corectura dublurii tipografice din GAD-7 itemul 5.
  - Sub fiecare formular se afișează mențiunea de autor și licență din sursă.
  - PHQ-9 include opțional întrebarea de dificultate, care nu intră în scor.
- **Stres 1–10:** o singură întrebare, „Cât de stresat(ă) te-ai simțit în ultima săptămână?”, fără benzi de severitate.
- **Completare:** terapeutul bifează răspunsurile în aplicație (de exemplu citindu-le împreună cu clientul). Nu există link de completat de către client, pentru că clientul nu are cont.

### 10.7 Supervizare
- Ședințele și dosarele se pot marca „Pentru supervizare”.
- **Rezumatul de caz (PDF):**
  - Cuprinde: codul, numărul dosarului, statusul, vârsta, data începerii, frecvența, motivul, planul terapeutic, ultimele N protocoale (N ales, implicit 5, cu prioritate cele marcate) și evoluția scalelor.
  - Fără nume și fără date de plată.

### 10.8 Rapoarte (= „Dashboard”-ul din spec, tabul „Rapoarte” din navigație)
- **Indicatori:** dosare pe status, ședințe în luna curentă, rata de anulare și de neprezentare (ultimele 90 de zile), programări în următoarele 7 zile.
- **Grafice:**
  - „Ședințe pe lună (ultimele 12 luni)”: bare, interactiv, cu tooltip.
  - Distribuția veniturilor: pe lună și pe metodă.

### 10.9 Setări
- **Profil și preferințe:** profil, logo, auto-blocare, temă.
- **Securitate:**
  - schimbare PIN;
  - schimbare parolă (cu parola curentă);
  - 2FA: reconfigurare pe telefon nou, regenerare coduri de rezervă, cererea „Am pierdut 2FA” (nu există dezactivare);
  - regenerare cod de recuperare;
  - sesiuni active, cu revocare;
  - jurnal de audit (ultimele 50 de evenimente).
- **Backup:**
  - Export: fișier `.json` cu toate entitățile și documentele, criptat cu o **parolă de backup** cerută la export (Argon2id + AES-GCM). Formatul e versionat: `{format:"terafolio-backup", v:1, kdf, salt, iv, ct}`.
  - Import cu două moduri: „Înlocuiește tot” și „Adaugă doar ce lipsește”. Un fișier invalid sau o parolă greșită nu ating datele curente.
  - Banner când ultimul backup e mai vechi de 30 de zile.
- **Ștergerea contului:**
  - Cere parola și tastarea exactă a cuvântului `ȘTERG` (acceptă și „STERG”, fără diacritice, ignorând majusculele).
  - Șterge imediat toate rândurile contului (cascade), datele locale de pe dispozitiv și cookie-ul.
  - Backup-urile DB ale operatorului expiră în 30 de zile; pagina „Ce vede serverul” spune asta.

## 11. API — suprafața

Toate rutele sunt sub `/api`, cu validare Zod pe intrare și ieșire. Schemele sunt partajate cu clientul prin `packages/shared`.

| Zonă | Rute |
|---|---|
| Autentificare | `prelogin`, `register`, `verify-email`, `login`, `logout`, `sessions` (list/revoke) |
| 2FA | `setup`, `confirm` (în onboarding și la reconfigurare), `backup-codes/regenerate`, `lost/request`, `lost/cancel` |
| Parolă și recuperare | `password/change`; `recovery/request`, `/start`, `/complete`; `device-reset/request`, `/complete`; `recovery-code/rotate` |
| Sincronizare și fișiere | `sync` (GET/POST), `sync/events` (SSE); `blobs/:id` (PUT/GET/DELETE) |
| Contoare | `counters/protocol/next`, `/release` |
| Cont | `audit` (GET); `account` (DELETE) |
| Operare | `healthz` |

**Limitarea cererilor:**
- Autentificare: per IP și per email. 5 login-uri eșuate în 15 minute duc la o întârziere progresivă.
- Recuperare și email: 3 pe oră per cont.
- Sincronizare: limite generoase.

**Emailuri** (cod de verificare, kitul de recuperare cu R, cod de resetare, „parola a fost schimbată”, „autentificare de pe un dispozitiv nou”):
- Sunt în română și nu conțin date clinice.
- Emailurile **nu conțin linkuri de acțiune**, doar coduri de tastat în aplicație (§5.4). Excepție: un link simplu spre aplicație, fără token.

## 12. Structura proiectului

```
/ (pnpm workspaces, TypeScript strict)
├── apps/web       Vite + React + TS, Tailwind, React Aria Components, Dexie, Zustand,
│                  vite-plugin-pwa, hash-wasm (Argon2id), @react-pdf/renderer (încărcat leneș)
├── apps/api       Node 22 LTS + Hono, Drizzle + PostgreSQL 17, Zod, @node-rs/argon2, otpauth,
│                  nodemailer; servește și build-ul din apps/web
├── packages/shared  scheme Zod ale API-ului, tipuri de domeniu, formatul plicurilor criptate
├── docker-compose.yml       dev: postgres, api, mailpit
├── docker-compose.prod.yml  prod: postgres, api, caddy (TLS automat, antete de securitate)
└── docs/          design, planuri, SECURITY-CHECKLIST.md, README de rulare
```

Versiunile exacte și API-urile bibliotecilor se verifică în documentația curentă (Context7) la implementare.

## 13. Securitate — antete și producție

- **CSP:** `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`.
  - `'wasm-unsafe-eval'` e necesar pentru Argon2 în WASM.
  - Dacă o bibliotecă cere mai mult, se schimbă biblioteca, nu se slăbește CSP-ul.
  - Testele E2E rulează pe build-ul de producție cu CSP activ și **eșuează la orice încălcare de CSP**.
- **Alte antete:**
  - HSTS (cu preload, după validare).
  - `Referrer-Policy: no-referrer`.
  - `X-Content-Type-Options: nosniff`.
  - `Permissions-Policy` restrictiv.
  - `Cross-Origin-Opener-Policy: same-origin`.
- **Loguri:** fără corpuri de cerere. Redactare pentru `authKey`, R, token-uri și cookie-uri.
- **Configurare:**
  - Secretele vin doar din variabile de mediu: `APP_ENCRYPTION_KEY`, `SERVER_HMAC_SECRET`, SMTP, DB.
  - Validate la pornire; serverul refuză să pornească fără ele.
- **Livrabil:** `SECURITY-CHECKLIST.md` (HTTPS/TLS, antete, limitare cereri, backup-uri DB criptate și rotite, actualizări de dependențe, rotirea secretelor, test de restaurare).

## 14. Testare

- **Unit (Vitest):**
  - criptare: vectori de test, schimbare PIN/parolă/cod fără recriptarea datelor, AAD respins la mutare;
  - îmbinarea la conflict (HLC, `conflicts[]`);
  - expandarea recurențelor (inclusiv DST);
  - scorurile scalelor;
  - CSV/ICS;
  - numerotarea protocoalelor.
- **Integrare API**, pe PostgreSQL real (Compose de test):
  - autentificare, 2FA, recuperare;
  - izolare între conturi (inclusiv RLS);
  - conflict la `POST /sync`;
  - limitarea cererilor.
- **E2E (Playwright), pe build-ul de producție:**
  - Înregistrare → cod de verificare → 2FA obligatoriu + coduri de rezervă → kit de recuperare → PIN. Login-ul fără TOTP e refuzat.
  - Editare după finalizare → revizie creată → „Versiuni anterioare” → mențiune în PDF.
  - Uitat parola → recuperare cu R → datele intacte.
  - Două contexte de browser: unul offline, editări pe ambele părți, sincronizare → îmbinare și banner de conflict.
  - Flux de protocol: finalizare, salvare și închidere goală, PDF valid cu ≥ 2 pagini la text lung și diacritice corecte.
  - Auto-blocarea golește ecranul.
  - Fără încălcări de CSP.
  - Fără ş/ţ cu sedilă în textele UI (test static).
- **Abordare:** TDD per sarcină. Review de cod și de securitate la finalul fiecărei etape.

## 15. Etape de livrare

Construcția se face pe etape. Fiecare etapă are planul ei și se termină cu aplicația funcțională.

1. **Fundația:**
   - monorepo, Docker Compose dev, CI local (lint, typecheck, teste);
   - **direcția vizuală cu impeccable + ui-ux-pro-max și machete aprobate de utilizator**, tokeni și primitive;
   - shell-ul aplicației (bara de jos / sidebar);
   - criptarea, autentificarea (înregistrare, verificare email, 2FA obligatoriu cu coduri de rezervă și fluxul „Am pierdut 2FA”, login, PIN, auto-blocare, recuperare, resetare de pe dispozitiv);
   - IndexedDB, sincronizarea, PWA offline.
2. **Biblioteca, dosarul și protocolul:** raft și listă, hub-ul de dosar (Date generale, Ședințe, Plan), protocolul ACCPI cu Mod Focus, PDF și printare, command palette.
3. **Calendarul și financiarul:** programări cu recurențe și prezență, tabul Programări, export `.ics`; plăți, sumar lunar, CSV.
4. **Scalele, supervizarea, documentele și rapoartele.**
5. **Setări complete:** backup export/import și banner, regenerare cod, audit, ștergere cont; întărire (antete, limite, `SECURITY-CHECKLIST.md`), `docker-compose.prod.yml` cu Caddy, README.

## 16. Lăsat constructorului

- Biblioteca exactă pentru command palette (React Aria Autocomplete sau `cmdk`), dacă respectă CSP-ul și a11y.
- Structura internă a componentelor și a store-ului; formularea toast-urilor secundare.
- Numele exacte ale rutelor și formele JSON, în limitele §11.
- Valorile exacte de rate limiting, în limitele §11.
- Fontul încorporat în PDF: ales în procesul de design, cu condiția să suporte ș/ț cu virgulă.

## 17. Decizii luate de asistent (de verificat de utilizator)

**Din conversație:** utilizatorul nu a obiectat la ele.
- Mai mulți terapeuți, înregistrare deschisă, fără plăți și fără dosare partajate.
- `.ics` și CSV generate pe dispozitiv, fără feed pe server.
- Docker Compose pe server închiriat în UE, SMTP configurabil.
- Culorile protocolului ACCPI și ale statusurilor rămân fixe; restul e design nou.

**Din verificarea făcută de reviewer:**
1. **Mărime și abuz** (§1): mărime estimată de zeci până la câteva sute de terapeuți; cotă de 250 MB per cont; fără upload înainte de verificare; cont neverificat șters după 7 zile.
2. **Coduri de 8 cifre în loc de linkuri în emailuri** (§5.4), din cauza PWA-ului pe iOS.
3. **R se trimite doar după verificarea emailului** (§5.4), ca să nu plece la o adresă greșită.
4. **`dekProof`** (§5.1, §5.4): recuperarea și resetarea cer dovada că clientul deține DEK, ca nimeni să nu poată bloca proprietarul afară cu plicuri false.
5. **Numerele de dosar** folosesc un contor pe server, ca protocoalele (§6.4). Serverul află astfel câte dosare s-au creat (§5.6).
6. **Documentele** se descarcă la cerere, cu cache local și opțiunea „Disponibil offline” (§7).
7. **Ștergerea dosarului** șterge tot, inclusiv plățile; „Încheiat” e calea normală de închidere a unui caz (§10.2).
8. **„Dashboard” = ecranul Rapoarte** (§10.8).

**După răspunsurile utilizatorului** (2FA obligatoriu, varianta b pentru protocoale, „caută textele oficiale”):

9. **„Am pierdut 2FA și toate codurile de rezervă”** (§5.3): așteptare de 7 zile, cu notificări pe email și banner de anulare pe dispozitivele autentificate.
10. **Textele PHQ-9/GAD-7** (§10.6): versiunile oficiale ale autorilor, cu doar două modificări:
    - normalizarea ş/ţ → ș/ț;
    - corectura dublurii tipografice „v-a fost-a fost” din GAD-7 itemul 5.
11. **Stresul 1–10** e o singură întrebare (§10.6). Scalele le completează terapeutul în aplicație.
12. **Reviziile** (§10.3): cel mult o revizie per deschidere a protocolului, nu per tastă. Nu se pot șterge individual.

## 18. Decizii ale utilizatorului (rezumat)

- Pornim de la zero: niciun import din v1.
- Design nou cu impeccable + ui-ux-pro-max.
- Recuperare prin email, **varianta 2**: cod de recuperare pe email și PDF; serverul nu stochează nimic care decriptează datele.
- Arhitectura **A**: Vite + React + TS PWA, API Hono, PostgreSQL/Drizzle.
- **2FA obligatoriu.**
- Protocol finalizat: **editabil, cu mențiunea „Modificat după finalizare” și versiuni anterioare păstrate.**
- PHQ-9/GAD-7: **traducerile oficiale**, căutate de asistent.
