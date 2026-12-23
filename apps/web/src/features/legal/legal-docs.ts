import { t } from '../../text/ro';
import type { LegalDocId } from './legal-meta';

/** A paragraph, a bulleted list or a sub-heading inside a section. */
export type LegalBlock = string | { list: string[] } | { sub: string };
export type LegalSection = { id: string; title: string; blocks: LegalBlock[] };
export type LegalDoc = {
  title: string;
  intro: string[];
  sections: LegalSection[];
  annexes?: LegalSection[];
};

const PROVIDER = 'Iulian Petcu, persoană fizică din România';
const CONTACT = `email ${t.contact.email}, telefon ${t.contact.phone}`;

const terms: LegalDoc = {
  title: t.legal.terms,
  intro: [
    'Acești termeni sunt contractul dintre tine și furnizorul Terafolio. Îi accepți când îți creezi contul, bifând cele două căsuțe de pe pagina de înregistrare, și se aplică atât timp cât folosești aplicația.',
    'Împreună cu Acordul de prelucrare a datelor, care privește datele clienților tăi, formează întregul contract. Politica de confidențialitate explică separat cum folosim datele contului tău.',
  ],
  sections: [
    {
      id: 'furnizor',
      title: 'Cine oferă Terafolio',
      blocks: [
        `Terafolio („aplicația” sau „serviciul”) este oferit de ${PROVIDER} („furnizorul” sau „noi”). Ne poți contacta la ${CONTACT}.`,
        'Aceeași adresă de email este punctul unic de contact pentru utilizatori și pentru autorități, potrivit art. 11 și 12 din Regulamentul (UE) 2022/2065 privind serviciile digitale. Ne poți scrie în română sau în engleză.',
        'În acești termeni, „tu” înseamnă persoana care își creează un cont și folosește aplicația în activitatea sa profesională.',
      ],
    },
    {
      id: 'destinatie',
      title: 'Ce este și ce nu este Terafolio',
      blocks: [
        'Terafolio este un instrument de organizare pentru cabinetul de psihoterapie: dosare ale clienților identificate prin cod, protocoale de ședință, programări, mementouri, plăți, chitanțe pentru sumele primite cash, scale clinice completate de tine sau de client, un portal pentru clienți, un model de acord terapeutic, documente și exporturi (PDF, calendar, CSV).',
        'Nu este un dispozitiv medical și nu este destinat diagnosticării, prevenirii, monitorizării, tratamentului sau ameliorării vreunei afecțiuni. Scorurile și pragurile de severitate ale scalelor se calculează după regulile publicate ale fiecărei scale și sunt doar orientative. Atenționările, de exemplu cea pentru itemul 9 din PHQ-9, doar îți semnalează un răspuns dat de client.',
        'Portalul nu este un canal pentru urgențe. Răspunsurile clienților, inclusiv cele care indică un risc, îți apar numai când deschizi aplicația. Nu trimitem alerte, nu urmărim răspunsurile și nu le putem citi. Stabilește cu fiecare client cum te poate contacta și ce face într-o situație de criză.',
        'O programare cerută din portal nu este confirmată până nu o adaugi tu în calendar și nu îi răspunzi clientului.',
        'Aplicația nu este un program de contabilitate. Chitanțele le emiți în numele tău: tu verifici datele, seria, numerotarea și dacă le poți folosi, împreună cu contabilul tău. Nu emitem facturi și nu transmitem nimic la ANAF.',
        'Evaluarea clinică, diagnosticul, deciziile terapeutice și gestionarea riscului îți aparțin în exclusivitate, potrivit pregătirii tale profesionale și normelor care ți se aplică.',
      ],
    },
    {
      id: 'utilizatori',
      title: 'Cine poate folosi aplicația',
      blocks: [
        'Aplicația se adresează psihoterapeuților, psihologilor și altor profesioniști din domeniul sănătății mintale, care o folosesc în activitatea lor profesională. Când îți creezi contul, declari că ai cel puțin 18 ani, că ai capacitate deplină de exercițiu și că folosești aplicația ca profesionist, nu în scop personal.',
        'Contul este personal. Nu îl împrumuta și nu împărți accesul cu alte persoane; dacă lucrezi cu colegi, fiecare are nevoie de propriul cont.',
      ],
    },
    {
      id: 'beta',
      title: 'Versiune beta, gratuită',
      blocks: [
        'Aplicația este în versiune beta: este încă în dezvoltare, poate conține erori, iar funcțiile se pot schimba sau pot fi retrase. Cât timp este în beta, aplicația este gratuită.',
        'Dacă vom introduce un abonament sau alte costuri, te anunțăm cu cel puțin 30 de zile înainte. Nu vei plăti nimic fără acordul tău expres; dacă nu ești de acord, îți poți exporta datele și poți închide contul.',
        'Putem încheia perioada beta sau putem opri serviciul cu totul, cu o notificare trimisă cu cel puțin 30 de zile înainte, timp în care îți poți exporta datele.',
      ],
    },
    {
      id: 'cont',
      title: 'Contul, parola și cheile de criptare',
      blocks: [
        'Conținutul dosarelor se criptează pe dispozitivul tău, cu chei protejate de parola ta. Nu cunoaștem parola, cheile sau conținutul dosarelor și nu le putem recupera în locul tău.',
        'Codul de recuperare se generează pe dispozitivul tău și îl primești în kitul de recuperare. Ți-l trimitem și prin email numai dacă bifezi această opțiune, la înregistrare sau când se generează un cod nou. În acest caz, codul trece prin server doar cât durează trimiterea; nu îl păstrăm. Dacă nu folosești autentificarea în doi pași, cine îți poate citi emailul poate deschide contul cu acest cod. Salvează kitul de recuperare, apoi șterge mesajul din căsuța de email. Dacă nu bifezi opțiunea, codul nu ajunge la noi.',
        'Păstrează în siguranță parola, codul de recuperare, codurile de rezervă și dispozitivul pe care ai configurat autentificarea în doi pași (2FA). Dacă pierzi atât parola, cât și codul de recuperare, datele criptate nu mai pot fi deschise de nimeni, nici de noi.',
        'Pe dispozitivele tale, datele sunt descifrate cât timp aplicația este deblocată, așa că siguranța acestor dispozitive este în grija ta: folosește parole unice, ține sistemul și browserul actualizate și blochează dispozitivele când nu le folosești.',
        'Dacă bănuiești că cineva ți-a aflat parola sau a avut acces la cont, schimbă parola, închide celelalte sesiuni din Setări › Securitate și anunță-ne.',
      ],
    },
    {
      id: 'backup',
      title: 'Copii de siguranță și mutarea datelor',
      blocks: [
        'Aplicația sincronizează datele între dispozitivele tale și le păstrează criptate pe server, dar nu este un serviciu de arhivare. Exportă periodic un backup din Setări › Backup și păstrează-l, împreună cu parola lui, într-un loc sigur.',
        'Copiile bazei de date pe care le facem noi servesc refacerii serviciului după un incident. Nu ne obligăm să restaurăm din ele datele unui singur cont.',
        'Poți pleca oricând la alt serviciu, fără costuri și fără notificare. Exporți singur datele: totul, într-un backup criptat pe care îl deschizi cu parola lui, iar separat protocoalele ca PDF, programările ca fișier de calendar și plățile ca CSV. Dacă ai nevoie de descrierea formatului backupului, scrie-ne.',
      ],
    },
    {
      id: 'date-clienti',
      title: 'Datele clienților tăi',
      blocks: [
        'Pentru datele clienților pe care le introduci în aplicație, tu ești operator în sensul Regulamentului (UE) 2016/679 („GDPR”), iar noi suntem persoana împuternicită care le găzduiește criptat. Relația dintre noi pentru aceste date este descrisă în Acordul de prelucrare a datelor, care face parte din acești termeni.',
        'Tu răspunzi de existența unui temei legal pentru prelucrarea datelor clienților, inclusiv a celor privind sănătatea, de informarea lor, de respectarea secretului profesional și a normelor profesiei tale și de răspunsul la cererile lor (acces, rectificare, ștergere și celelalte drepturi). Aplicația te ajută prin exporturi și ștergere, dar nu te scutește de aceste obligații.',
        'Informează-ți clienții și despre funcțiile pe care le folosești pentru ei: portalul, mementourile trimise prin WhatsApp, SMS sau email și calendarul Google sau Apple, dacă îl conectezi. Mementourile le trimiți tu, din aplicațiile tale; mesajul și numărul de telefon nu trec prin serverul nostru.',
        'Fiecare dosar are un cod. Numele clientului este opțional și apare în biblioteca deblocată dacă alegi să îl completezi. Îți recomandăm să nu scrii nume sau alte date de identificare acolo unde nu sunt necesare.',
      ],
    },
    {
      id: 'utilizare',
      title: 'Ce nu ai voie să faci',
      blocks: [
        'Te angajezi să folosești aplicația legal și cu bună-credință. În special, nu ai voie:',
        {
          list: [
            'să introduci date pe care nu ai dreptul să le prelucrezi sau conținut ilegal;',
            'să încerci să accesezi conturile sau datele altor utilizatori ori să ocolești măsurile de securitate și limitele tehnice ale serviciului;',
            'să testezi, să scanezi sau să suprasoliciți serverul, inclusiv prin programe automate, fără acordul nostru scris;',
            'să copiezi, să modifici, să decompilezi sau să revinzi aplicația ori părți din ea, în afara situațiilor permise de lege;',
            'să folosești aplicația pentru a stoca sau a transmite programe malițioase.',
          ],
        },
        `Nu verificăm conținutul dosarelor, pentru că este criptat, și nu folosim programe de moderare. Dacă primim o sesizare că un cont este folosit ilegal, o analizează o persoană. Oricine ne poate trimite o sesizare la ${t.contact.email}, cu motivele și cu datele de care avem nevoie ca să o verificăm.`,
        'Dacă descoperi o vulnerabilitate, te rugăm să ne scrii înainte de a o face publică.',
      ],
    },
    {
      id: 'continut',
      title: 'Datele tale și drepturile asupra aplicației',
      blocks: [
        'Conținutul pe care îl introduci (dosare, protocoale, programări, plăți, chitanțe, scale, documente, logo) îți aparține. Ne acorzi doar dreptul, limitat și gratuit, de a-l stoca și transmite în formă criptată, cât este necesar ca să îți oferim serviciul. Singura excepție este calendarul Google sau Apple: dacă îl conectezi, ora, durata și codul clientului din fiecare programare trec necriptate prin server, doar cât durează sincronizarea.',
        'Aplicația, codul, designul, textele și denumirea Terafolio aparțin furnizorului. Îți acordăm un drept personal, neexclusiv, netransferabil și revocabil de a folosi aplicația pe durata contractului, potrivit acestor termeni.',
        'Chestionarele PHQ-9 și GAD-7 au fost concepute de dr. Robert L. Spitzer, dr. Janet B.W. Williams, dr. Kurt Kroenke și colegii acestora, pe baza unui grant educațional din partea Pfizer Inc., și pot fi reproduse fără permisiune. WHO-5 aparține Organizației Mondiale a Sănătății (licență CC BY-NC-SA 3.0 IGO), iar CORE-10 și YP-CORE aparțin CORE System Trust (licență CC BY-NC-ND 4.0); sunt incluse gratuit, în scop necomercial. Metodele și denumirile profesionale menționate în aplicație, precum protocolul ACCPI, aparțin autorilor lor; Terafolio nu este afiliat acestora și nu este aprobat de ei.',
      ],
    },
    {
      id: 'disponibilitate',
      title: 'Disponibilitatea și schimbările aplicației',
      blocks: [
        'Facem eforturi rezonabile ca aplicația să fie disponibilă, dar nu garantăm funcționarea ei neîntreruptă. Serverul poate fi indisponibil pentru întreținere sau actualizări, din cauza unor defecțiuni, a unor întreruperi ale curentului ori ale internetului sau din alte cauze care nu țin de noi. Poți lucra și fără internet dacă seiful este deja deschis sau dacă l-ai configurat cu PIN pe acel dispozitiv. Modificările se sincronizează la reconectare.',
        'Sincronizarea cu Google sau Apple depinde și de acești furnizori și se face numai cât timp aplicația este deschisă și deblocată. Pentru programări, verifică întotdeauna calendarul din Terafolio.',
        'Putem modifica, adăuga sau elimina funcții. Dacă eliminăm o funcție de care depind datele tale, te anunțăm din timp și îți lăsăm posibilitatea să le exporți.',
      ],
    },
    {
      id: 'suspendare',
      title: 'Suspendarea și închiderea contului',
      blocks: [
        'Poți închide contul oricând, din Setări › Cont. Ștergerea este definitivă: datele de pe server se șterg imediat, iar din copiile de siguranță ale bazei de date dispar în cel mult 30 de zile. Conturile a căror adresă de email nu este confirmată în 7 zile se șterg automat.',
        'Odată cu contul se șterg și invitațiile din portal. Ședințele deja trimise în calendarul Google sau Apple rămân în acel calendar până le ștergi de acolo.',
        'Putem suspenda sau închide contul tău, cu o notificare prealabilă prin email, dacă încalci grav sau repetat acești termeni, dacă folosirea contului pune în pericol securitatea serviciului ori a altor utilizatori sau dacă ne obligă legea. În situații urgente, de exemplu în timpul unui atac, putem suspenda accesul imediat și te informăm ulterior.',
        'În notificare îți spunem motivul și cum poți contesta măsura. Ne poți scrie, iar contestația o analizează o persoană, nu un program. Îți răspundem în cel mult 30 de zile.',
        'Putem înceta contractul și fără motiv, cu o notificare de cel puțin 30 de zile. Înainte de ștergere îți lăsăm timp să îți exporți datele, cu excepția situațiilor în care legea ne interzice sau exportul ar pune în pericol securitatea serviciului.',
      ],
    },
    {
      id: 'garantii',
      title: 'Fără garanții',
      blocks: [
        'În limitele permise de lege, aplicația este oferită „ca atare” și „în măsura în care este disponibilă”, mai ales cât timp este în versiune beta. Nu garantăm că va funcționa fără erori, că se potrivește unui anumit scop sau că îndeplinește cerințele tale profesionale ori de reglementare.',
        'Modelele din aplicație, inclusiv acordul terapeutic și informarea clienților despre date, sunt un punct de plecare. Verifică-le și adaptează-le cabinetului tău: tu răspunzi de textul pe care îl folosești.',
        'Nu oferim consultanță juridică, medicală sau psihologică. Informațiile din aplicație și din aceste documente nu înlocuiesc sfatul unui specialist.',
      ],
    },
    {
      id: 'raspundere',
      title: 'Limitarea răspunderii',
      blocks: [
        'În limitele permise de lege, nu răspundem pentru prejudicii indirecte, precum beneficiul nerealizat sau pierderea clientelei ori a reputației, și nici pentru pierderea datelor sau imposibilitatea de a le accesa, când acestea se datorează pierderii parolei, a codului de recuperare sau a dispozitivelor tale, lipsei backupurilor tale ori folosirii aplicației contrar acestor termeni.',
        'Pentru orice alt prejudiciu legat de aplicație, răspunderea noastră totală față de tine este limitată la 500 de lei. Serviciul este gratuit, iar limita reflectă riscul pe care și-l asumă fiecare parte.',
        'Aceste limitări nu se aplică prejudiciilor cauzate cu intenție sau din culpă gravă, celor aduse integrității fizice sau psihice ori sănătății și nici altor situații în care legea nu permite limitarea răspunderii, potrivit art. 1355 din Codul civil. Ele nu restrâng nici drepturile persoanelor vizate prevăzute la art. 82 din GDPR.',
      ],
    },
    {
      id: 'despagubire',
      title: 'Despăgubire',
      blocks: [
        'Dacă un client al tău, o autoritate sau o altă persoană formulează împotriva noastră o pretenție din cauza datelor pe care le-ai introdus sau a modului în care ai folosit aplicația, cu încălcarea acestor termeni ori a legii, inclusiv a obligațiilor tale ca operator de date, ne vei despăgubi pentru prejudiciul suferit și pentru cheltuielile rezonabile de apărare, în măsura în care pretenția îți este imputabilă.',
      ],
    },
    {
      id: 'modificari',
      title: 'Modificarea termenilor',
      blocks: [
        'Putem modifica acești termeni și Acordul de prelucrare a datelor, de exemplu când adăugăm funcții sau când se schimbă legea ori furnizorii noștri. Te anunțăm prin email sau în aplicație cu cel puțin 30 de zile înainte ca o versiune nouă să se aplice. Modificările impuse de lege și cele care nu îți afectează drepturile, precum corecturile sau clarificările, se pot aplica mai repede.',
        'De la data aplicării, aplicația îți cere să accepți versiunea nouă înainte să continui. Dacă nu o accepți, poți exporta un backup și poți închide contul; până atunci, celelalte funcții rămân închise. Data versiunii în vigoare apare la începutul fiecărui document.',
      ],
    },
    {
      id: 'cesiune',
      title: 'Transferul contractului',
      blocks: [
        'Ne dai de pe acum acordul să transferăm acest contract, împreună cu Acordul de prelucrare a datelor, unei societăți înființate sau controlate de furnizor ori unei persoane care preia serviciul, cu condiția ca aceasta să îți ofere cel puțin aceleași garanții pentru protecția datelor. Te anunțăm prin email cu cel puțin 30 de zile înainte; dacă nu ești de acord, îți poți exporta datele și poți închide contul.',
        'Tu nu poți transfera contractul sau contul fără acordul nostru scris.',
      ],
    },
    {
      id: 'litigii',
      title: 'Legea aplicabilă și litigiile',
      blocks: [
        'Acești termeni sunt guvernați de legea română. Încercăm să rezolvăm orice neînțelegere pe cale amiabilă: scrie-ne și îți răspundem în cel mult 30 de zile.',
        'Dacă nu ajungem la o înțelegere, litigiul se soluționează de instanțele competente de la domiciliul furnizorului, cu excepția cazurilor în care legea stabilește o altă competență exclusivă.',
      ],
    },
    {
      id: 'clauze-exprese',
      title: 'Clauze acceptate în mod expres',
      blocks: [
        'Potrivit art. 1203 din Codul civil, clauzele de mai jos produc efecte numai dacă le accepți în mod expres. Le accepți bifând căsuța separată pentru ele, la înregistrare sau la actualizarea documentelor:',
        {
          list: [
            'secțiunea 4: încheierea perioadei beta sau oprirea serviciului, cu o notificare de 30 de zile;',
            'secțiunea 10: lipsa unei garanții de disponibilitate și dreptul nostru de a modifica aplicația;',
            'secțiunea 11: suspendarea și închiderea contului de către furnizor;',
            'secțiunea 12: oferirea aplicației „ca atare”, fără garanții;',
            'secțiunea 13: limitarea răspunderii furnizorului;',
            'secțiunea 14: obligația ta de despăgubire;',
            'secțiunea 15: modificarea termenilor de către furnizor;',
            'secțiunea 16: acordul tău anticipat pentru transferul contractului;',
            'secțiunea 17: legea aplicabilă și instanța competentă.',
          ],
        },
      ],
    },
    {
      id: 'final',
      title: 'Dispoziții finale',
      blocks: [
        'Dacă o clauză este considerată nulă sau inaplicabilă, celelalte rămân valabile, iar clauza respectivă se înlocuiește cu una valabilă, cât mai apropiată de intenția inițială.',
        'Dacă nu ne exercităm un drept la un moment dat, nu înseamnă că renunțăm la el.',
        'Comunicările privind contractul se fac prin email, la adresa contului tău și la adresa noastră de contact, sau în aplicație.',
        'Termenii sunt redactați în limba română. Dacă există și traduceri, prevalează versiunea în limba română.',
      ],
    },
  ],
};

