# Calendare externe și portalul pacientului

## Activarea Google pentru administrator

1. În [Google Cloud](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com), activează Google Calendar API în proiectul aplicației.
2. În [Google Auth Platform](https://console.cloud.google.com/auth/clients), completează identitatea aplicației, publicul și utilizatorii de test. Permisiunea solicitată este [calendar.app.created](https://developers.google.com/workspace/calendar/api/auth).
3. Creează un client OAuth de tip **Web application**. Adaugă la adresele de redirecționare autorizate originea publică HTTPS urmată de `/calendar/google`, fără bară la final. Trebuie să coincidă exact cu `PUBLIC_ORIGIN` și adresa din browser.
4. Descarcă fișierul JSON al clientului web în `dosare-clienti-server/integrations/google-calendar.json`. Păstrează-l privat. Docker montează directorul doar pentru citire. Serverul recitește fișierul la fiecare conectare. Dacă lipsește ori adresa nu corespunde, Google rămâne indisponibil. Închide și redeschide panoul după configurare.
5. În modul de testare pentru aplicații externe, autorizarea se poate opri după șapte zile. Pentru deschiderea către alți utilizatori, verifică publicul și statutul de publicare în [Google Auth Platform](https://developers.google.com/identity/protocols/oauth2).

Pe Windows cu Docker Desktop și Funnel, rulează `node scripts/configure-google-calendar.mjs` din rădăcina proiectului după ce ai salvat sau ai înlocuit fișierul. Această instalare folosește un volum Docker privat, fără partajarea directorului Windows. Scriptul verifică adresa de redirecționare a serviciului activ înainte de a copia configurația. Redeschide panoul din aplicație după import.

## Conectarea terapeutului

Din **Calendar → Sincronizare**, folosește un singur dispozitiv pentru fiecare conexiune. Începe cu un dosar fictiv și un cod discret. Conectarea pornește sincronizarea programărilor existente.

- **Google**. Alege „Continuă cu Google” și aprobă accesul în fila nouă. Dacă vechiul calendar nu poate fi verificat la reconectare, se poate crea un calendar nou. Verifică exemplarele vechi în Google Calendar.
- **Apple**. Activează autentificarea cu doi factori în contul Apple. În [Cont Apple](https://account.apple.com/), generează o [parolă specifică aplicației](https://support.apple.com/en-us/102654) pentru Terafolio. Introdu în aplicație adresa contului și această parolă dedicată. Folosește un calendar iCloud privat, fără partajare sau invitați.

### Ce se sincronizează

- Calendarul dedicat „Terafolio” afișează, de exemplu, **Ședință · AX7**, ora și durata. Codul este cel din dosar. Numele pacientului și notițele clinice nu sunt incluse. Exportul manual .ics rămâne separat.
- Conexiunea este salvată criptat pe dispozitiv. La sincronizare, serverul intermediază cererile către furnizor, inclusiv autorizarea, ora și codul. Datele acestor cereri sunt prelucrate în memorie. Evenimentele din calendarul extern sunt vizibile persoanelor cu acces la acel calendar.
- Aplicația trebuie să fie online, vizibilă și deblocată. Verificările automate sunt la intervale de circa două minute. Poți folosi și „Sincronizează acum”. Intervalul include azi și următoarele 60 de zile, în fusul Europe/Bucharest. Sunt trimise cel mult 30 de modificări la o trecere. Ședințele recurente sunt sincronizate individual.
- Modifică programările în Terafolio pentru a transmite automat schimbările. Mutările și ștergerile externe ale ședințelor sincronizate necesită decizia terapeutului. Evenimentele adăugate direct în calendarul dedicat pot rezerva intervale în „Ore libere”. Nu se importă dosare sau pacienți din titluri.
- Deconectarea oprește sincronizarea de pe dispozitiv și păstrează evenimentele existente. Revocă parola dedicată și în contul Apple. Revocarea accesului Google poate afecta și alte dispozitive. Pentru a evita dublurile se păstrează local, criptat, legăturile cu evenimentele.
- Dacă accesul expiră, deconectează și reconectează furnizorul. Dacă programările sunt gestionate de alt dispozitiv, folosește dispozitivul inițial. După schimbarea dispozitivului verifică separat agenda veche înainte de a porni o conexiune nouă.

## Portalul pacientului

1. În dosarul deja sincronizat, deschide **Mai multe → Portal pacient**. Alege până la 12 programări din următoarele 90 de zile, o fișă de lucru, chestionarele potrivite cazului (PHQ-9, GAD-7, WHO-5, CORE-10, YP-CORE), ore libere pe care le poate cere și/sau un mesaj. Verifică textul fișei înainte de publicare.
2. Alege 7, 30 sau 90 de zile și apasă „Creează invitația”. Trimite linkul numai pacientului, iar codul de acces de opt cifre pe alt canal. Oricine deține ambele elemente poate deschide invitația. Codul de acces este distinct de codul pacientului din calendar.
3. Pacientul deschide linkul și introduce codul. Poate confirma, solicita o altă dată sau anularea, completa fișa și chestionarele și trimite un mesaj. Portalul se blochează după cinci minute de inactivitate. Răspunsurile netrimise se pierd la închidere. După o reîncărcare completă se folosește din nou linkul original.
4. Răspunsul apare singur în **Astăzi**, la „Răspunsuri de la pacienți”, iar în meniu rămâne un punct până apeși „Am citit”. Aplicația verifică la fiecare sincronizare cât timp este deschisă și deblocată. Din răspuns poți aplica o cerere în calendar și poți adăuga chestionarul în dosar. Publică din nou conținutul pe care vrei să îl vadă pacientul după schimbări. Nu se trimit e-mailuri, SMS-uri sau notificări.
5. Păstrează în dosar informațiile de care ai nevoie ulterior. Un răspuns nou îl înlocuiește pe cel anterior. La retragerea accesului se șterg conținutul portalului și răspunsul. La expirare, accesul este refuzat, iar înregistrarea este eliminată prin curățarea periodică. Pentru schimbarea linkului sau a codului retrage invitația și creează una nouă.

Serverul păstrează conținutul publicat și răspunsul criptate separat de dosar. Accesul pacientului nu oferă acces la seiful terapeutului. Linkul include un secret în fragmentul de după `#`, șters din bara de adrese la deschidere. Nu copia invitațiile sau codurile în jurnale ori solicitări de suport.

Înainte să introducă codul, pacientul citește că răspunsurile se criptează pe dispozitivul lui și că le pot citi terapeutul și cine are atât linkul, cât și codul. Un link deschide, într-o filă nouă, secțiunea pentru pacienți din Politica de confidențialitate. Tu rămâi operatorul datelor: spune-i dinainte că folosești portalul, de exemplu prin acordul terapeutic.

### Cererea de programare

- Bifează **Pacientul poate cere o programare** și alege până la 12 ore libere din calendar. Aplicația arată doar orele din programul tău, cu pauza setată, care nu se suprapun cu alte ședințe sau cu calendarul conectat.
- Pacientul vede doar orele alese de tine și cere una. **Nimic nu se rezervă automat**, iar pagina îi spune asta. Aceeași oră poate fi propusă mai multor pacienți.
- Cererea apare în Astăzi. **Adaugă în calendar** verifică din nou ora: dacă s-a ocupat între timp, nu se programează nimic. Dacă pacientul cere altă dată pentru o ședință existentă și alege o oră, poți muta ședința acolo.
- După ce o adaugi, apasă **Actualizează conținutul** și publică. Pacientul vede atunci ședința confirmată, iar orele propuse dispar.
- Orele propuse și cererea sunt criptate ca restul portalului. Serverul nu le poate citi.

### Chestionarele în portal

- Pacientul vede textul din sursele oficiale ([PHQ-9 și GAD-7](reference/scale-phq9-gad7-ro.md), [WHO-5, CORE-10 și YP-CORE](reference/scale-who5-core-ro.md)). Lângă fiecare scală, terapeutul citește pentru ce cazuri este potrivită. Poate trimite un chestionar doar dacă a răspuns la toate întrebările lui. Nu vede scorul.
- Scorul se calculează pe dispozitivul terapeutului. În dosar ajunge numai când terapeutul apasă „Adaugă în dosar”, cu data la care a răspuns pacientul și mențiunea „Completat în portal”. Același răspuns adăugat de pe două dispozitive rămâne o singură evaluare.
- **Nimeni nu este alertat pe loc.** Pacientul citește pe pagină că terapeutul vede răspunsurile când deschide aplicația, nu imediat, și că într-un pericol sună la 112. Dacă la întrebarea despre moarte, suicid sau auto-vătămare (9 la PHQ-9, 6 la CORE-10, 4 la YP-CORE) alege orice în afară de „deloc”, vede imediat unde poate cere ajutor, înainte să trimită.
- La terapeut, un asemenea răspuns apare primul în Astăzi, cu „Semnal de risc la întrebarea 9 din PHQ-9”, de exemplu. Stabilește din timp cu pacientul ce face într-o criză. Pentru un pacient cu risc cunoscut, completați chestionarul împreună, în ședință.
- YP-CORE este pentru adolescenți. Stabilește dinainte cu părintele sau cu tutorele folosirea portalului.

### Întreținere

- **Numerele de ajutor** sunt în `apps/web/src/features/portal/questionnaires.ts` (`helpLines`): 112, depreHUB și TelVerde Antisuicid, iar la YP-CORE și Telefonul Copilului. Numerele și programul au fost verificate pe 22.12.2026 pe [antisuicid.ro](https://www.antisuicid.ro/) și [deprehub.ro](https://deprehub.ro/), iar pe 23.12.2026 pe [telefonulcopilului.ro](https://www.telefonulcopilului.ro/). Verifică-le din nou cel puțin de două ori pe an și actualizează data din comentariu.
- **Versiunile aplicației.** Pacientul primește mereu ultima versiune. Un dispozitiv al terapeutului rămas pe o versiune mai veche nu poate deschide o pagină care conține chestionare sau ore propuse adăugate între timp. Închide și redeschide aplicația pe acel dispozitiv ca să se actualizeze.
- **`SERVER_HMAC_SECRET`.** După rotirea lui, invitațiile existente nu se mai deschid. Terapeutul le retrage și creează altele.
