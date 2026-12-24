# Terafolio v2 — cerința originală a utilizatorului (2026-12-13)

> Copiată fidel din cererea utilizatorului. Deciziile luate ulterior în conversație sunt în
> `2026-12-13-terafolio-v2-design.md`, care **are prioritate** acolo unde diferă. „Dosare clienți” din
> text este numele de atunci al aplicației.

Ești un Senior Full-Stack Architect & Product Designer. Construiește o aplicație web completă, modernă și production-ready, în limba română (cu diacritice corecte), numită **„Dosare clienți”**, dedicată psihoterapeuților (cu suport nativ pentru standardul de documentare ACCPI).

Aplicația trebuie să fie **responsive (Mobile-First PWA + experiență completă de Desktop cu split-view)**, cu o bază de date securizată, sincronizare multi-device și arhitectură **Zero-Knowledge / End-to-End Encrypted (E2EE)** pentru datele clinice.

---

### 1. ARHITECTURĂ TEHNICĂ & SECURITATE (PRIORITATE MAXIMĂ)
* **Stack recomandat:** Next.js (App Router) sau Vite + React + TypeScript, Tailwind CSS, backend API securizat (Node.js/Express sau Next.js API Routes) și bază de date PostgreSQL (cu Prisma/Drizzle ORM).
* **Securitate & Confidențialitate (GDPR / Standard clinic):**
  * **Autentificare:** Email + parolă (Argon2id) + suport 2FA (TOTP) + **PIN rapid de deblocare a sesiunii** (4–12 cifre, blocare 30s după 5 încercări greșite).
  * **Criptare Zero-Knowledge (E2EE):** Datele sensibile (notițe clinice, protocoale de ședință, plan terapeutic, motivul prezentării) se criptează pe client cu **AES-GCM 256** (cheie derivată cu PBKDF2 / Argon2 din cheia de criptare/PIN-ul terapeutului, salt și IV aleatorii la fiecare salvare) înainte de a fi trimise în baza de date. Serverul nu poate citi conținutul clinic.
  * **Anonimizare by design:** Clienții sunt identificați prin coduri/inițiale (max. 4 caractere) și număr de dosar (`#001`), fără a forța stocarea numelor reale.
  * **Auto-lock & Igienă de memorie:** Blocare automată la inactivitate configurabilă (1, 2, 5, 10 min; implicit 2 min), cu ștergerea cheii și a datelor decriptate din RAM/state la blocare. Salvare automată cu debounce (400 ms) și salvare forțată la `visibilitychange`.
  * **Backup & Portabilitate:** Export/Import copie de siguranță criptată (`.json`), cu avertisment în aplicație dacă nu s-a făcut backup de peste 30 de zile.
  * **Offline-First (PWA):** Funcționează și fără internet (IndexedDB criptat local), sincronizând automat cu baza de date la reconectare.

---

### 2. WEB DESIGN INOVATIV & UX
* **Direcție estetică („Tactile Editorial Calm”):** Inspirată din hârtie caldă, lemn natural și instrumente de studio. Paletă rafinată: fundal `#f4f1ec`, text `#1d1b18`, secundar `#6f6a62`, carduri `#ffffff`, accente verde terapeutic `#1f7a5a`, eroare `#c0392b`, plus **Dark Mode** adaptiv (tonuri calde de antracit, nu negru pur).
* **Micro-interacțiuni & Navigație:**
  * Pe mobil: bară de navigare jos (bottom bar) cu iconițe SVG, bottom sheets fluide pentru acțiuni rapide, suport complet pentru iOS safe-area.
  * Pe desktop: sidebar colapsabil + layout master-detail (lista de clienți/ședințe în stânga, dosarul sau protocolul în dreapta).
  * **Command Palette (`Cmd/Ctrl + K`):** Căutare instantanee printre dosare, protocoale, programări și acțiuni rapide („+ Client nou”, „+ Ședință nouă”, „Blochează acum”).
  * **Mod Focus (Zen Mode):** Pentru completarea protocolului de ședință fără distrageri vizuale.
  * Fără `alert()` / `confirm()` native — toate dialogurile, toast-urile și confirmările sunt componente custom accesibile.

---

### 3. FUNCȚIONALITĂȚI DE BAZĂ (CORE)
1. **Biblioteca de clienți (Raft interactiv):**
   * Vizualizare hibridă: **Mod Raft** (bibliorafturi tactile pe raft de lemn, cu tab superior, cod mare, `Dosar #001`, punct colorat de status, semn albastru pentru dosare marcate/pinned) și **Mod Listă/Tabel** (pentru desktop/volum mare).
   * Căutare live (cod, motiv, număr), filtrare după status: *Activ* (`#2e9e4f`), *În pauză* (`#3b82f6`), *Încheiat* (`#8a8a8a`).
   * Header cu statistici rapide: „N dosare • M cu programare azi”.
2. **Dosar client (Hub complet):**
   * Header cu `Dosar #001 · COD`, status, nr. ședințe, butoane *Marchează/Pin* și *Șterge dosarul* (cu confirmare dublă).
   * Taburi: **Date generale** (cod, status, vârstă, data începerii, tarif/ședință, frecvență, motiv, observații), **Ședințe** (cronologie cu insignă *Finalizată/În lucru*, nr. protocol, preview 140 caractere), **Plan terapeutic** (Obiective, Abordare/intervenții, Evoluție, De urmărit), **Programări**, **Scale & Evoluție**, **Documente**.
