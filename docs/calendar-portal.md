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

1. În dosarul deja sincronizat, deschide **Portal pacient**. Alege până la 12 programări din următoarele 90 de zile, o fișă de lucru și/sau un mesaj. Verifică textul fișei înainte de publicare.
2. Alege 7, 30 sau 90 de zile și apasă „Creează invitația”. Trimite linkul numai pacientului, iar codul de acces de opt cifre pe alt canal. Oricine deține ambele elemente poate deschide invitația. Codul de acces este distinct de codul pacientului din calendar.
3. Pacientul deschide linkul și introduce codul. Poate confirma, solicita o altă dată sau anularea, completa fișa și trimite un mesaj. Portalul se blochează după cinci minute de inactivitate. Răspunsurile netrimise se pierd la închidere. După o reîncărcare completă se folosește din nou linkul original.
4. În dosar, apasă „Reîncarcă” pentru a vedea ultimul răspuns. Verifică cererile și aplică decizia în calendar. Publică din nou conținutul pe care vrei să îl vadă pacientul după schimbări. Nu se trimit automat e-mailuri sau notificări.
5. Păstrează în dosar informațiile de care ai nevoie ulterior. La retragerea accesului se șterg conținutul portalului și răspunsul. La expirare, accesul este refuzat, iar înregistrarea este eliminată prin curățarea periodică. Pentru schimbarea linkului sau a codului retrage invitația și creează una nouă.

Serverul păstrează conținutul publicat și răspunsul criptate separat de dosar. Accesul pacientului nu oferă acces la seiful terapeutului. Linkul include un secret în fragmentul de după `#`, șters din bara de adrese la deschidere. Nu copia invitațiile sau codurile în jurnale ori solicitări de suport.
