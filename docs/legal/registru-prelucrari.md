# Evidența activităților de prelucrare (art. 30 GDPR)

Document intern. Nu se publică. Se pune la dispoziția ANSPDCP la cerere (art. 30 alin. (4)) și a
terapeuților care cer informații potrivit Acordului de prelucrare a datelor (secțiunea „Informații și
audit”).

- **Versiune:** 2026-12-24. Documentele acceptate la înregistrare au data din `LEGAL_VERSION`, iar
  politica de confidențialitate are data din `PRIVACY_NOTICE_VERSION`, ambele în
  `packages/shared/src/legal.ts`.
- **Responsabil:** Iulian Petcu.
- **Revizuire:** la fiecare schimbare a documentelor legale, a infrastructurii sau a furnizorilor și
  cel puțin o dată pe an.
- **De ce ținem evidența:** scutirea de la art. 30 alin. (5) nu se aplică, pentru că prelucrarea nu
  este ocazională, iar datele găzduite pentru terapeuți pot include date privind sănătatea (art. 9).

Textele publicate sunt în `apps/web/src/features/legal/legal-docs.ts` (paginile `/termeni`,
`/confidentialitate`, `/acord-prelucrare`). Dacă evidența și textele publicate nu concordă, se
corectează amândouă în același commit.

## A. Furnizorul ca operator (art. 30 alin. (1))

- **Operator:** Iulian Petcu, persoană fizică, România. Datele de contact sunt cele publicate în
  aplicație (`t.contact` din `apps/web/src/text/ro.ts`).
- **Reprezentant în UE:** nu e cazul, operatorul este în România.
- **Responsabil cu protecția datelor (DPO):** nedesemnat. Art. 37 nu îl impune în beta: operatorul nu
  este autoritate publică, iar găzduirea criptată pentru câțiva terapeuți nu este prelucrare „pe scară
  largă”. Se reevaluează când numărul conturilor crește.

