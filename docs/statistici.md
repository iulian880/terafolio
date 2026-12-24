# Pagini publice și statistici Terafolio

Prezentarea, cele trei ghiduri și documentele publice sunt generate din componentele React la compilare. Serviciul web completează adresele folosind `PUBLIC_ORIGIN` (în Docker, `TERAFOLIO_DOMAIN`). La schimbarea domeniului verifică din nou `/robots.txt`, `/sitemap.xml`, `/llms.txt`, linkurile canonice și imaginea `/preview.png`. Folosește serverul API pentru proba de producție. Vite în modul dezvoltare servește interfața fără aceste prelucrări.

## Dreptul de acces

Raportul este la **Setări → Profil → Statistici Terafolio**. Pentru a-l activa, identifică un singur cont verificat și activ. Într-o sesiune psql administrativă, setează variabila psql `owner_email` cu `\prompt 'Email: ' owner_email`, apoi rulează interogarea de mai jos. Nu publica rezultatul sau adresa în depozit.

```sql
SELECT encode(sha256(convert_to(
  id::text || ':' || floor(extract(epoch from created_at) * 1000)::bigint::text || ':' || lower(email),
  'UTF8')), 'hex')
FROM users
WHERE lower(email) = lower(:'owner_email')
  AND email_verified_at IS NOT NULL AND disabled_at IS NULL;
```

Pune rezultatul în `ANALYTICS_OWNER` din fișierul local de configurare și recreează serviciul API. Valoarea goală dezactivează accesul la raport. Identitatea combină contul, momentul creării și adresa verificată. Recrearea contului nu transferă accesul. Autorizarea se verifică la fiecare citire, inclusiv pentru cererile directe. Actualizează pagina după schimbarea drepturilor.

## Administrarea conturilor conectate

În **Setări → Profil → Conturi online**, administratorul poate vedea adresele de email verificate și numărul sesiunilor conectate la sincronizare. În **Statistici Terafolio**, aceeași listă apare într-o casetă separată, imediat sub **Acum online**. Cele două casete se pot restrânge independent. Lista se actualizează la 4 secunde cât timp este deschisă. Căutarea după email se face local și apare de la 8 conturi.

Lista folosește conexiunile de sincronizare deja deschise, validate din nou la fiecare citire. Mai multe file cu aceeași sesiune contează o singură dată. Un cont poate rămâne conectat în fundal. Nu sunt incluse conturi neconfirmate, dezactivate, sesiuni expirate sau revocate, vizitatori și conexiuni cu Do Not Track sau Global Privacy Control. Lista nu este salvată și nu conține pagini, durate, numere temporare sau informații clinice. Emailurile nu ajung în statisticile de navigare sau în exporturi.

## Conturi înregistrate

În **Statistici Terafolio**, imediat sub **Conturi online**, administratorul poate căuta după email și ordona toate conturile existente după data creării, ultima activitate sau email. Înregistrările neconfirmate apar până la ștergere. Lista are 10 rânduri pe pagină, se actualizează la un minut cât timp pagina este vizibilă și nu intră în exporturi. Căutarea se trimite în corpul cererii, fără emailuri în URL.

Orele sunt afișate în fusul Europe/Bucharest. Ultima activitate este cea mai recentă cerere autentificată din sesiunile complete, inclusiv sincronizarea în fundal. La eliminarea sesiunilor, operația de întreținere păstrează pe cont o singură dată, cea mai recentă disponibilă. Ștergerea contului o elimină. Dacă nu există o sesiune completă sau dacă datele ei au fost șterse înainte de această versiune, apare „Fără date”. Nu se reconstruiesc date din jurnale sau din prezența pe pagini.

**Confirmarea emailului** reflectă starea curentă a adresei. **Autentificări** numără conectările complete reușite cu parola, inclusiv cele cu al doilea factor. Crearea contului, deblocarea locală, reluarea sesiunii și încercările eșuate nu măresc totalul. La instalarea migrării 0014 se însumează doar evenimentele de autentificare reușită disponibile în jurnalul fiecărui cont. Cele eliminate anterior nu pot fi recuperate.

**Timp total** însumează intervalele confirmate cu aplicația deblocată, online și vizibilă. Mai multe file sau dispozitive simultane folosesc un singur cronometru pe cont. Un semnal de ascundere încheie intervalul. Dacă semnalul lipsește, expirarea filei nu adaugă timp. Sunt excluse paginile publice, cererile cu Do Not Track sau Global Privacy Control și perioadele anterioare instalării contorului. Se păstrează doar suma, fără un istoric al vizitelor. Durata afișată în ore, minute și secunde poate depăși 24 de ore. Cele două totaluri se șterg împreună cu contul.

