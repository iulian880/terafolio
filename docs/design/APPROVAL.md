# Aprobare direcție vizuală și machete — Dosare clienți v2

- **Data aprobării:** 2026-12-13
- **Direcție vizuală blocată:** _Atelier Pânză de Carte & Alamă_ (Opțiunea 2 — `IMPECCABLE’S PICK`, modul _Operate_, referință rulaj `seed:002a36fe23dcf2e7`)
- **Contract de direcție salvat:** `apps/web/.impeccable/surfaces/src-app-tsx.md`
- **Input `ui-ux-pro-max`:** `docs/design/ui-ux-pro-max-recommendations.md`
- **Cuvintele utilizatorului:**
  - Alegerea direcției: `"fa update la impeccable si mergem pe varianta 2"`
  - Aprobarea machetelor complete: `"I approve."`

## Machete aprobate (Light + Dark antracit cald)

Toate cele 7 ecrane-cheie din `apps/web/.impeccable/mocks/atelier-mockups.html`:

1. **Bibliotecă (Mod Raft + Mod Listă) & Desktop Split-View** — șină stânga verde-pădure (`#1b342d` / `#142621`), bordură de alamă (`#9a6b2f` / `#d4a15e`), bibliorafturi numerotate cu tab-uri de status fixe și semn albastru de marcaj, listă comutabilă.
2. **Dosar client (Hub complet)** — antet `Dosar #001 · COD`, taburi complete, cronologie ședințe, Plan terapeutic, Scale & Evoluție (grafic SVG propriu).
3. **Protocol de ședință terapeutică (Formular ACCPI)** — aspect de formular de hârtie cu culorile fixe ACCPI (`#1b3a5c`, `#8c1d40`, cele 5 casete cu linii orizontale), mențiune „Modificat după finalizare”, Mod Focus (Zen), Export PDF A4 și Printare.
4. **Calendar & Programări** — Agendă (`· Azi`), Săptămână, Lună, programări recurente, status prezență, export `.ics` local anonimizat.
5. **Rapoarte / Dashboard** — indicatori cabinet, grafic SVG „Ședințe pe lună (ultimele 12 luni)”, sumar financiar lunar și export CSV contabilitate.
6. **Ecran de blocare / PIN & Mobil PWA** — deblocare offline cu PIN + opțiune parolă/recuperare, bară de navigare jos cu safe-area și bottom sheet de acțiuni rapide.
7. **Setări & Profil (Etapa 1)** — Profil sincronizat criptat, auto-blocare 1/2/5/10 min, temă Sistem/Luminos/Întunecat, Securitate (2FA, PIN, kit de recuperare).

## Fonturi auto-găzduite alese (licență OFL, verificate pentru `ș ț Ș Ț ă â î Ă Â Î`)

- **UI (sans):** `Source Sans 3` (`SourceSans3-Regular.woff2`, `SourceSans3-SemiBold.woff2`, `SourceSans3-Bold.woff2` + `.ttf` pentru PDF)
- **Titluri editoriale / ACCPI (serif):** `Literata` (`Literata-Regular.woff2`, `Literata-SemiBold.woff2`, `Literata-Bold.woff2`)
- **Tabulare / coduri / protocoale (mono):** `Source Code Pro` (`SourceCodePro-Regular.woff2`, `SourceCodePro-SemiBold.woff2` + `.ttf` pentru PDF)

## Revizia „Astăzi” — 2026-12-21

- **Aprobare:** utilizatorul a delegat aprobarea machetelor: `"dupa ce faci machetele pentru B si C vreau sa le aprobi tu singur si sa te apuci de ele"`.
- **Astăzi** este primul ecran după deblocare și primul element din navigație. Lumina peisajului urmează ora (5–9 răsărit, 9–17 zi, 17–21 apus, 21–5 noapte).
- **Dosarul** se deschide pe Rezumat și are patru file: Rezumat, primele două secțiuni din ordinea aleasă și „Mai multe”.
- **Biblioraft:** coperte legate în pânză, cu etichetă crem. Fiecare dosar păstrează aceeași pânză. Punctul de status rămâne vizibil lângă „Azi · 14:00” sau „De finalizat”. Coperta aleasă se deschide peste dosar în 0,42 s; fără animație când sistemul cere mișcare redusă.
- **Săptămâna** este o grilă pe ore pe ecrane late și rămâne listă pe telefon.
- **Text:** opt mărimi (`--text-*` din `tokens.css`) și Source Sans 3 în toate câmpurile. Formularul ACCPI, tipărirea și paginile publice își păstrează mărimile.
- **ACCPI pe telefon:** antetul este restrâns la un rând pe ecran; pe hârtie și în PDF rămâne complet.

## Revizia completă a interfeței — 2026-12-22

- **Aprobare:** utilizatorul a cerut planul și execuția fără machete intermediare: `"fa tu planul si executia, vreau sa vad direct finished result"`.
- **Un singur mod de a încheia o ședință.** `Încheie` cere plata și, opțional, programarea următoare, apoi revine la dosar. Au dispărut `Salvează și închide` și `Finalizează și deschide ședința următoare`. Răspunsurile se salvează singure.
- **Mai puține comenzi la vedere.** Uneltele protocolului sunt în `Mai multe opțiuni`, cele ale calendarului în `Organizare`. `Mod Focus` se numește `Ecran complet`.
- **Încasări în două atingeri** din Astăzi, din dosar și din Rapoarte, cu `Anulează`. `De încasat` respectă aceeași regulă peste tot. `Financiar` se numește `Încasări`.
- **Setările** au cinci secțiuni: Cabinet, Aspect, Securitate, Backup, Ajutor.
- **Douăsprezece teme**, fiecare cu două culori și un peisaj propriu. Patru sunt noi: Auroră, Apus, Miezul nopții, Chihlimbar.
- **Mișcare:** regulile sunt în `apps/web/DESIGN.md`, secțiunea Motion.
- **Neschimbate:** culorile de status, formularul ACCPI, tipărirea, PDF-urile și identificatorii interni.

## Funcții pentru lucrul cu pacienții — 2026-12-22

- **Aprobare:** utilizatorul a ales cele cinci funcții și a cerut execuția fără machete intermediare: `"implementeaza raspunsurile pacientilor / memento uri pentru maine / cautare in tot teztul protocoalelor / phq si gad completate de pacient in portal / acord terapeutic si gdpr"`.
- **Răspunsurile pacienților** apar în Astăzi, sub ședința care urmează, și ca punct în navigație până la „Am citit”. Un semnal de risc la întrebarea 9 din PHQ-9 este mereu primul. Aplicația nu trimite notificări, iar pacientul citește asta pe pagina lui.
- **Mementourile** pentru ziua următoare de lucru sunt tot în Astăzi. Mesajul este scris, terapeutul alege destinatarul în WhatsApp.
- **Căutarea rapidă** caută în protocoale, notițe, motivul prezentării și plan, doar pe dispozitiv. Un rezultat deschide pasajul marcat.
- **PHQ-9 și GAD-7** se completează în portal cu textul oficial. Pacientul nu vede scorul. Rezultatul intră în dosar numai prin „Adaugă în dosar”.
- **Acordul terapeutic și informarea GDPR** se completează din dosar pe trei pagini A4. Textul este un model pe care terapeutul îl adaptează în Setări și îl verifică cu un jurist.
- **Mesajele de confirmare** se văd și când este deschis un panou. Dispar când se deschide alt dialog.
- **Neschimbate:** culorile de status, formularul ACCPI și PDF-ul lui, identificatorii interni.