| #   | Activitate                           | Scop                                                                                                                                                                                                                           | Temei (art. 6 alin. (1)) | Persoane vizate                                                      | Date                                                                                                                                                                                                                                                                                                                                | Destinatari         | Termen de ștergere                                                                                                                                                                                        |
| --- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------ | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | Conturi                              | crearea și administrarea contului; dovada acceptării termenilor                                                                                                                                                                | lit. b), f)              | titularii de cont                                                    | email, data creării, a confirmării emailului și a ultimei autentificări, `terms_version`, `terms_accepted_at`                                                                                                                                                                                                                       | —                   | cât timp există contul; conturile neconfirmate, după 7 zile (job orar)                                                                                                                                    |
| A2  | Autentificare și chei                | autentificarea și deblocarea datelor                                                                                                                                                                                           | lit. b)                  | titularii de cont                                                    | amprenta cheii de autentificare, cheia datelor împachetată (parolă, cod de recuperare), sare și parametri de derivare, amprenta de confirmare a cheii, opțiunea de autentificare și, dacă este activată 2FA, secretul 2FA criptat și amprentele codurilor de rezervă                                                                | —                   | cât timp există contul                                                                                                                                                                                    |
| A3  | Sincronizarea conținutului           | păstrarea și sincronizarea datelor criptate între dispozitive                                                                                                                                                                  | lit. b)                  | titularii de cont (conținutul privește clienții lor, vezi partea B)  | înregistrări și documente criptate, mărime, momentul modificării, contoarele de dosare, protocoale și chitanțe                                                                                                                                                                                                                      | —                   | cât timp există contul                                                                                                                                                                                    |
| A4  | Sesiuni și evenimente de securitate  | dispozitive conectate, istoric de securitate, prevenirea accesului neautorizat                                                                                                                                                 | lit. b), f)              | titularii de cont                                                    | IP trunchiat, browser și sistem de operare, momentele evenimentelor, durata aleasă pentru sesiune                                                                                                                                                                                                                                   | —                   | sesiuni: la expirare (implicit 30 de zile de inactivitate, cel mult 90 de zile, opțional 30 sau 90 de zile fixe ori 365 de zile cu reînnoire la acces) sau la o zi după închidere; evenimente: 90 de zile |
| A5  | Limitarea încercărilor               | prevenirea ghicirii parolelor și a abuzurilor                                                                                                                                                                                  | lit. f)                  | titulari de cont și vizitatori                                       | contoare legate de IP trunchiat, de o amprentă a emailului, de cont sau de sesiune                                                                                                                                                                                                                                                  | —                   | cel mult 2 zile                                                                                                                                                                                           |
| A6  | Emailuri despre cont                 | coduri, codul de recuperare (numai dacă titularul bifează opțiunea, la înregistrare sau la un cod nou), anunțuri de securitate (inclusiv la fiecare conectare, cu tipul browserului), de serviciu și despre documentele legale | lit. b), f)              | titularii de cont                                                    | email, conținutul emailului (codurile de unică folosință; codul de recuperare doar în tranzit și numai la cerere; altfel nu ajunge la server)                                                                                                                                                                                       | Brevo               | coduri: la o zi după expirare; codul de recuperare nu se păstrează; la Brevo, potrivit termenului setat în contul Brevo (vezi „De făcut înainte de publicare”)                                            |
| A7  | Jurnale tehnice                      | funcționarea și securitatea serviciului, investigarea erorilor                                                                                                                                                                 | lit. f)                  | titulari de cont și vizitatori                                       | Caddy: IP trunchiat (/24, /48), data și ora, adresa fără parametri, rezultatul, antetele fără cookie, autentificare, Referer sau Origin (rămâne browserul); API: metoda, adresa, rezultatul, durata                                                                                                                                 | —                   | rotație Docker `json-file`: 3 × 10 MB pentru fiecare container                                                                                                                                            |
| A8  | Corespondență                        | răspunsul la mesaje                                                                                                                                                                                                            | lit. b), f)              | cei care ne scriu sau ne sună                                        | email sau telefon, conținutul mesajului                                                                                                                                                                                                                                                                                             | Apple (iCloud Mail) | cel mult 2 ani de la ultimul mesaj, cu excepția apărării unui drept                                                                                                                                       |
| A9  | Copii de siguranță                   | refacerea serviciului după un incident                                                                                                                                                                                         | lit. f)                  | toate de mai sus                                                     | baza de date în aceeași formă ca pe server (conținutul rămâne criptat)                                                                                                                                                                                                                                                              | —                   | 30 de zile (`dosare-clienti-server/backup.ps1`, sarcina programată „Dosare clienti - backup zilnic”)                                                                                                      |
| A10 | După ștergerea contului              | golirea datelor de pe celelalte dispozitive                                                                                                                                                                                    | lit. f)                  | foștii titulari de cont                                              | amprentele sesiunilor șterse, fără email                                                                                                                                                                                                                                                                                            | —                   | 90 de zile sau până la expirarea sesiunii „Mereu” dacă aceasta este mai lungă (cel mult 365 de zile)                                                                                                      |
| A11 | Portalul pacientului, partea tehnică | găzduirea invitației trimise de terapeut                                                                                                                                                                                       | lit. b)                  | titularii de cont; pacienții numai prin A5 și A7                     | dosarul criptat de care ține invitația, data expirării, mărimea conținutului, numărul modificărilor, dacă există un răspuns, amprenta dovezii de acces; pagina și răspunsul sunt criptate (partea B)                                                                                                                                | —                   | la retragerea accesului, la ștergerea dosarului sau după expirare (7, 30 sau 90 de zile, job orar)                                                                                                        |
| A12 | Sincronizarea cu Google sau Apple    | transmiterea programărilor spre calendarul ales de terapeut, numai dacă îl conectează                                                                                                                                          | lit. b)                  | titularii de cont (programările privesc clienții lor, vezi partea B) | în tranzit, în memoria serverului: autorizarea pentru calendar, ora, durata și codul clientului, orele evenimentelor din calendarul „Terafolio”; la reconectarea Google, adresa contului; la Apple, adresa contului și parola specifică aplicației, iar la conectare și numele calendarelor                                         | Google sau Apple    | nu se stochează și nu se jurnalizează; contoarele de limitare: cel mult 2 zile                                                                                                                            |
| A13 | Folosirea contului                   | administrarea conturilor și a spațiului, înțelegerea folosirii, prioritățile de dezvoltare                                                                                                                                     | lit. f)                  | titularii de cont                                                    | numărul autentificărilor, timpul total cu aplicația deblocată, online și vizibilă, prima și ultima zi de folosire, ultima activitate, spațiul ocupat; administratorul vede lângă email autentificările, timpul total și ultima activitate, restul doar în totaluri; conturile conectate acum apar într-o listă care nu se păstrează | —                   | cât timp există contul                                                                                                                                                                                    |
| A14 | Statistici, prezență și vot          | înțelegerea navigării, a stării serviciului și a priorităților                                                                                                                                                                 | lit. f)                  | titulari de cont și vizitatori                                       | totaluri zilnice fără identificatori; în memorie: ecranele vizibile și durata lor în vizita curentă; la vot, doar totalul pe zi și categorie                                                                                                                                                                                        | —                   | totalurile: pe durata serviciului (secvențele de ecrane fără dată după 90 de zile); prezența: cel mult 40 de secunde de la ultimul semnal; contorul de vot: cel mult 2 zile                               |