## Acum online

Panoul se actualizează la 4 secunde cât timp este vizibilă pagina de statistici. Este independent de perioada aleasă și de exporturi. „Tu” este inclus în numărul de conturi dacă raportezi prezența. Un cont deblocat pe mai multe dispozitive apare o singură dată, cu toate tipurile de ecrane vizibile. Numerele de pe rânduri sunt temporare. Filele fără autentificare se numără separat și pot aparține aceleiași persoane.

Cronometrul din rând indică durata afișării continue a ecranului curent. Deschide rândul pentru totalurile pe tip de ecran din vizita în curs. La revenirea în Calendar începe un nou interval, iar totalul include intervalele anterioare din aceeași vizită. Două dispozitive în Calendar în același timp contribuie o singură dată. Ecranele diferite pot fi vizibile simultan, deci suma duratelor poate depăși durata vizitei. Un ecran vizibil nu implică interacțiune.

Aplicația semnalează ecranul la navigare, la revenire și la fiecare 15 secunde. Ascunderea filei sau blocarea seifului anunță ieșirea. La dispariția ultimei file vizibile a unui cont, duratele vizitei sunt eliminate. O filă fără semnal expiră în 40 de secunde, ceea ce poate prelungi estimarea. Pot lipsi utilizatorii offline, cei cu Do Not Track sau Global Privacy Control și cei cu versiuni vechi. Categoriile admise exclud adresele și datele din dosare.

Doar procesul API ține în memorie starea filelor și duratele cumulate pe ecran. Verifică sesiunile existente la citirea panoului fără să le prelungească. Nici prezența, nici numerele temporare sau duratele individuale nu se salvează în baza de date. După o repornire lista se reface din semnalele următoare. Implementarea este pentru o singură instanță API, cu cel mult 2.000 de file în memorie, inclusiv marcajele temporare de ieșire. La scalarea pe mai multe instanțe va fi necesară o stare comună cu expirare.

## Interpretare

- **Trafic** numără separat cererile de pagini HTML și afișările din aplicație. O pagină servită din cache poate avea o afișare fără o cerere HTML. Accesările de la asistenți sunt clasificate după domeniul sursă sau `utm_source` dintr-o listă fixă. O sursă absentă nu poate fi atribuită unui asistent. Clasificarea roboților se bazează pe agentul declarat și nu dovedește citări.
- **Trasee** grupează secvențe de 2–6 ecrane. Se finalizează la ascunderea paginii, la schimbarea stării de acces sau la atingerea limitei. Un pas poate fi comun la granița a două secvențe. Nu există identificator de persoană, dispozitiv sau sesiune în raport. Nu se trimit câmpuri de formular, trasee URL, parametri, coduri de dosar sau capturi de ecran. Se acceptă cel mult 256 de combinații distincte pe zi și proces. După 90 de zile, frecvențele se adună într-un total fără dată. Exportul acestor frecvențe este separat de cel zilnic.
- **Interes** include clicurile pe pagina publică și numărul etapelor de înscriere finalizate. Nu se poate deduce o rată de conversie individuală din aceste totaluri.
- **Conturi** calculează situația curentă din conturile active și sesiunile complete păstrate în baza de date. Aceste valori sunt independente de perioada selectată.
- **Serviciu** măsoară răspunsurile API. Sincronizările automate pot genera mai multe cereri decât interacțiunile unui om.
- **Toată perioada** include înscrierile și verificările de email ale conturilor existente la instalarea migrării 0012. Nu se reconstruiesc trasee din jurnale. Celelalte valori încep odată cu măsurarea. Graficele pe mai mult de 90 de zile sunt grupate lunar. CSV-ul păstrează detaliul zilnic. Zilele sunt delimitate după ora României.

Totalurile se scriu la 15 secunde și la cererea raportului. Pot lipsi acțiuni offline, solicitări blocate, evenimente de la închiderea bruscă a aplicației sau ultimele secunde dinaintea opririi neașteptate a serverului. Evenimentele client sunt orientative. Semnalele Do Not Track și Global Privacy Control sunt respectate. Endpointul de evenimente acceptă numai coduri prestabilite și nu folosește cookie-ul de sesiune. Nu se trimit date către servicii de analiză externe.
