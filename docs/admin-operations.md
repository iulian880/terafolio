# Administrare și monitorizare Terafolio

Aplică migrările bazei de date în ordine, inclusiv `0017_site_experiments`. Pentru [activarea panoului](statistici.md) și [confirmarea suplimentară la acces](admin-security.md) folosește un singur cont verificat. Conturile obișnuite pot vota, dar nu pot modifica opțiunile panoului.

## Cum se citesc indicatorii

Deschide **Setări → Profil → Statistici Terafolio**. Zilele calendaristice se calculează în fusul Europe/Bucharest.

- **Active azi, 7 zile și 30 de zile** arată câte conturi distincte au avut aplicația vizibilă în fiecare interval, inclusiv astăzi. Raportul DAU/MAU împarte primul număr la ultimul. O sesiune de sincronizare în fundal poate apărea la conexiuni fără să mărească acești indicatori.
- **Utilizare** arată câte conturi confirmate au început să folosească aplicația în primele șapte zile. Abandonul este o estimare. Lucrul offline și raportarea dezactivată pot explica absența activității. Retenția măsoară revenirea exact în zilele 1, 7 și 30 după prima utilizare observată. Rezumatul selectează zilele de revenire încheiate în intervalul ales. Tabelul cohortelor grupează după data primei utilizări din interval. O liniuță arată că lipsesc zile încheiate eligibile.
- **Trasee** folosește secvențe de 2–6 tipuri de ecrane. Un pas final fără destinație cunoscută se raportează separat. La calculul ponderii unei funcții, o secvență o poate include o singură dată. Popularitatea numără toate aparițiile. Aceeași persoană poate genera mai multe secvențe.
- **Versiuni** compară erorile locale pe versiunea aplicației cu erorile 5xx pe versiunea serverului. O aplicație instalată poate rămâne temporar la o versiune anterioară. Categoriile de dispozitive sunt aproximative. Browserul trimite cel mult trei semnale din fiecare categorie de eroare la o pornire, fără mesaj, adresă, identificator sau conținut. Nu există un istoric al erorilor pe utilizator.
- **Stocare** arată volumul criptat contorizat pe conturile disponibile, dimensiunea întregii baze și numărul conturilor aflate la cel puțin 80% din limita de încărcare. Estimarea în RON multiplică dimensiunea întregii baze în GiB cu tariful lunar introdus local. Adaugă separat costurile pentru server, transfer și copii.

## Voturi și opțiuni

În **Feedback**, alege proporția conturilor pentru care se deschide votul din Profil. Salvează opțiunile. Valoarea implicită este 100%, iar 0% oprește votul. Configurarea proprietarului este necesară. Selecția folosește contul existent și secretul HMAC al serverului. Rămâne stabilă între dispozitive și se poate schimba la rotația secretului. În grupuri mici, proporția efectivă poate varia.

Profilul verifică disponibilitatea la deschiderea întrebării. Votul acceptă numai categorii prestabilite. Un cont poate vota o dată la 24 de ore. Panoul prezintă totaluri zilnice. Limitatorul verifică separat intervalul pe cont, fără a înregistra categoria. Semnalele Do Not Track și Global Privacy Control dezactivează votul și raportarea din browser.

Al doilea comutator alege între bare și o linie în graficul administratorului. Dacă alt dispozitiv a salvat între timp, actualizează raportul și verifică alegerile înainte de o nouă salvare.

## La fiecare versiune

1. În `packages/shared/src/analytics.ts`, pune primul în `CLIENT_RELEASES` codul nou în format `AAAALLZZa`. Incrementează litera dacă sunt mai multe versiuni în aceeași zi. Păstrează în listă codurile clienților vechi încă acceptați.
2. Construiește aplicația și serverul din aceeași revizie. După publicare verifică versiunea curentă din panou și compară rata 5xx înainte și după actualizare. Un cod de versiune marchează versiunea declarată în sursă. Data primei apariții depinde de trafic.
3. Pentru verificarea disponibilității rulează pe o gazdă independentă, cu Node.js 26 sau mai nou, `node scripts/monitor-availability.mjs "$env:PUBLIC_ORIGIN"` în PowerShell. Variabila conține originea HTTPS, fără cale, parametri sau credențiale. Local se acceptă și HTTP pe interfața de buclă.

Verificarea citește o singură dată `/api/healthz` și `/bun-venit`, fără să urmeze redirecționări. Verifică tipul și conținutul răspunsurilor, cu maximum 10 secunde și 1 MiB per adresă. Produce JSON cu rezultat, cod HTTP și durată. Codul de ieșire este 0 la succes, 1 la indisponibilitate și 2 la configurare invalidă. În producție serviciul `monitor` folosește `--watch` pentru verificări la cinci minute. Jurnalul se consultă cu `docker compose logs --tail 20 monitor` în aceeași configurație de producție. Dacă se oprește calculatorul care găzduiește serviciile, se oprește și acest monitor. Pentru detectarea acelor întreruperi rulează aceeași verificare de pe o gazdă independentă. Scriptul nu trimite alerte. Un răspuns bun nu confirmă deblocarea seifului sau restaurarea unei copii.

## Test local de încărcare

Din rădăcina proiectului, cu dependențele instalate și portul local 54617 liber, rulează `pnpm -F @terafolio/api exec tsx test/load-local.ts`. Testul folosește PostgreSQL temporar și 300 de conturi fictive cu sesiuni deja create. Verifică 1.502 răspunsuri pentru identificare, prezență, sincronizare cu înregistrări mici și două rapoarte administrative. Ultima linie `LOAD` prezintă timpii mediani și percentilele 95 și 99 în milisecunde. Nu furniza o adresă de producție. Testul apelează direct aplicația în proces și exclude rețeaua, TLS, costul verificării parolelor și documentele mari.

Testele pentru verificarea disponibilității rulează separat prin `node --test scripts/monitor-availability.test.mjs`.
