# Terafolio: pagina de prezentare și noul nume

**Data:** 2026-12-15 · **Stare:** în validare la utilizator
**Pornește de la:** cererea utilizatorului din 2026-12-15 și deciziile din conversație. Deciziile luate de asistent (nu de utilizator) sunt marcate „*(decizia asistentului)*”.

---

## 1. Intenție și de ce

Azi, un psihoterapeut care deschide adresa aplicației pentru prima dată ajunge direct pe ecranul de autentificare. Nu află ce e aplicația, ce îi aduce și de ce ar avea încredere în ea. Utilizatorul vrea, în cuvintele lui, „un ecran frumos, care prezintă site-ul”, astfel încât un psihoterapeut care n-a auzit de aplicație să decidă să-și facă un cont.

Pagina trebuie să transmită:
- **funcțiile** și cum îi ușurează munca;
- **de ce e sigură**: date criptate pe dispozitiv, pe care serverul nu le poate citi;
- **de ce e gratuită acum**: aplicația e în beta;
- un **îndemn clar**: „Creează cont gratuit”.

Utilizatorul vrea ca ecranul să fie „extraordinar”.

În aceeași etapă, aplicația își schimbă numele: **„Dosare clienți” devine „Terafolio”** (terapie + portofoliu). Numele vechi „nu sună bine”, iar numele nou trebuie să placă și să invite la folosire. Utilizatorul l-a ales dintre mai multe propuneri.

## 2. Obiective, non-obiective, anti-obiective

### Obiective
- O pagină de prezentare pe care o vede doar cine **nu a avut niciodată un cont pe acest dispozitiv**.
- Pagina se încarcă separat, ca bucată proprie de cod, deci nu îngreunează aplicația pentru utilizatorii existenți.
- Compoziția aleasă de utilizator e **„Raftul cu dosare”** (machetă: `apps/web/.impeccable/mocks/decision/shelf.html`), cu titlul schimbat la cererea lui (§5).
- Numele **Terafolio** apare peste tot unde utilizatorul vede numele aplicației (§7).

### Non-obiective
- Capturi de ecran din aplicație. Utilizatorul le-a exclus explicit.
- Prețul sau planurile de după beta. Utilizatorul: „să nu dăm informația asta momentan”.
- Formular de contact, blog, testimoniale, newsletter.
- O iconiță sau un logo nou. Se schimbă doar textul numelui (§7).
- Pagini de termeni și confidențialitate. Vezi §10, recomandare separată.

### Anti-obiective (ar fi un eșec chiar dacă tehnic merge)
- **Afirmații de securitate neadevărate sau neverificabile**, de exemplu „certificat GDPR”, „100% sigur” sau „aprobat de Colegiul Psihologilor”. Se spune doar ce face codul (§6).
- **Promisiuni despre perioada de după beta.** Nu „gratuit pentru totdeauna”, nici „gratuit pentru cei din beta”.
- **Utilizatorii existenți nu trebuie încetiniți și nici nu trebuie să vadă pagina.** Cine are deja un cont pe dispozitiv ajunge, ca azi, la deblocare sau autentificare.
- O pagină care arată a șablon SaaS generic: gradient mov, carduri cu iconițe în rânduri de câte trei, „Trusted by 10,000+”.

## 3. Constrângeri

- **CSP strict**, ca în restul aplicației: fără `style=` inline, fără `<style>` injectat, fără scripturi inline. CSS-ul paginii e fișier propriu, importat de componenta încărcată separat.
- **Fonturi găzduite local**, cele deja existente: Literata, Source Sans 3, Source Code Pro. Fără Google Fonts.
- **Româna** e scrisă cu ș/ț cu virgulă dedesubt.
- **WCAG 2.2 AA**: ținte de atingere de cel puțin 44px pe mobil, contrast AA, navigare completă din tastatură.
- Mișcarea respectă `prefers-reduced-motion`.
- Sistemul de design din `apps/web/DESIGN.md`, „Atelier Pânză de Carte & Alamă”:
  - un singur buton verde (pine) principal pe ecran;
  - alama doar pentru linkuri și ornamente;
  - fără etichete mici cu majuscule spațiate, fără umbre dure decalate, fără dungi laterale colorate.
- Funcționează în modul luminos și în cel întunecat, pe telefon și pe desktop.
- Nicio dată despre vizitator nu pleacă spre server sau spre terți: fără analytics, fără pixeli, fără fonturi externe.

## 4. Abordări luate în calcul