3. **Protocol de ședință terapeutică (Formular ACCPI):**
   * Aspect de formular de hârtie curat: antet cu logo ACCPI (configurabil/încorporat), titlu „PROTOCOL DE ȘEDINȚĂ TERAPEUTICĂ” (`#1b3a5c`), chenar „PROTOCOL Nr.” (`#8c1d40`, autoincrement global format `0001`), subtitlu cursiv (ședință standard 50 min), grilă 2x2 (Data, Psihoterapeut, ID client, Ședința nr. per client).
   * **5 casete colorate cu textarea auto-expand și linii orizontale:**
     1. *Cum este clientul astăzi?* (`#e8f5f2` / `#0f9aa0`)
     2. *Ce se conturează în această ședință?* (`#f1ecf8` / `#6b3fa0`)
     3. *Ce am lucrat astăzi?* (`#e9f0f8` / `#1f4e79`)
     4. *Ce am făcut ca terapeut?* (`#fff6e6` / `#d9701a`)
     5. *Cu ce rămân după această ședință și ce urmăresc mai departe?* (`#fbeaf0` / `#8c1d40`)
   * Acțiuni: „Finalizează și deschide ședința următoare” (marchează `done` și creează automat următoarea), „Salvează și închide” (dacă e goală și nefinalizată, o șterge și recuperează nr. de protocol), **Export PDF A4 impecabil** (`Protocol-{nr}-{cod}-sed{nr}.pdf` cu paginare automată și Web Share API), **Printare** (`@media print` dedicat).

---

### 4. FUNCȚIONALITĂȚI AVANSATE (PENTRU UN CABINET COMPLET)
4. **Calendar & Programări inteligente:**
   * Vizualizare Agendă (grupată pe zile cu indicator „· Azi”), Săptămână și Lună.
   * Suport pentru **programări recurente** (săptămânal, bilunar) și statusul prezenței (*Confirmată*, *Efectuată*, *Anulată*, *Neprezentare*).
   * Export feed `.ics` (Google/Apple Calendar) cu titluri strict anonimizate (ex. `Ședință #001`).
5. **Evidență financiară simplificată:**
   * Marcarea statusului de plată per ședință (*Plătită*, *Neplătită*, *Pro bono*), metodă (Cash/Card/Transfer), tarif implicit per client.
   * Sumar lunar de încasări și restanțe + export CSV pentru contabilitate (fără date clinice).
6. **Scale clinice & Monitorizare progres:**
   * Formulare rapide integrate pentru scoruri uzuale (ex. PHQ-9, GAD-7, nivel stres 1–10) asociate ședințelor, cu grafic de evoluție în dosarul clientului.
7. **Pregătire Supervizare:**
   * Opțiune de a marca anumite ședințe/cazuri cu tag-ul „Pentru supervizare” și generarea unui **rezumat de caz anonimizat (PDF)** care agregă planul terapeutic și ultimele N protocoale.
8. **Rapoarte & Analytics:**
   * Dashboard vizual: total dosare pe statusuri, ședințe luna curentă, rata de anulare/neprezentare, programări în următoarele 7 zile, grafic interactiv „Ședințe pe lună (ultimele 12 luni)” și distribuția veniturilor.
9. **Setări & Control total:**
   * Configurare profil terapeut, logo cabinet/asociație, timp auto-lock, schimbare PIN/parolă (cu re-criptarea cheii), jurnal de audit (ultimele autentificări), export/import backup, ștergere totală a contului/datelor (cu tastare explicită `ȘTERG`).

---

### 5. LIVRABILE AȘTEPTATE
1. **Schema completă a bazei de date** (PostgreSQL + relații și câmpuri criptate vs. metadate indexabile).
2. **Arhitectura de criptare E2EE** (cum se derivă cheia, cum se schimbă PIN-ul fără a recripta întreaga bază de date folosind DEK + KEK / Key Wrapping).
3. **Structura completă a proiectului și codul funcțional** (frontend + backend + servicii de criptare + generator PDF A4).
4. **Instrucțiuni de rulare locală (Docker Compose)** și checklist de securitate pentru deploy în producție (HTTPS, CSP headers, rate limiting).

Începe prin a prezenta pe scurt arhitectura (inclusiv schema de criptare DEK/KEK și structura DB), apoi generează codul complet, modular și fără placeholder-uri.

---

### Decizii ulterioare ale utilizatorului (din conversație)
- „fa ca parola sau pinul sa poata fi recuperabile in baza email ului utilizatorului”
- „nu importa nimic din v1, start fresh si foloseste cele mai top skills”
- „foloseste ui ux pro max si impeccable pentru un fresh design”
- Recuperare: „mergem cu 2” (cod de recuperare trimis pe email la creare cont; serverul nu păstrează nimic care decriptează datele).
- Arhitectură: „hai cu A” (Vite + React + TS SPA/PWA + API Node/Hono + PostgreSQL/Drizzle).