### Destinatari și transferuri

| Destinatar                                             | Rol                                              | Ce primește                                                                              | Țară         | Garanții                                                                       |
| ------------------------------------------------------ | ------------------------------------------------ | ---------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------ |
| Brevo (Sendinblue SAS, 9-17 rue Salneuve, 75017 Paris) | persoană împuternicită pentru A6                 | email, conținutul emailurilor despre cont                                                | Franța (UE)  | acordul de prelucrare al Brevo, din condițiile lor                             |
| Tailscale Inc.                                         | persoană împuternicită pentru conexiune (Funnel) | IP și date tehnice despre conexiune; conținutul trece criptat (TLS se termină pe server) | SUA          | DPA-ul Tailscale cu clauzele contractuale standard (art. 46 alin. (2) lit. c)) |
| Apple (iCloud Mail)                                    | furnizorul căsuței de email                      | mesajele primite pe email                                                                | SUA, posibil | condițiile și politica de confidențialitate Apple                              |
| Google sau Apple (calendar)                            | destinatar ales de terapeut, prin contul lui     | ora, durata și codul clientului din programările sincronizate                            | SUA, posibil | condițiile acceptate de terapeut la acel furnizor                              |
| Autorități publice                                     | destinatar                                       | ce cere legea                                                                            | România      | doar cu temei legal                                                            |

### Interesul legitim (art. 6 alin. (1) lit. f)), pe scurt

- **Jurnale, limitarea încercărilor, evenimente de securitate:** fără ele serviciul nu poate fi apărat
  de atacuri. IP-ul este trunchiat, nu se jurnalizează parole, coduri, emailuri sau conținut, iar
  termenele sunt scurte. Persoana vizată se poate aștepta la asemenea jurnale.
- **Copii de siguranță:** protejează chiar datele titularilor. Conținutul rămâne criptat, termenul este
  de 30 de zile, iar accesul îl are doar operatorul.
- **Dovada acceptării termenilor:** sunt păstrate doar versiunea și momentul, cât timp există contul.
- **Folosirea contului (A13):** fără aceste totaluri nu știm dacă un cont este abandonat, cât spațiu
  ocupă sau dacă aplicația este folosită. Se păstrează doar sume, fără istoric pe zile sau pe ecrane,
  și numai administratorul are acces. Titularul le găsește descrise în politică și în „Ce vede
  serverul”. Se poate opune prin Do Not Track, Global Privacy Control sau un mesaj.
- **Statistici, prezență și vot (A14):** totalurile nu identifică pe nimeni. Prezența stă doar în
  memorie. Când sunt puține conturi conectate, administratorul o poate lega de lista conturilor
  conectate; politica spune asta.

Concluzie: interesele și drepturile persoanelor vizate nu prevalează. Se reevaluează la orice
schimbare a acestor prelucrări.

### Evaluarea impactului (art. 35)

Pentru datele contului (A1–A14), riscul nu este ridicat, așa că nu se face o evaluare a impactului.
Pentru datele clienților, evaluarea ține de terapeuți, ca operatori. Furnizorul îi ajută cu Anexa 2 a
acordului și cu această evidență (art. 28 alin. (3) lit. f)).

### Dovada acceptării documentelor legale

- Contul păstrează `users.terms_version` și `users.terms_accepted_at`. Înregistrarea nu este posibilă
  fără cele două bife (termeni și acord de prelucrare; clauzele exprese, art. 1203 Cod civil).
- Textul exact al fiecărei versiuni rămâne în istoricul git. Commit-ul care publică o versiune primește
  eticheta `legal-<versiune>`, de exemplu `legal-2026-12-15`.

## B. Furnizorul ca persoană împuternicită (art. 30 alin. (2))

- **Persoana împuternicită:** Iulian Petcu, datele de contact de mai sus.
- **Operatorii:** fiecare titular de cont (terapeut), identificat prin emailul contului din tabelul
  `users`. Lista lor la zi se obține din baza de date. Datele de contact ale DPO-ului fiecărui
  operator, dacă are unul, ni le comunică operatorul.