const privacy: LegalDoc = {
  title: t.legal.privacy,
  intro: [
    'Această politică explică ce date personale prelucrăm când vizitezi Terafolio sau îți creezi și folosești un cont, de ce, cât timp le păstrăm și ce drepturi ai.',
    'Datele clienților tăi, pe care le introduci în dosare, se criptează pe dispozitivul tău și nu le putem citi. Pentru ele, tu ești operatorul, iar noi le găzduim ca persoană împuternicită, potrivit Acordului de prelucrare a datelor.',
    'Dacă nu ai cont și ai primit de la terapeutul tău un link spre portal, citește secțiunea „Dacă ai primit un link de la terapeutul tău”.',
  ],
  sections: [
    {
      id: 'operator',
      title: 'Cine răspunde de datele tale',
      blocks: [
        `Operatorul datelor este ${PROVIDER} („noi”), care oferă Terafolio. Pentru orice întrebare sau cerere privind datele tale ne poți contacta la ${CONTACT}.`,
      ],
    },
    {
      id: 'pe-scurt',
      title: 'Pe scurt',
      blocks: [
        {
          list: [
            'Conținutul dosarelor (date despre clienți, protocoale, programări, plăți, chitanțe, scale, documente) se criptează pe dispozitivul tău. Serverul îl păstrează doar criptat și nu îl poate citi.',
            'Pagina pe care i-o trimiți unui pacient prin portal și răspunsul lui sunt și ele criptate.',
            'Dacă îți conectezi calendarul Google sau Apple, ora, durata și codul clientului din fiecare programare trec prin server spre acel furnizor. Nu le păstrăm.',
            'Pe server păstrăm necriptate emailul contului, câteva date tehnice și cât de mult este folosit contul: câte autentificări și cât timp în total. Le găsești pe toate în aplicație, la Setări › Securitate › Ce vede serverul.',
            'Nu folosim cookie-uri de analiză sau de publicitate, nu facem profilare, nu trimitem mesaje de marketing și nu vindem date.',
            'Îți poți exporta datele și îți poți șterge contul oricând, direct din aplicație.',
          ],
        },
      ],
    },
    {
      id: 'date',
      title: 'Ce date prelucrăm, de ce și cât timp',
      blocks: [
        { sub: 'Contul' },
        'Adresa de email, data creării contului, data confirmării emailului și data ultimei autentificări, precum și versiunea documentelor legale pe care le-ai acceptat și momentul acceptării. Le folosim ca să îți creăm și să îți administrăm contul și ca să putem dovedi acceptarea termenilor (art. 6 alin. (1) lit. b) și f) din GDPR). Le păstrăm cât timp ai cont. Conturile cu emailul neconfirmat se șterg automat după 7 zile.',
        'Adresa de email și datele de autentificare de mai jos sunt necesare pentru contract: fără ele nu putem crea contul. Restul datelor le introduci numai dacă vrei.',
        { sub: 'Cum este folosit contul' },
        'Pentru fiecare cont păstrăm numărul autentificărilor, timpul total în care aplicația a fost deblocată, conectată la internet și vizibilă pe ecran, prima și ultima zi de folosire, momentul ultimei activități și spațiul ocupat. Păstrăm doar totalurile, nu și un istoric pe zile sau pe ecrane.',
        'Administratorul vede într-o listă, lângă emailul contului, numărul autentificărilor, timpul total, ultima activitate, data creării și dacă emailul este confirmat. Prima și ultima zi de folosire și spațiul ocupat îi apar numai în totaluri pe toate conturile. Într-o altă listă, care nu se păstrează, vede emailurile conturilor conectate chiar acum la sincronizare și numărul sesiunilor lor. Niciuna nu arată ecranele deschise sau conținutul dosarelor.',
        'Folosim aceste date ca să știm dacă aplicația este folosită, să administrăm conturile și spațiul de pe server și să decidem ce îmbunătățim (interesul nostru legitim, art. 6 alin. (1) lit. f) din GDPR). Le păstrăm cât timp ai cont. Dacă browserul transmite Do Not Track sau Global Privacy Control, nu mai măsurăm timpul și zilele de folosire, iar contul nu apare în lista celor conectate; numărul autentificărilor rămâne.',
        { sub: 'Date de autentificare și chei criptate' },
        'Amprenta cheii tale de autentificare (nu parola), cheia datelor împachetată (criptată) cu parola și cu codul de recuperare, sarea și parametrii de derivare a cheilor, o amprentă care confirmă cheia, opțiunea de autentificare și, dacă ai activat 2FA, secretul 2FA criptat și amprentele codurilor de rezervă. Le folosim pentru autentificare și deblocarea datelor (art. 6 alin. (1) lit. b) din GDPR). Le păstrăm cât timp ai cont.',
        { sub: 'Conținutul criptat' },
        'Înregistrările și documentele tale, criptate pe dispozitiv, împreună cu mărimea lor, momentul modificării și valoarea contoarelor de dosare, de protocoale și de chitanțe. Nu știm ce conțin. Le păstrăm cât timp ai cont, ca să le sincronizăm între dispozitivele tale (art. 6 alin. (1) lit. b) din GDPR).',
        { sub: 'Portalul pacientului' },
        'Când trimiți o invitație în portal, pagina pregătită de tine (programări, ore propuse, fișă de lucru, chestionare, mesaj) se criptează pe dispozitivul tău, iar răspunsul se criptează în browserul pacientului. Linkul complet și codul de acces nu ajung la noi, așa că nu putem citi nici pagina, nici răspunsul. Pentru ele, tu ești operatorul, iar noi le găzduim ca persoană împuternicită.',
        'Pe server se văd doar dosarul criptat de care ține invitația, data expirării, mărimea conținutului, numărul modificărilor și dacă există un răspuns (art. 6 alin. (1) lit. b) din GDPR). Invitația este valabilă 7, 30 sau 90 de zile, după cum alegi. Pagina și răspunsul se șterg când retragi accesul, când ștergi dosarul sau, automat, după expirare. Pacientul nu își face cont și nu îi cerem numele sau emailul. Ce păstrăm despre vizita lui scrie în secțiunea „Dacă ai primit un link de la terapeutul tău”.',
        { sub: 'Sincronizarea cu Google sau Apple' },
        'Este oprită până îți conectezi tu calendarul. Atunci, ora, durata și codul clientului din fiecare programare de astăzi și din următoarele 60 de zile ajung la furnizorul ales, fără numele clientului și fără notițe. În calendar apare, de exemplu, „Ședință · AX7”.',
        'Aplicația creează un calendar separat, „Terafolio”, și citește numai de acolo orele evenimentelor, ca să afle ce ai mutat, ce ai anulat și când ești ocupat. Nu citește evenimentele din celelalte calendare ale tale.',
        {
          list: [
            'Google: cerem acces numai la calendarele create de Terafolio. Când te reconectezi, serverul verifică și adresa contului Google, ca să nu folosească un calendar al altcuiva.',
            'Apple: adresa contului Apple și parola specifică aplicației, creată de tine, trec prin server la fiecare sincronizare. La conectare, serverul citește și numele calendarelor tale, ca să îl găsească pe cel numit „Terafolio”.',
          ],
        },
        'Serverul folosește toate aceste date doar în memorie, cât durează sincronizarea (art. 6 alin. (1) lit. b) din GDPR). Nu le păstrăm și nu le scriem în jurnale. Datele de conectare rămân criptate pe dispozitivul tău și se șterg de acolo când te deconectezi. Evenimentele deja trimise rămân în calendarul tău până le ștergi.',
        'Folosim datele primite de la Google numai pentru sincronizarea pe care o ceri. Nu le vindem, nu le folosim pentru publicitate și nu le citește nicio persoană. Respectăm Google API Services User Data Policy, inclusiv cerințele de utilizare limitată („Limited Use”).',
        { sub: 'Sesiuni și evenimente de securitate' },
        'Pentru fiecare sesiune și pentru evenimentele de securitate (autentificări, schimbarea parolei, a 2FA sau a codurilor, închiderea sesiunilor) păstrăm adresa IP trunchiată, fără ultima parte, și tipul de browser și de sistem de operare. Le folosim ca să îți arătăm dispozitivele conectate și istoricul de securitate și ca să prevenim accesul neautorizat (art. 6 alin. (1) lit. b) și f) din GDPR). În mod obișnuit, sesiunile expiră după 30 de zile de inactivitate sau după cel mult 90 de zile. Dacă alegi să ținem minte dispozitivul, păstrăm opțiunea pentru acea sesiune. Sesiunea expiră după 30 sau 90 de zile de la autentificare, în funcție de alegere. Pentru „Mereu”, termenul este de 365 de zile și se reînnoiește când redeschizi aplicația online. Sesiunile se șterg la expirare sau la o zi după ce le închizi. Evenimentele de securitate se șterg după 90 de zile.',
        'Ca să limităm încercările repetate, de exemplu de ghicire a parolei, păstrăm temporar contoare legate de IP-ul trunchiat, de o amprentă a adresei de email, de cont sau de sesiune (art. 6 alin. (1) lit. f) din GDPR). Se șterg automat în cel mult două zile.',
        { sub: 'Emailuri despre cont' },
        'Îți trimitem doar emailuri legate de cont: codul de confirmare, codul de recuperare din kit (numai dacă bifezi această opțiune), coduri pentru recuperarea contului sau resetarea unui dispozitiv, anunțuri de securitate (parolă schimbată, fiecare conectare, împreună cu tipul browserului, resetarea 2FA) și anunțuri despre serviciu și despre documentele legale. Le trimitem prin Brevo (art. 6 alin. (1) lit. b) și f) din GDPR). Codurile de unică folosință expiră și se șterg automat.',
        'Codul de recuperare ți-l trimitem numai dacă bifezi această opțiune, la înregistrare sau când se generează unul nou, din Setări sau după recuperarea contului. Trece prin server doar cât durează trimiterea și nu îl păstrăm. Rămâne însă în căsuța ta de email și poate rămâne o vreme și în jurnalele Brevo. Salvează kitul, apoi șterge mesajul: dacă nu folosești 2FA, cine îți poate citi emailul poate deschide contul cu acest cod. Dacă nu bifezi, codul nu ajunge la noi și nici la Brevo.',
        { sub: 'Jurnale tehnice' },
        'Serverul web înregistrează, pentru fiecare cerere, adresa IP trunchiată, data și ora, adresa cererii fără parametri, rezultatul și tipul de browser. Aplicația înregistrează adresa, rezultatul și durata cererilor, fără IP sau email. Le folosim ca să asigurăm funcționarea și securitatea serviciului și ca să investigăm erorile (art. 6 alin. (1) lit. f) din GDPR). Jurnalele se rotesc automat: se păstrează cel mult 30 MB pentru fiecare componentă, iar înregistrările mai vechi se șterg.',
        { sub: 'Mesajele pe care ni le trimiți' },
        'Dacă ne scrii sau ne suni, folosim adresa de email ori numărul de telefon și conținutul mesajului ca să îți răspundem (art. 6 alin. (1) lit. b) și f) din GDPR). Păstrăm corespondența cel mult 2 ani de la ultimul mesaj, cu excepția situației în care ne este necesară pentru apărarea unui drept.',
        { sub: 'Copii de siguranță ale bazei de date' },
        'Facem copii de siguranță ale bazei de date, ca să putem reface serviciul după un incident (art. 6 alin. (1) lit. f) din GDPR). Copiile conțin datele de mai sus în aceeași formă ca pe server: conținutul dosarelor rămâne criptat, iar emailul și datele tehnice nu. Se păstrează 30 de zile, apoi se șterg.',
        { sub: 'După ștergerea contului' },
        'Datele contului se șterg imediat de pe server. Păstrăm doar amprentele sesiunilor șterse, fără email sau alt identificator, timp de 90 de zile sau până la expirarea sesiunii „Mereu” dacă aceasta este mai lungă (cel mult 365 de zile), ca celelalte dispozitive ale tale să afle că trebuie să își golească datele. Din copiile de siguranță, datele dispar în cel mult 30 de zile.',
        { sub: 'Vizitatori' },
        'Pe paginile publice, pe lângă jurnalele tehnice, numărăm afișările, apăsările pe butoanele de prezentare, tipurile de dispozitive, sursele de trafic și cererile roboților de căutare. Păstrăm doar totaluri, fără identificatori de vizitator (art. 6 alin. (1) lit. f) din GDPR).',
        { sub: 'Statistici de utilizare' },
        'Pentru a înțelege cum se navighează în aplicație, numărăm secvențe de două până la șase ecrane, de exemplu Bibliotecă → Dosar → Calendar. Browserul trimite doar categoriile ecranelor, fără cookie-uri sau identificator de sesiune. Nu păstrăm ordinea dintre secvențe și nu le asociem unui cont. După 90 de zile, păstrăm doar frecvența cumulată a fiecărei secvențe, fără dată.',
        'Pentru a îmbunătăți aplicația, urmărim și totalurile înregistrărilor, conectărilor, sincronizărilor și erorilor, precum și timpul de răspuns. Pe durata serviciului păstrăm aceste totaluri fără identificatori de vizitator sau de cont, IP-uri, adrese complete de pagini ori informații din dosare. Calculăm din datele conturilor numai câte sunt active, câte revin și cât spațiu ocupă împreună. Numai administratorul vede aceste statistici (art. 6 alin. (1) lit. f) din GDPR). Nu trimitem date către servicii externe de analiză.',
        'Dacă votezi ce vrei să îmbunătățim, păstrăm doar totalul pe zi și categorie. Un contor legat de cont ține minte că ai votat, fără categorie, ca să poți vota o dată la 24 de ore; se șterge în cel mult două zile.',
        { sub: 'Prezență în timp real' },
        'Pentru a vedea cum este folosit serviciul în acest moment, administratorul vede un număr temporar, ecranele vizibile, de exemplu „Calendar” sau „Dosar”, și de cât timp sunt deschise în vizita curentă (art. 6 alin. (1) lit. f) din GDPR). Panoul nu afișează emailul, IP-ul, adresa paginii, identitatea clienților sau conținutul dosarelor. Când sunt puține conturi conectate, administratorul poate deduce totuși cărui cont îi aparține un rând, comparându-l cu lista conturilor conectate.',
        'Fiecare filă folosește un identificator aleatoriu în memorie. Pentru conturile deblocate folosim sesiunea de autentificare existentă ca să numărăm o singură dată același cont pe mai multe dispozitive. Filele fără autentificare sunt numărate separat. La ascunderea filei, browserul anunță ieșirea. Datele de prezență se șterg din memorie după cel mult 40 de secunde de la ultimul semnal. Nu păstrăm un istoric al prezenței.',
        'Dacă browserul transmite Do Not Track sau Global Privacy Control, excludem cererile din contoarele statistice și din panoul de prezență. Jurnalele tehnice și datele de sesiune necesare funcționării serviciului rămân separate.',
      ],
    },
    {
      id: 'pacienti',
      title: 'Dacă ai primit un link de la terapeutul tău',
      blocks: [
        'Terapeutul tău este operatorul datelor din portal: hotărăște ce îți trimite, cât timp este valabil linkul și cum folosește răspunsurile tale, pe care le poate păstra în dosar. Cere-i terapeutului informații, o copie a datelor, corectarea sau ștergerea lor.',
        'Noi doar găzduim pagina și răspunsul, ca persoană împuternicită. Răspunsul se criptează în browserul tău. Îl pot deschide numai terapeutul tău și cine are atât linkul, cât și codul de acces, așa că nu le da altcuiva. Noi nu le putem citi și nu știm cine ești: nu îți cerem numele, emailul sau un cont.',
        'Pagina și răspunsul se șterg de pe server când terapeutul îți retrage accesul, când șterge dosarul sau, automat, după ce linkul expiră (7, 30 sau 90 de zile). Din copiile de siguranță dispar în cel mult 30 de zile. Portalul nu folosește cookie-uri, nu păstrează răspunsurile în browser și nu te include în statistici.',
        'Pentru funcționarea și securitatea serviciului răspundem noi (art. 6 alin. (1) lit. f) din GDPR). Serverul înregistrează cererile browserului tău: adresa IP trunchiată, fără ultima parte, data și ora, tipul de browser și rezultatul. Linkul și codul nu apar în jurnale. Jurnalele se rotesc automat, iar contoarele care limitează încercările de a ghici codul se șterg în cel mult două zile. Conexiunea trece prin Tailscale (vezi „Cui transmitem date”). Pentru aceste date ai drepturile de mai jos și ne poți scrie direct.',
        'Portalul nu este pentru urgențe. Terapeutul nu vede răspunsul pe loc. Dacă tu sau altcineva este în pericol, sună la 112.',
      ],
    },
    {
      id: 'dispozitiv',
      title: 'Ce păstrează aplicația pe dispozitivul tău',
      blocks: [
        'Ca să funcționeze și fără internet, aplicația păstrează în browser o copie criptată a datelor tale și, dacă setezi un PIN, cheia datelor protejată cu PIN-ul. Dacă alegi accesul fără PIN, în browser rămân o cheie locală și o copie criptată a cheii datelor, legată de sesiunea ta. Cât timp ai o sesiune validă și conexiune la internet, oricine are acces la acest browser poate deschide seiful printr-o apăsare. Folosește această opțiune doar pe un dispozitiv personal protejat.',
        'Dacă deblochezi seiful cu amprenta sau fața, verificarea o face dispozitivul tău. Datele biometrice nu ajung la noi și nici în aplicație. În browser rămân doar un identificator al cheii de acces și o copie criptată a cheii datelor.',
        'La ieșirea din cont, toate aceste date se șterg de pe dispozitiv. Rămân câteva preferințe de afișare, precum forma listei de dosare, vizualizarea calendarului și meniul restrâns, și o mențiune că pe dispozitiv a existat un cont, ca data viitoare să îți arătăm direct autentificarea.',
        'Folosim un singur cookie, strict necesar, pentru sesiunea de autentificare. Acesta este temporar, cu excepția cazului în care bifezi „Ține minte acest dispozitiv”. Atunci rămâne în browser pe durata aleasă mai sus, până la deconectare sau până când îl ștergi. Nu folosim cookie-uri de analiză sau de publicitate și nu încărcăm scripturi, fonturi sau alte resurse de la terți.',
      ],
    },
    {
      id: 'destinatari',
      title: 'Cui transmitem date',
      blocks: [
        'Nu vindem și nu închiriem date. Le transmitem doar:',
        {
          list: [
            'către Brevo (Sendinblue SAS, 9-17 rue Salneuve, 75017 Paris, Franța), care trimite emailurile despre cont în numele nostru și primește adresa ta de email și conținutul acestor emailuri, inclusiv codul de recuperare, dacă ai cerut să îl primești pe email;',
            'către Tailscale Inc. (SUA), prin a cărei rețea serverul este accesibil pe internet; Tailscale vede adresa IP și date tehnice despre conexiune, dar nu și conținutul, care rămâne criptat (TLS) până la server;',
            'către Apple (iCloud Mail), care ne găzduiește căsuța de email și primește mesajele pe care ni le trimiți pe email;',
            'către Google sau Apple, numai dacă îți conectezi calendarul: ora, durata și codul clientului din fiecare programare; acolo se aplică condițiile contului tău de la acel furnizor;',
            'autorităților publice, numai când legea ne obligă.',
          ],
        },
        'Serverul aplicației și baza de date se află în România, pe echipamente administrate de noi. Doar furnizorul are acces administrativ la ele.',
      ],
    },
    {
      id: 'transferuri',
      title: 'Transferuri în afara Spațiului Economic European',
      blocks: [
        'Tailscale Inc. are sediul în SUA. Transferul datelor de conexiune către Tailscale are la bază clauzele contractuale standard adoptate de Comisia Europeană (art. 46 alin. (2) lit. c) din GDPR), incluse în acordul de prelucrare a datelor al Tailscale. Ne poți cere o copie a acestor garanții.',
        'Dacă îți conectezi calendarul, Google sau Apple pot prelucra programările sincronizate și în afara SEE, potrivit condițiilor contului tău de la acel furnizor.',
        'Apple poate prelucra mesajele de email și în afara SEE, inclusiv în SUA, cu garanțiile descrise în propria politică de confidențialitate. Brevo este o societate din Uniunea Europeană și aplică garanțiile prevăzute de GDPR pentru eventualele transferuri ale furnizorilor săi.',
      ],
    },
    {
      id: 'drepturi',
      title: 'Drepturile tale',
      blocks: [
        'Potrivit art. 15–22 din GDPR, ai dreptul:',
        {
          list: [
            'să afli dacă îți prelucrăm datele și să primești o copie a lor;',
            'să ceri corectarea datelor inexacte;',
            'să ceri ștergerea datelor; contul îl poți șterge și singur, din Setări › Cont;',
            'să ceri restricționarea prelucrării;',
            'să primești datele într-un format structurat și să le transmiți altui operator; exporturile din aplicație (backup, PDF, calendar, CSV) îți oferă oricând datele tale;',
            'să nu faci obiectul unei decizii bazate exclusiv pe prelucrarea automată.',
          ],
        },
        { sub: 'Dreptul de a te opune' },
        'Te poți opune oricând, din motive legate de situația ta, prelucrării bazate pe interesul nostru legitim: datele despre folosirea contului, statisticile, prezența în timp real, jurnalele și contoarele. Pentru măsurarea timpului, statistici și prezență este suficient să activezi în browser Do Not Track sau Global Privacy Control. Pentru celelalte, scrie-ne; oprim prelucrarea, dacă nu avem motive legitime care prevalează, cum este securitatea serviciului.',
        { sub: 'Cum îți exerciți drepturile' },
        `Scrie-ne la ${t.contact.email}. Îți răspundem în cel mult o lună; pentru cereri complexe sau numeroase, termenul se poate prelungi cu încă două luni, iar în acest caz te anunțăm. Putem cere informații suplimentare ca să îți confirmăm identitatea.`,
        'Ai și dreptul să depui o plângere la Autoritatea Națională de Supraveghere a Prelucrării Datelor cu Caracter Personal (ANSPDCP), B-dul G-ral Gheorghe Magheru nr. 28-30, sector 1, cod poștal 010336, București, telefon 031.805.9211, email anspdcp@dataprotection.ro, www.dataprotection.ro.',
      ],
    },
    {
      id: 'securitate',
      title: 'Cum protejăm datele',
      blocks: [
        'Conținutul dosarelor se criptează pe dispozitivul tău cu AES-256-GCM, cu o cheie protejată de parola ta prin Argon2id și, separat, de codul de recuperare. Legătura cu serverul este criptată prin TLS. La înregistrare poți activa autentificarea în doi pași. O recomandăm înainte să introduci date despre pacienți. O poți activa și ulterior din setări. Adresele IP se păstrează trunchiate, iar jurnalele nu conțin parole, coduri sau conținutul dosarelor.',
        'Nicio măsură nu elimină complet riscurile. Siguranța datelor depinde și de tine: o parolă puternică, o căsuță de email protejată, dispozitive actualizate și blocate, backupuri păstrate în siguranță.',
      ],
    },
    {
      id: 'decizii',
      title: 'Decizii automate și profilare',
      blocks: [
        'Nu luăm decizii bazate exclusiv pe prelucrarea automată care să producă efecte juridice asupra ta și nu facem profilare. Scorurile scalelor, inclusiv ale chestionarelor completate de pacient în portal, se calculează pe dispozitivul tău și ajung la server doar criptate.',
      ],
    },
    {
      id: 'minori',
      title: 'Minori',
      blocks: [
        'Contul nu se adresează persoanelor sub 18 ani. Pentru datele clienților minori pe care un terapeut le introduce în dosare și pentru folosirea portalului de către minori răspunde terapeutul, ca operator.',
      ],
    },
    {
      id: 'incalcari',
      title: 'Incidente de securitate',
      blocks: [
        'Dacă un incident de securitate afectează datele tale, notificăm ANSPDCP în cel mult 72 de ore de la constatare, când legea o cere, și te anunțăm fără întârzieri nejustificate dacă incidentul poate prezenta un risc ridicat pentru drepturile tale.',
      ],
    },
    {
      id: 'modificari',
      title: 'Modificări ale politicii',
      blocks: [
        'Putem actualiza această politică. Data versiunii în vigoare apare la începutul documentului, iar despre schimbările importante te anunțăm prin email sau în aplicație.',
      ],
    },
    {
      id: 'contact',
      title: 'Contact',
      blocks: [`Pentru orice întrebare despre datele tale: ${CONTACT}.`],
    },
  ],
};