| Abordare | Pe scurt | Avantaje | Dezavantaje |
|---|---|---|---|
| **A. Ecran în aplicația existentă, încărcat separat** (aleasă) | O rută nouă în aplicația React, încărcată cu `lazy()` | O singură adresă, același stil, fonturi și CSP. Nu adaugă un server nou. Funcționează și ca aplicație instalată. | Pagina depinde de pornirea aplicației, deci apare după o scurtă verificare a sesiunii. |
| B. Site static separat (de exemplu `/` static, aplicația la `/app`) | HTML separat, servit de Caddy | Se încarcă instantaneu și e mai bun pentru motoarele de căutare. | Două baze de cod, stilul trebuie dublat și se schimbă rutarea Caddy și a PWA. |
| C. Prezentare în interiorul ecranului de autentificare | Mai mult text lângă formular | Cel mai puțin de lucru. | Nu convinge, pentru că formularul domină. Nu e ce a cerut utilizatorul. |

**Utilizatorul a ales A.** B ar fi meritat doar dacă motoarele de căutare erau prioritare, iar C nu răspunde cererii.

## 5. Ce vede vizitatorul

### Primul ecran (desktop, după macheta aleasă)

```
┌───────────────────────────────────────────────────────────────────────────┐
│ ▣ Terafolio                                               Am deja cont    │
├──────────────────────────────┬────────────────────────────────────────────┤
│ Tot cabinetul tău,           │ ░ pânză verde ░                           │
│ într-un loc sigur și         │   ┃Programări┃ ┌──────────────┐ ┃Plăți┃…  │
│ accesibil de oriunde.        │   ┃          ┃ │ Protocol ACCPI│          │
│ (a doua parte în verde)      │   ┃          ┃ │ (pagina scoasă│          │
│ Protocolul ACCPI, programări,│   ┃          ┃ │  din dosar)   │          │
│ plăți, scale, supervizare…   │ ══════════ raft de alamă ═══════════════  │
│ [Creează cont gratuit] Vezi cum îți protejează datele                     │
│ Gratuit cât timp aplicația e în beta.                                     │
│ — Criptat pe dispozitivul tău … / Fără nume de clienți … / Construit de … │
└──────────────────────────────┴────────────────────────────────────────────┘
```

- **Titlul**, cerut de utilizator pe pagina de decizie: „Tot cabinetul tău, **într-un loc sigur și accesibil de oriunde.**” A doua parte e în verde (pine), ca în machetă.
- **Butonul principal** e „Creează cont gratuit” și duce la `/inregistrare`. E singurul buton verde de pe ecran.
- **Linkul secundar** „Vezi cum îți protejează datele” coboară la secțiunea de securitate.
- **În antet**, „Am deja cont” duce la `/autentificare`.
- Sub buton scrie „Gratuit cât timp aplicația e în beta.” și nimic altceva despre preț.
- **Raftul este elementul interactiv al paginii.** Fiecare cotor e un buton care scoate dosarul lui de pe raft și arată pagina funcției respective. La încărcare e scos dosarul „Protocol ACCPI”.
  - Dosarele sunt: Protocol ACCPI, Programări, Plăți, Scale clinice, Supervizare, Securitate.
  - Desenul conținutului fiecărui dosar e simbolic, în CSS. Nu sunt capturi de ecran.
  - Accesibilitate: cotoarele se comportă ca un set de file (tablist), cu săgeți din tastatură, sau ca butoane cu `aria-pressed`. Alegerea îi rămâne constructorului, dar trebuie să funcționeze cu cititorul de ecran și din tastatură. *(decizia asistentului)*
  - Mișcarea: dosarul alunecă pe verticală. Fără mișcare dacă vizitatorul a cerut reducerea animațiilor.

### Mai jos (la derulare). Ordinea e *(decizia asistentului)*
1. **Ce îți ușurează.** Câte un paragraf scurt pentru fiecare funcție, legat de dosarul de pe raft:
   - protocolul în 5 casete ACCPI, cu PDF A4;
   - programări cu recurențe și export în calendarul telefonului (.ics);
   - plăți și sumarul lunii, cu CSV pentru contabil;
   - PHQ-9 și GAD-7 cu evoluția scorurilor;
   - rezumatul de supervizare în PDF;
   - funcționează pe telefon și pe calculator, și fără internet după prima autentificare.