- **Categorii de prelucrări:** stocarea criptată a înregistrărilor și documentelor, sincronizarea lor
  între dispozitivele operatorului, transmiterea prin rețea, copiile de siguranță (30 de zile) și
  ștergerea la ștergerea contului. În portalul pacientului: găzduirea paginii publicate de operator și
  a răspunsului, până la retragerea accesului sau la expirare. La cererea operatorului: transmiterea
  programărilor către calendarul lui Google sau Apple.
- **Persoane vizate:** clienții operatorului și, după caz, aparținătorii lor sau alte persoane
  menționate în dosare.
- **Date:** cele introduse de operator, inclusiv date privind sănătatea. La server ajung doar criptate
  pe dispozitiv (AES-256-GCM). Furnizorul vede doar metadatele tehnice: mărimea, momentul modificării
  și contoarele.
- **Datele din portal:** programări, ore propuse și cereri de programare, fișe de lucru, mesaje și răspunsurile pacientului, inclusiv la
  chestionare (date privind sănătatea). Răspunsul se criptează în browserul pacientului, cu o cheie
  derivată din link și din codul de acces. Serverul nu cunoaște niciunul dintre ele.
- **Excepție de la criptare:** dacă operatorul își conectează calendarul Google sau Apple, ora, durata
  și codul clientului trec prin memoria serverului spre furnizor. Nu se stochează și nu se
  jurnalizează.
- **Subprocesatori:** Tailscale Inc. (SUA), doar pentru datele de conexiune, cu clauzele contractuale
  standard. Brevo nu primește date ale clienților, dar trimite emailul cu codul de recuperare al
  contului, dacă terapeutul îl cere. Google și Apple nu sunt subprocesatori: terapeutul îi alege și
  folosește contul lui.
- **Transferuri:** datele criptate sunt stocate în România. Conexiunea trece prin Tailscale (SUA). La
  cererea terapeutului, programările ajung la Google sau Apple, posibil și în afara SEE.
- **Măsuri de securitate:** Anexa 2 a acordului, plus:
  - containerele Docker rulează read-only, fără capabilități (`cap_drop: ALL`) și cu
    `no-new-privileges`;
  - Postgres nu este expus în afara rețelei interne Docker;
  - Caddy ascultă doar pe 127.0.0.1:8080, în spatele Tailscale Funnel;
  - jurnalele sunt filtrate și se rotesc.

### Măsuri de completat

- [ ] Criptarea discurilor calculatorului-server (BitLocker pe C: și D:). La 2026-12-15 era oprită pe
      ambele. Baza de date (volumul Docker) și copiile de siguranță conțin în clar emailurile și
      metadatele.
- [ ] O copie de siguranță în afara calculatorului, criptată (de exemplu cu `age`), ca să existe o
      refacere și după pierderea discului.

## C. Încălcări ale securității datelor (art. 33–34)

Procedura:

1. Se oprește incidentul și se păstrează dovezile: jurnalele și o copie a bazei.
2. Se completează un rând în tabelul de mai jos, chiar dacă incidentul nu trebuie notificat
   (art. 33 alin. (5)).
3. **Ca operator** (datele contului): dacă există un risc pentru persoane, se notifică ANSPDCP în cel
   mult 72 de ore de la constatare. Notificarea se face prin formularul de pe dataprotection.ro sau la
   anspdcp@dataprotection.ro. Dacă riscul este ridicat, se anunță și titularii de cont.
4. **Ca persoană împuternicită** (datele clienților): se anunță terapeuții afectați fără întârziere
   nejustificată, în 48 de ore când se poate, cu informațiile de la art. 33 alin. (3). Notificarea
   către ANSPDCP o decid ei, ca operatori.

| Data constatării | Ce s-a întâmplat | Date și persoane afectate | Consecințe probabile | Măsuri luate | ANSPDCP (da sau nu, data) | Anunțați (cine, data) |
| ---------------- | ---------------- | ------------------------- | -------------------- | ------------ | ------------------------- | --------------------- |
|                  |                  |                           |                      |              |                           |                       |

## D. Cererile persoanelor vizate (art. 15–22)

Răspunsul se dă în cel mult o lună, prelungibilă cu două luni pentru cereri complexe, cu anunț în
prima lună. Cererile privind datele clienților se trimit terapeutului (operatorul), pe care îl ajutăm
potrivit acordului.

| Data | Cine | Dreptul invocat | Ce am făcut | Data răspunsului |
| ---- | ---- | --------------- | ----------- | ---------------- |
|      |      |                 |             |                  |