const dpa: LegalDoc = {
  title: t.legal.dpa,
  intro: [
    'Acest acord se încheie potrivit art. 28 din Regulamentul (UE) 2016/679 („GDPR”) și face parte din Termenii și condițiile Terafolio. Se aplică datelor personale ale clienților tăi și ale altor persoane, pe care le introduci în aplicație.',
    'Îl accepți împreună cu termenii, când îți creezi contul. Rămâne în vigoare cât timp ai cont și până la ștergerea completă a datelor.',
  ],
  sections: [
    {
      id: 'parti',
      title: 'Părțile și rolurile lor',
      blocks: [
        '„Operatorul” ești tu, utilizatorul care folosește Terafolio în activitatea profesională și stabilește scopurile și mijloacele prelucrării datelor clienților săi.',
        `„Persoana împuternicită” este ${PROVIDER}, care oferă Terafolio și găzduiește datele în formă criptată (${CONTACT}).`,
        'Termenii folosiți au înțelesul din GDPR.',
      ],
    },
    {
      id: 'obiect',
      title: 'Obiectul, natura și scopul prelucrării',
      blocks: [
        'Persoana împuternicită stochează datele Operatorului în formă criptată și le sincronizează între dispozitivele acestuia, ca Operatorul să poată folosi aplicația. Datele se criptează pe dispozitivele Operatorului, iar răspunsurile din portal, în browserul clientului. Persoana împuternicită nu păstrează cheile, nu poate citi conținutul stocat și nu îl prelucrează în niciun alt scop.',
        'Operațiunile efectuate de Persoana împuternicită sunt:',
        {
          list: [
            'primirea, stocarea, sincronizarea, copierea de siguranță și ștergerea datelor criptate;',
            'găzduirea paginii pe care Operatorul o publică în portal pentru un client și a răspunsului acestuia, ambele criptate;',
            'transmiterea programărilor către calendarul Google sau Apple, numai la cererea Operatorului, care își conectează singur calendarul;',
            'prelucrarea metadatelor tehnice necesare (mărimea, momentul modificării, numărul înregistrărilor, iar pentru portal, data expirării, numărul modificărilor și existența unui răspuns).',
          ],
        },
      ],
    },
    {
      id: 'durata',
      title: 'Durata prelucrării',
      blocks: [
        'Prelucrarea durează cât timp Operatorul are cont. După ștergerea contului, datele se șterg imediat de pe server, iar din copiile de siguranță ale bazei de date în cel mult 30 de zile.',
        'Pagina și răspunsul din portal se șterg de pe server când Operatorul retrage accesul, când șterge dosarul sau, automat, după expirarea invitației. O invitație este valabilă cel mult 90 de zile. Din copiile de siguranță, conținutul ei criptat dispare în cel mult 30 de zile.',
      ],
    },
    {
      id: 'date',
      title: 'Tipurile de date și categoriile de persoane vizate',
      blocks: [
        'Persoane vizate: clienții Operatorului și, după caz, aparținătorii lor sau alte persoane menționate în dosare.',
        'Tipuri de date, așa cum le introduce Operatorul: codul și numărul dosarului, numele clientului și alte date de identificare și de contact, dacă Operatorul alege să le introducă, programări, plăți, chitanțe cu numele plătitorului, protocoale și notițe de ședință, scale clinice, acorduri semnate și alte documente încărcate. Din portal: programările, orele propuse și cererile de programare, mesajele, fișele de lucru și răspunsurile clientului, inclusiv la chestionare. Ele pot include date privind sănătatea, care sunt categorii speciale de date (art. 9 din GDPR).',
        'Datele ajung la Persoana împuternicită criptate, cu o singură excepție. Dacă Operatorul își conectează calendarul Google sau Apple, ora, durata și codul clientului din fiecare programare trec necriptate prin memoria serverului, doar cât durează sincronizarea. Nu se păstrează și nu se scriu în jurnale. În rest, Persoana împuternicită vede doar metadatele tehnice.',
      ],
    },
    {
      id: 'instructiuni',
      title: 'Instrucțiunile Operatorului',
      blocks: [
        'Persoana împuternicită prelucrează datele numai pe baza instrucțiunilor documentate ale Operatorului: cele din acest acord și din termeni, precum și cele date prin folosirea funcțiilor aplicației (salvare, sincronizare, publicarea unei pagini în portal, retragerea accesului, conectarea calendarului Google sau Apple, export, ștergere).',
        'Dacă dreptul Uniunii sau dreptul român o obligă la o altă prelucrare, Persoana împuternicită îl informează pe Operator înainte, cu excepția cazului în care legea interzice informarea. Ea îl anunță imediat pe Operator dacă, în opinia sa, o instrucțiune încalcă GDPR sau alte dispoziții privind protecția datelor.',
      ],
    },
    {
      id: 'confidentialitate',
      title: 'Confidențialitate',
      blocks: [
        'Persoana împuternicită se asigură că persoanele autorizate să administreze serviciul s-au angajat să respecte confidențialitatea sau au o obligație legală de confidențialitate. În prezent, accesul administrativ îl are doar furnizorul.',
      ],
    },
    {
      id: 'securitate',
      title: 'Securitatea prelucrării',
      blocks: [
        'Persoana împuternicită aplică măsurile tehnice și organizatorice din Anexa 2, potrivit art. 32 din GDPR, și le poate îmbunătăți în timp, fără să reducă nivelul de protecție.',
        'Operatorul răspunde de securitatea propriilor dispozitive, a parolei, a codurilor de recuperare și de rezervă, precum și a backupurilor exportate.',
      ],
    },
    {
      id: 'subprocesatori',
      title: 'Alte persoane împuternicite (subprocesatori)',
      blocks: [
        'Operatorul îi dă Persoanei împuternicite o autorizare generală de a recurge la alte persoane împuternicite. Lista actuală se află în Anexa 1.',
        'Persoana împuternicită îl anunță pe Operator prin email cu cel puțin 14 zile înainte de a adăuga sau înlocui un subprocesator. În acest interval, Operatorul se poate opune din motive întemeiate privind protecția datelor; dacă nu găsim o soluție, Operatorul își poate exporta datele și poate închide contul.',
        'Google și Apple nu sunt subprocesatori pentru calendarul conectat. Operatorul îi alege și le trimite programările prin propriul cont, în condițiile pe care le-a acceptat la acel furnizor.',
        'Persoana împuternicită impune subprocesatorilor, prin contract, obligații de protecție a datelor echivalente cu cele din acest acord și răspunde față de Operator pentru îndeplinirea obligațiilor lor, potrivit art. 28 alin. (4) din GDPR.',
      ],
    },
    {
      id: 'drepturi',
      title: 'Cererile persoanelor vizate',
      blocks: [
        'Operatorul răspunde cererilor clienților săi (acces, rectificare, ștergere, restricționare, portabilitate, opoziție) cu ajutorul funcțiilor aplicației: vizualizare, modificare, export PDF și backup, retragerea accesului la portal, ștergere.',
        'Persoana împuternicită nu poate citi datele, dar îl ajută pe Operator cu măsurile tehnice disponibile. Dacă primește direct o cerere de la o persoană vizată, o transmite Operatorului fără întârziere și nu îi răspunde pe fond.',
      ],
    },
    {
      id: 'asistenta',
      title: 'Asistență pentru obligațiile Operatorului',
      blocks: [
        'Ținând seama de natura prelucrării și de informațiile de care dispune, Persoana împuternicită îl ajută pe Operator să își îndeplinească obligațiile privind securitatea prelucrării, notificarea încălcărilor securității datelor, evaluarea impactului asupra protecției datelor și consultarea prealabilă a autorității (art. 32–36 din GDPR), în special prin informațiile din acest acord și din anexe.',
      ],
    },
    {
      id: 'incalcari',
      title: 'Încălcarea securității datelor',
      blocks: [
        'Persoana împuternicită îl notifică pe Operator fără întârzieri nejustificate, dacă este posibil în cel mult 48 de ore de la constatarea unei încălcări a securității datelor care îl privesc, ca Operatorul să își poată îndeplini obligațiile prevăzute la art. 33 și 34 din GDPR.',
        'Notificarea descrie, în măsura în care informațiile sunt disponibile, natura încălcării, categoriile și numărul aproximativ al persoanelor și al înregistrărilor afectate, consecințele probabile și măsurile luate sau propuse. Informațiile care nu sunt disponibile imediat se transmit ulterior, pe etape.',
        'Datele clienților stocate pe server sunt criptate cu chei pe care Persoana împuternicită nu le păstrează, așa că accesul neautorizat la ele nu le dezvăluie, în sine, conținutul. Fac excepție datele aflate în tranzit în acel moment: programările sincronizate cu Google sau Apple și codul de recuperare, dacă Operatorul a cerut să îl primească pe email. Notificarea precizează dacă au fost afectate și acestea.',
      ],
    },
    {
      id: 'stergere',
      title: 'Ștergerea și returnarea datelor',
      blocks: [
        'Operatorul își poate exporta oricând datele (backup criptat, PDF, calendar, CSV), inclusiv înainte de încetarea contractului. Exportul este modul în care datele îi sunt returnate, pentru că doar Operatorul le poate decripta.',
        'La ștergerea unui dosar, chitanțele emise pentru el rămân în contul Operatorului, cu numele plătitorului, pentru că Operatorul are obligația legală de a le păstra. Se șterg odată cu contul; înainte de aceasta, Operatorul le exportă.',
        'La ștergerea contului sau la încetarea contractului, Persoana împuternicită șterge datele de pe server imediat, iar din copiile de siguranță în cel mult 30 de zile, cu excepția cazului în care legea impune păstrarea lor. Odată cu ele se șterg și invitațiile din portal, împreună cu răspunsurile.',
        'Programările trimise în calendarul Google sau Apple rămân în contul Operatorului de la acel furnizor. Operatorul le șterge de acolo.',
      ],
    },
    {
      id: 'audit',
      title: 'Informații și audit',
      blocks: [
        'Persoana împuternicită pune la dispoziția Operatorului toate informațiile necesare pentru a demonstra respectarea art. 28 din GDPR, inclusiv evidența activităților de prelucrare prevăzută la art. 30 alin. (2).',
        'Operatorul sau un auditor mandatat de el și obligat la confidențialitate poate efectua un audit, inclusiv o inspecție, cu o notificare de cel puțin 30 de zile, cel mult o dată pe an, cu excepția cazurilor în care o autoritate o cere sau a avut loc o încălcare a securității datelor. Auditul se face pe cheltuiala Operatorului, nu poate da acces la datele altor utilizatori și nu poate afecta securitatea serviciului.',
      ],
    },
    {
      id: 'transferuri',
      title: 'Transferuri în afara SEE',
      blocks: [
        'Datele criptate sunt stocate în România. Tailscale Inc. (SUA), prin care trece conexiunea la server, vede doar date tehnice despre conexiune, nu și conținutul; transferul acestor date are la bază clauzele contractuale standard ale Comisiei Europene. Persoana împuternicită nu transferă datele în afara SEE decât în condițiile art. 44–49 din GDPR.',
        'Dacă Operatorul își conectează calendarul, Google sau Apple pot prelucra programările și în afara SEE. Transferul are loc la cererea Operatorului, prin contul lui, cu garanțiile oferite de acel furnizor.',
      ],
    },
    {
      id: 'raspundere',
      title: 'Răspundere și dispoziții finale',
      blocks: [
        'Fiecare parte răspunde potrivit art. 82 din GDPR. În relația dintre părți, limitările răspunderii din termeni se aplică în măsura permisă de lege.',
        'Dacă acest acord și termenii nu concordă, pentru protecția datelor prevalează acest acord. Acordul se modifică la fel ca termenii, cu notificare prealabilă.',
      ],
    },
  ],
  annexes: [
    {
      id: 'anexa-1',
      title: 'Anexa 1. Subprocesatori',
      blocks: [
        {
          list: [
            'Tailscale Inc., SUA: face serverul accesibil pe internet (Tailscale Funnel). Vede adresele IP și date tehnice despre conexiuni, nu și conținutul, criptat prin TLS până la server. Garanții: acordul de prelucrare a datelor al Tailscale, cu clauzele contractuale standard ale Comisiei Europene.',
          ],
        },
        'Brevo (Sendinblue SAS, Franța) trimite doar emailurile despre contul Operatorului, precum codurile de confirmare și anunțurile de securitate. Aceste emailuri nu conțin date ale clienților, așa că Brevo nu este subprocesator pentru datele din acest acord; prelucrarea lor este descrisă în Politica de confidențialitate.',
        'Numai dacă Operatorul bifează această opțiune, unul dintre emailuri conține codul de recuperare al contului. Brevo nu are acces la datele criptate, dar codul rămâne în căsuța de email a Operatorului. Operatorul își protejează căsuța de email și șterge mesajul după ce salvează kitul de recuperare.',
      ],
    },
    {
      id: 'anexa-2',
      title: 'Anexa 2. Măsuri tehnice și organizatorice',
      blocks: [
        {
          list: [
            'Criptare de la un capăt la altul: conținutul se criptează pe dispozitivul Operatorului cu AES-256-GCM; cheia datelor este protejată de parolă prin Argon2id (cu cel puțin 64 MiB de memorie) și, separat, de codul de recuperare. Persoana împuternicită nu păstrează cheile.',
            'Codul de recuperare se generează pe dispozitivul Operatorului și nu ajunge la server decât dacă Operatorul cere să îl primească pe email. Atunci trece prin server doar cât durează trimiterea și nu se păstrează.',
            'Portal: pagina și răspunsul se criptează cu o cheie derivată din link și din codul de acces, pe care serverul nu le primește. Încercările sunt limitate, iar invitațiile expiră.',
            'Autentificare în doi pași opțională la înregistrare, coduri de rezervă păstrate doar ca amprente, sesiuni cu expirare (implicit după 30 de zile de inactivitate, cel mult 90 de zile, sau, la cerere, după 30 ori 90 de zile fixe sau 365 de zile cu reînnoire la acces) și închiderea sesiunilor de pe alte dispozitive.',
            'Conexiuni criptate prin TLS, cookie de sesiune protejat (Secure, HttpOnly) și reguli stricte de securitate a conținutului în browser.',
            'Calendar Google sau Apple: autorizarea se păstrează criptată pe dispozitivul Operatorului, iar serverul o folosește doar în memorie, pe durata sincronizării.',
            'Limitarea încercărilor de autentificare și izolarea datelor fiecărui cont în baza de date.',
            'Minimizarea datelor: adrese IP trunchiate, jurnale fără parole, coduri, adrese de email sau conținut, rotite automat, și ștergerea automată a datelor expirate.',
            'Copii de siguranță ale bazei de date, păstrate 30 de zile, în care conținutul clinic rămâne criptat.',
            'Acces administrativ la server numai pentru furnizor.',
          ],
        },
      ],
    },
  ],
};

export const LEGAL_DOCS: Record<LegalDocId, LegalDoc> = {
  termeni: terms,
  confidentialitate: privacy,
  'acord-prelucrare': dpa,
};
