# Revizia interfeței Terafolio

16 decembrie 2026 · BETA · date fictive

## Biblioteca

Fotografia furnizată a ghidat proporțiile raftului, copertele, filele, lumina și semnul albastru. Raftul folosește SVG-uri locale pentru decor. Fiecare dosar este un link cu text selectabil și stare accesibilă. Nu există clienți demonstrativi în datele aplicației.

- Pe desktop, biblioteca folosește tot spațiul până deschizi un dosar. Atunci apar două panouri cu derulare independentă. Pe telefon, dosarul ocupă ecranul. La revenire, focalizarea se întoarce la dosarul deschis.
- Lățimea panoului determină numărul de dosare de pe un raft. Pe un ecran lat încap patru, pe un telefon obișnuit încap două. În spațiile foarte înguste rămâne unul.
- Panglica indică un dosar marcat. Conturul luminos indică dosarul deschis sau focalizat de la tastatură. Ordinea rămâne cea din listă, cu dosarele marcate primele, apoi grupare după status și număr.
- Butonul „Client nou” stă deasupra raftului pentru a lăsa liber ultimul dosar. Poți căuta după motivul prezentării fără ca acesta să fie afișat pe copertă. Confirmările de creare și ștergere omit identificatorii.

Am folosit recomandările UI UX Pro Max pentru dimensiunile comenzilor, navigarea de la tastatură și mișcarea redusă. Am verificat compoziția și consistența cu Impeccable. [Fluxul mobil SimplePractice](https://support.simplepractice.com/hc/en-us/articles/42049612459021-Adding-and-managing-clients-on-iPhone-iPad) a fost reperul pentru căutare și creare din lista de clienți. [Modul de confidențialitate Jane](https://jane.app/guide/how-to-access-the-practitioner-dashboard) a orientat decizia de a reduce textul clinic vizibil în spațiile comune.

## Verificări și corecții

| Zonă                               | Ce am verificat sau corectat                                                                                                  |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Acces și recuperare                | Linkuri mai ușor de apăsat, codul de opt cifre pe două rânduri pe telefon, comenzi pentru parolă și PIN mai mari              |
| Navigare                           | Acces la blocare pe paginile lungi, spațiu rezervat pentru bara de jos, revenirea la căutare după resetarea filtrelor         |
| Dosar și protocol                  | File adaptate panoului, acțiuni separate pentru marcaj și ștergere, verificarea modului Focus și a exportului PDF             |
| Calendar și financiar              | Zilele lunii rămân accesibile pe ecrane înguste, legăturile din registrul financiar au cel puțin 44 px înălțime               |
| Scale, documente și supervizare    | Grafic mai lat pe telefoane mici, spațiu pentru focalizarea punctelor de la margine, verificarea dialogurilor și a exportului |
| Rapoarte și mesaje                 | O singură confirmare simplă de succes la un moment dat. Avertismentele și mesajele cu acțiuni se păstrează                    |
| Setări și backup                   | Cele patru secțiuni rămân pe un rând pe mobil. Mesajul de backup ocupă mai puțin spațiu                                       |
| Pagini publice și documente legale | Navigare, cuprins, acceptarea documentelor și revenirea la autentificare                                                      |

Impeccable a semnalat patru accente pe margini și abateri de la paleta, razele și dimensiunile tipografice documentate. Am păstrat marcajul de selecție din listă, diferențierea casetelor ACCPI și accentele existente pe ecranul de blocare și în rapoarte. Culorile lemnului, ale hârtiei și ale luminii de selecție sunt locale raftului.

## Rezultatele verificărilor

- Înainte de modificări, 142 dintre cele 272 de stări verificate aveau cel puțin o comandă sub pragul de dimensiune stabilit pentru proiect. Verificarea automată axe nu semnalase încălcări în acele stări.
- După corecții, cele 56 de scenarii vizuale au trecut. În cele 512 capturi măsurate nu au apărut depășiri orizontale ale paginii, comenzi măsurate sub prag sau încălcări detectate de axe. Am verificat vizual capturi reprezentative, inclusiv raftul cu 16 dosare și selecția ultimului dosar.
- Au trecut toate cele 56 de teste funcționale Playwright pentru mobil și desktop, inclusiv lucrul offline, sincronizarea între dispozitive, exporturile și restaurarea din backup.
- Au trecut cele 759 de teste din `pnpm verify`, verificarea tipurilor, ESLint, controlul diacriticelor și verificarea celor 11 fișiere de font. Buildul păstrează avertismentul Vite privind dimensiunea pachetului principal și a pachetului de fonturi PDF.

## Reproducerea verificărilor

Din rădăcina proiectului, cu dependențele instalate și configurația locală de test, rulează pe rând în PowerShell.

```powershell
pnpm verify
pnpm build
pnpm -F @terafolio/e2e exec playwright test
$env:TERAFOLIO_AUDIT = '1'
$env:TERAFOLIO_EXTENDED = '1'
pnpm -F @terafolio/e2e exec playwright test -c capture.config.ts --workers=3
```

Capturile și rapoartele JSON se generează local în `apps/web/.impeccable/review/`. Folosește numai date sintetice. Scenariile de recuperare și configurare pot afișa coduri de test în capturi. La patru și la șapte procese paralele, unele cereri de autentificare au primit răspunsul HTTP 429. Rularea cu trei procese a trecut cu limitele serverului neschimbate.

Auditul folosește Chromium la 390 și 1440 px în ambele teme, plus 320, 768 și 1024 px în tema luminoasă. Verifică regulile automate axe pentru WCAG A și AA, lățimea documentului și dimensiunea comenzilor măsurate. Pragul de proiect este de 44 px pentru comenzile obișnuite și 24 px pentru punctele din grafice. Aceeași stare poate fi măsurată în mai multe configurații.

Simularea în browser nu acoperă Safari pe un iPhone fizic, toate combinațiile de cititoare de ecran sau toate volumele posibile de date. Rezultatele automate nu reprezintă o certificare de accesibilitate.