2. **Cum îți sunt protejate datele** (ținta linkului „Vezi cum…”). Doar afirmațiile din §6, în cuvinte simple.
3. **De ce e gratuit.** „Terafolio e în beta: îl construim împreună cu primii psihoterapeuți care îl folosesc. Cât timp e în beta, e gratuit.” Fără nimic despre după.
4. **Cine îl face.** O frază: „Construit de Iulian Petcu, dezvoltator, pentru psihoterapeuții din România.” Numele e confirmat de utilizator. Apare și printre garanțiile din primul ecran.
5. **Îndemnul final**: încă o dată „Creează cont gratuit” și „Am deja cont”.

### Pe telefon
Ordinea e: titlu, text, buton, garanțiile scurte. Raftul devine un șir de cotoare orizontale, care se derulează sau încap pe lățime, cu dosarul deschis dedesubt. Fără derulare orizontală a paginii întregi.

## 6. Afirmații despre securitate permise (verificate în cod)

| Afirmație pe pagină | Unde e adevărată |
|---|---|
| Datele se criptează pe dispozitivul tău înainte să ajungă la server (AES-256). | `apps/web/src/crypto/*`: AES-GCM cu cheie de 256 de biți. |
| Serverul păstrează doar date pe care nu le poate citi. | Arhitectura E2EE (PRODUCT.md). Serverul stochează plicuri opace. |
| Dosarele nu au numele clienților, doar cod și număr. | Modelul de date al dosarului (cod + număr). |
| Autentificare în doi pași (2FA) obligatorie. | Fluxul de înregistrare cere TOTP. |
| Poți folosi aplicația și fără internet. | Funcționează offline după prima autentificare pe dispozitiv (deblocare cu PIN). |
| Poți face oricând un backup criptat. | Setări → Backup. |

Orice altă afirmație de securitate se verifică în cod înainte de a ajunge pe pagină. Fără „GDPR” ca certificare.

## 7. Noul nume: Terafolio

**Se schimbă** tot ce vede omul:
- titlul paginii (`index.html`);
- manifestul PWA (`name: 'Terafolio'`, `short_name: 'Terafolio'`);
- eticheta iconiței (`aria-label`);
- `t.app.name` și textele din `apps/web/src/text/ro.ts` care conțin numele (backup, kit de recuperare);
- numele din emailuri (`apps/api/src/mail/templates.ts`);
- emitentul TOTP (`apps/api/src/auth/totp.ts`), adică numele care apare în aplicația de autentificare;
- adresa de expeditor implicită (`apps/api/src/config.ts`);
- antetul PDF-urilor, dacă îl conține;
- README.

> **Înlocuit la 2026-12-24:** și identificatorii de mai jos au primit numele nou, cu datele existente păstrate. Vezi `docs/redenumire-terafolio.md`.

**Nu se schimbă** (identificatori interni, pentru compatibilitate):
- `BACKUP_FORMAT` și `BACKUP_AAD` (`dosare-clienti-backup`). Altfel, backup-urile existente nu s-ar mai putea importa.
- Prefixele `dc-` din CSS și din evenimente, pachetul `@dc/shared`, numele bazei locale de date.
- Numele proiectului Docker și numele depozitului git.
- Documentele istorice din `docs/`, adică planurile și spec-urile vechi.

**Efecte de reținut:**
- Conturile de 2FA deja adăugate în telefon își păstrează eticheta veche („Dosare clienți”). Doar înrolările noi vor arăta „Terafolio”. E acceptabil.
- Pe serverul de producție, `MAIL_FROM` din `dosare-clienti-server/.env` se actualizează manual la „Terafolio <…>”, urmat de repornirea stivei. Folderul serverului își păstrează numele.
- „Dosar” rămâne cuvântul pentru dosarul unui client în interiorul aplicației.

## 8. Când apare pagina (regula de rutare)

Ruta nouă e **`/bun-venit`**. *(decizia asistentului; „/” redirecționează acolo pentru vizitatorii noi)*

Regula din `decideRoute`: pagina de prezentare înlocuiește `/autentificare` doar când **pe acest dispozitiv nu a existat niciodată un cont** **și** serverul răspunde că nu există sesiune (`me === 'unauthorized'`).