## E. Modificarea documentelor legale

1. Se modifică textele din `legal-docs.ts` și se actualizează `LEGAL_VERSION` (termenii și acordul de
   prelucrare) sau `PRIVACY_NOTICE_VERSION` (politica de confidențialitate). Pașii 2–4 privesc
   documentele acceptate. Politica este o informare și nu cere o nouă acceptare; despre schimbările
   importante se trimite un email sau un anunț în aplicație.
2. Pentru modificări în defavoarea utilizatorilor sau care schimbă prelucrarea datelor, titularii de
   cont primesc un email cu cel puțin 30 de zile înainte (termenii, secțiunea „Modificarea
   termenilor”). Lista adreselor se ia din tabelul `users`.
3. La publicare, conturile existente văd ecranul „Am actualizat documentele legale” și nu pot intra în
   aplicație până nu acceptă. Pot exporta un backup sau își pot șterge contul.
4. Se etichetează commit-ul cu `legal-<versiune>` și se actualizează această evidență.

### Versiunea 2026-12-24: ce s-a schimbat

Textul anunțului este în [anunt-2026-12-24.md](anunt-2026-12-24.md).

- **Termeni:** chitanțele pentru sumele primite cash, emise de terapeut în numele lui; aplicația nu emite
  facturi și nu transmite nimic la ANAF; o programare cerută din portal nu este confirmată până nu o
  adaugă terapeutul; licențele WHO-5, CORE-10 și YP-CORE.
- **Acordul de prelucrare:** chitanțele, cu numele plătitorului, rămân după ștergerea dosarului, până la
  ștergerea contului; orele propuse și cererile de programare din portal.
- **Politica de confidențialitate:** contorul de chitanțe; orele propuse din portal.

### Versiunea 2026-12-23: ce s-a schimbat

Textul anunțului pentru titularii de cont este în [anunt-2026-12-23.md](anunt-2026-12-23.md).

- **Termeni:** portalul nu este un canal pentru urgențe; ce trebuie să le spună terapeutul clienților;
  excepția de la criptare pentru calendar; codul de recuperare, trimis pe email numai la cerere;
  exportul și plecarea la alt serviciu; punctul de contact, sesizările și contestarea unei suspendări (Regulamentul (UE)
  2022/2065, art. 11, 12, 14, 16 și 17); modelul de acord terapeutic.
- **Acordul de prelucrare:** portalul și calendarul, la operațiuni, durată, date, instrucțiuni,
  subprocesatori, încălcări, ștergere și transferuri; codul de recuperare, numai la cerere, în anexe.
- **Politica de confidențialitate:** folosirea contului (A13), contoarele, emailurile
  (codul de recuperare numai la cerere), ce se citește din Google și Apple, votul, deblocarea cu amprenta sau fața, dreptul de opoziție, secțiunea pentru
  clientul care primește un link.

### Rămase de făcut

Versiunea intră pe site odată cu aplicația, fără preavizul de 30 de zile. Titularii de cont văd
„Ce este nou” și acceptă la prima conectare.

- [ ] **Anunțul** trimis titularilor de cont în ziua publicării. De întrebat juristul dacă toate
      schimbările sunt clarificări care se pot aplica fără preaviz (termenii, secțiunea 15).
- [ ] **Verificarea unui jurist.** Întrebările principale: rolul Google și Apple (destinatari aleși de
      terapeut sau subprocesatori); temeiul pentru A13; limitarea răspunderii la 500 de lei; dacă
      Regulamentul (UE) 2023/2854 (Data Act, art. 23–31) se aplică unui serviciu gratuit în beta și
      ce clauze despre trecerea la alt furnizor mai trebuie (art. 25).
- [ ] **Domiciliul sau sediul furnizorului.** Legea 365/2002, art. 5 alin. (1) lit. b) îl cere printre
      datele afișate. Textele publicate au numele, emailul și telefonul, dar nu și adresa.
- [ ] **Termenul de păstrare din Brevo.** De verificat în contul Brevo cât se păstrează jurnalele și
      conținutul emailurilor și de ales cel mai scurt termen: unele emailuri conțin codul de recuperare,
      la cererea titularului.
- [ ] **Declarația către Google.** Politica spune că respectăm cerințele „Limited Use”. Codul folosește
      datele numai pentru sincronizare; de recitit la fiecare schimbare a integrării.
- [ ] **Limba engleză** la punctul de contact (termenii, secțiunea 1): se păstrează numai dacă
      furnizorul răspunde și în engleză.