**Semnul „aici a fost un cont”** (decizia utilizatorului, 2026-12-15):
- „Ieșire” (`logout()`) și ștergerea contului apelează `wipeLocal()`, care golește toată baza locală, inclusiv `meta.userId`. Deci `userId` singur nu poate spune dacă dispozitivul a avut cont.
- Se păstrează un semn mic în `localStorage`, care nu e golit de `wipeLocal()`. Cheia e `dc-a-avut-cont`, cu valoarea `1`. Nu conține date clinice, email sau identificator.
- Semnul se scrie când un cont se deschide cu succes pe dispozitiv (`openVault`).
- **Ieșirea nu îl șterge**, deci după ieșire dispozitivul merge direct la autentificare.
- **Ștergerea contului îl șterge**, deci dispozitivul redevine „nou”.
- `decideRoute` primește `local.hadAccount = Boolean(userId) || semn`.
- Cine e deja delogat când se lansează schimbarea nu are semnul și vede pagina o singură dată. După ce se autentifică, semnul se scrie. Utilizatorul a acceptat acest lucru.

| Situație | Azi | După |
|---|---|---|
| Dispozitiv nou, online, fără sesiune | `/autentificare` | **`/bun-venit`** |
| Dispozitiv cu cont blocat sau cu sesiunea expirată | `/autentificare` sau `/deblocare` | neschimbat |
| Dispozitiv de pe care s-a apăsat „Ieșire” | `/autentificare` | neschimbat (datorită semnului) |
| Dispozitiv de pe care s-a șters contul | `/autentificare` | **`/bun-venit`** |
| Dispozitiv nou, offline | `/offline-prima-autentificare` | neschimbat *(decizia asistentului: fără internet, îndemnul de înregistrare nu poate funcționa)* |
| Orice sesiune activă | ca azi | neschimbat |

- De pe `/bun-venit` se pot deschide `/autentificare`, `/inregistrare`, `/recuperare` și `/2fa-pierdut`. Garda `AuthGate` le permite, așa cum le permite azi de pe `/autentificare`.
- Pe ecranul de autentificare există mereu un link discret „Ce este Terafolio?” spre `/bun-venit`. *(decizia asistentului)*
- După ce pe dispozitiv a existat un cont, pagina nu mai apare automat, nici după ieșire. Rămâne accesibilă prin link.

**Încărcarea separată:** componenta paginii și CSS-ul ei se încarcă cu `React.lazy`, ca bucată proprie. Codul aplicației nu se încarcă în plus pentru utilizatorii existenți. Pagina intră totuși în cache-ul PWA, ca restul fișierelor statice.

## 9. Testare și verificare

- **Teste unitare pentru `decideRoute`**: tabelul din §8, inclusiv ieșirea (semnul rămâne, deci autentificare), ștergerea contului (semnul dispare, deci prezentare) și „offline nou”.
- **Teste de componentă:**
  - butonul principal duce la `/inregistrare`;
  - „Am deja cont” duce la `/autentificare`;
  - cotoarele raftului schimbă dosarul deschis, din mouse și din tastatură;
  - textul despre beta nu conține promisiuni.
- **E2E (Playwright):**
  - un vizitator nou pe `/` ajunge pe `/bun-venit`, apasă „Creează cont gratuit” și ajunge la înregistrare;
  - după „Ieșire”, dispozitivul ajunge direct la autentificare, nu la pagina de prezentare;
  - pagina se încarcă ca bucată separată, adică fișierul ei JS nu e în pachetul inițial.
- **Captură și audit** la 1440×900 și pe mobil, luminos și întunecat: 0 încălcări axe, fără ținte mici, fără derulare orizontală. Se respectă CSP-ul exact (testul existent `EXACT_CSP`).
- **Redenumirea:** un test verifică `t.app.name === 'Terafolio'` și titlul manifestului. O căutare automată confirmă că „Dosare clienți” nu mai apare în textele vizibile din `apps/web/src`, `apps/api/src` și `index.html`. Excepție: identificatorii din §7.
- La final: `pnpm verify`, `pnpm build`, E2E complet, revizia de design (finish reviewer) față de machetă și revizia finală a ramurii. Apoi merge local în `main`.

## 10. Ce rămâne la latitudinea constructorului
- Textele exacte ale paragrafelor de sub primul ecran, în limitele §5–§6, scurte, calde și fără jargon.
- Desenul simbolic al fiecărui dosar de pe raft.
- Ritmul exact al animației (sub 400 ms, fără efecte de „sărituri”).
- Cum arată raftul în modul întunecat, păstrând pânza verde și alama.

## 11. Recomandare separată (nu intră în această etapă)
O aplicație care păstrează date clinice ar trebui să aibă, înainte de lansarea publică largă, o **notă de confidențialitate** (GDPR, art. 13) și **termeni de utilizare**. Pagina de prezentare e locul firesc pentru linkurile spre ele. Le poate scrie utilizatorul, eventual cu un jurist, într-o etapă separată.
