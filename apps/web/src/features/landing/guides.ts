export const resources = {
  demo: {
    title: 'Încearcă Terafolio fără cont',
    description:
      'Deschide un dosar fictiv, completează protocolul ACCPI și verifică agenda. Folosește doar exemple inventate. Modificările dispar când ieși din demo.',
  },
  help: {
    title: 'Cu ce te putem ajuta?',
    description:
      'Caută în ghidurile Terafolio și în răspunsurile la întrebările frecvente despre dosare, ședințe, programări și lucrul fără internet.',
  },
  updates: {
    title: 'Ce e nou în Terafolio',
    description:
      'Descoperă noutățile pentru cabinet și încearcă funcțiile Terafolio pe telefon sau pe calculator.',
  },
  status: {
    title: 'Starea serviciului Terafolio',
    description:
      'Verifică dacă serverul Terafolio răspunde de pe acest dispozitiv și află ce poți face când conexiunea este întreruptă.',
  },
} as const;

export const guides = {
  protocol: {
    title: 'Cum completezi protocolul ACCPI de ședință',
    description:
      'Deschide o ședință în dosarul clientului, completează cele cinci secțiuni ACCPI și exportă protocolul în format PDF A4 din Terafolio.',
    sections: [
      [
        'Pornește din dosarul clientului',
        'În Astăzi, alege „Începe ședința” pentru programarea care urmează sau deschide dosarul din Bibliotecă și alege „Ședință nouă”. Verifică data și codul clientului. Numărul protocolului ține de toate ședințele cabinetului, iar numărul ședinței se raportează doar la dosarul deschis.',
      ],
      [
        'Completează cele cinci secțiuni',
        'Începe cu starea clientului la sosire. Notează tema care se conturează și ce ați lucrat împreună. În a patra casetă descrie intervențiile tale. În ultima, consemnează ce ai reținut și ce vrei să urmărești data viitoare. Câmpurile se extind pe măsură ce scrii.',
      ],
      [
        'Revino la o ședință în lucru',
        'Tot ce scrii se salvează singur. Dacă mai ai de completat, apasă săgeata din colțul barei ca să revii la dosar, apoi reia protocolul din fila Ședințe. O ședință lăsată goală se elimină automat.',
      ],
      [
        'Păstrează sau tipărește o copie',
        'Încheie ședința, apoi folosește exportul PDF de sub protocol pentru o copie A4. Verifică documentul înainte să îl partajezi. Fișierul exportat poate fi citit și în afara seifului Terafolio.',
      ],
    ],
  },
  calendar: {
    title: 'Cum organizezi programările recurente în cabinet',
    description:
      'Planifică ședințe săptămânale sau la două săptămâni, modifică o apariție și exportă un calendar fără numele clienților.',
    sections: [
      [
        'Alege intervalul',
        'În Calendar, alege „Programare”, apoi clientul, data, ora și durata. Pe un ecran lat, în vederea Săptămână, poți apăsa direct pe ora liberă. Dacă pornești din dosar, din „Mai multe”, apoi Programări, clientul este deja selectat.',
      ],
      [
        'Stabilește ritmul',
        'Pentru o întâlnire în fiecare marți la aceeași oră, alege repetarea săptămânală. Pentru întâlniri din două în două marți, alege repetarea la două săptămâni. Verifică următoarele date în Agendă.',
      ],
      [
        'Gestionează o excepție',
        'Dacă o ședință a fost anulată, deschide programarea respectivă și schimbă-i starea. Așa păstrezi istoricul anulărilor. Pentru o intrare adăugată din greșeală, glisează spre stânga în Agendă și verifică data înainte să confirmi ștergerea.',
      ],
      [
        'Amintește-le clienților de ședință',
        'În Astăzi, la „Mementouri pentru mâine”, apasă WhatsApp în dreptul clientului. Mesajul este deja scris. În WhatsApp alegi destinatarul și confirmi trimiterea. Pentru SMS sau email, copiază mementoul. Aplicația ține minte pentru cine l-ai pregătit.',
      ],
      [
        'Exportă calendarul',
        'Alege „Exportă .ics” (pe telefon, din meniul cu trei puncte) și importă fișierul în aplicația de calendar. Titlurile folosesc numărul dosarului, fără numele clientului. Exportul este o copie la momentul descărcării. Modificările ulterioare rămân în Terafolio.',
      ],
    ],
  },
  offline: {
    title: 'Cum lucrezi cu dosare criptate fără internet',
    description:
      'Pregătește accesul offline pe telefon sau calculator, verifică sincronizarea și păstrează o copie de siguranță criptată a dosarelor.',
    sections: [
      [
        'Pregătește dispozitivul cât ai internet',
        'Autentifică-te pe dispozitivul personal pe care vei lucra. Așteaptă sincronizarea, setează un PIN local în Setări și verifică dosarele de care ai nevoie. Un dispozitiv nou are nevoie de internet la prima conectare.',
      ],
      [
        'Deschide seiful cu PIN-ul local',
        'Poți lucra cu datele sincronizate deja pe dispozitiv. Un document care nu a fost descărcat poate necesita reconectarea. Păstrează datele site-ului în browser până termini sincronizarea.',
      ],
      [
        'Verifică salvarea după reconectare',
        'Redeschide aplicația cu internet și urmărește indicatorul de salvare. Dacă ai editat același dosar pe două dispozitive, verifică versiunile înainte să rezolvi conflictul.',
      ],
      [
        'Fă o copie separată',
        'În Setări, la Backup, descarcă o copie criptată și păstrează parola separat. Sincronizarea propagă inclusiv ștergerile. O copie anterioară îți permite să revii la datele din momentul exportului.',
      ],
    ],
  },
  payments: {
    title: 'Cum ții evidența plăților pentru ședințele de psihoterapie',
    description:
      'Urmărește încasările și restanțele cabinetului, marchează ședințele pro bono și exportă situația lunară în format CSV din Terafolio.',
    sections: [
      [
        'Stabilește tariful în dosar',
        'În dosar, deschide „Mai multe”, apoi Date generale, și completează tariful obișnuit în lei. Când deschizi o ședință, verifică suma și ajusteaz-o dacă ați convenit un tarif diferit pentru acea întâlnire.',
      ],
      [
        'Înregistrează plata',
        'La încheierea ședinței alege „Plătită” și metoda de plată. Dacă urmează să încasezi banii, păstrează „Neplătită”, iar suma apare la „De încasat”, în Astăzi și în dosar. Pentru o ședință oferită gratuit, alege „Pro bono” ca să o deosebești de o restanță.',
      ],
      [
        'Verifică luna și exportă',
        'În Rapoarte, deschide Încasări și selectează luna. Filtrează după ședințele neplătite și actualizează sumele încasate între timp. Pentru o singură lună, alege „Exportă luna (CSV)”.',
      ],
      [
        'Emite chitanța pentru banii primiți cash',
        'Lângă o ședință plătită cash apasă „Chitanță”, verifică numele plătitorului și emite. Numărul se dă automat, iar PDF-ul are două exemplare pe o foaie. O chitanță emisă nu se șterge și nu se modifică, doar se anulează. Terafolio nu emite facturi și nu trimite nimic la ANAF: pentru facturi folosește un program de facturare și stabilește cu contabilul când îți trebuie.',
      ],
    ],
  },
  scales: {
    title: 'Cum urmărești evoluția scorurilor PHQ-9 și GAD-7',
    description:
      'Alege scala potrivită cazului, înregistrează evaluarea în dosarul clientului și compară în timp scorurile de pe aceeași scală în Terafolio.',
    sections: [
      [
        'Deschide o evaluare',
        'În dosarul clientului, alege „Scale & Evoluție”, apoi „Evaluare nouă”. Selectează scala potrivită cazului și verifică data evaluării înainte să introduci scorul.',
      ],
      [
        'Trimite chestionarul acasă',
        'Pacientul poate completa singur PHQ-9, GAD-7, WHO-5, CORE-10 sau YP-CORE, pe telefonul lui. În dosar, deschide „Mai multe”, apoi „Portal pacient”, bifează ce se potrivește cazului și creează invitația. Trimite linkul, iar codul de acces spune-l separat. Răspunsul apare în Astăzi, cu scorul calculat, și îl adaugi în dosar cu o apăsare. Aplicația nu te alertează dacă răspunsul arată un risc, așa că stabilește din timp cu pacientul pe cine sună într-o urgență.',
      ],
      [
        'Alege scala după caz',
        'PHQ-9 urmărește depresia, iar GAD-7 anxietatea. WHO-5 măsoară pe scurt starea de bine, orice temă ai lucra. CORE-10 arată starea generală și progresul de la o ședință la alta, iar YP-CORE face același lucru pentru adolescenți de 11–16 ani.',
      ],
      [
        'Compară evaluările',
        'După cel puțin două evaluări pe aceeași scală, selecteaz-o în grafic. Verifică datele și observațiile pentru punctele pe care vrei să le discuți la următoarea ședință.',
      ],
    ],
  },
  supervision: {
    title: 'Cum pregătești un rezumat de caz pentru supervizare',
    description:
      'Marchează dosarele și ședințele pentru supervizare, alege protocoalele relevante și pregătește un rezumat de caz în format PDF A4.',
    sections: [
      [
        'Marchează dosarul și ședințele',
        'În dosar, deschide „Mai multe” și alege „Marchează dosarul pentru supervizare” pentru a regăsi cazul în filtrul de supervizare din Bibliotecă. Marchează separat ședințele pe care vrei să le discuți și finalizează protocoalele pe care le vei include.',
      ],
      [
        'Alege ce intră în rezumat',
        'Tot din „Mai multe”, deschide „Rezumat de caz PDF”. Alege ședințele marcate sau toate ședințele finalizate. Poți include planul terapeutic și evoluția scalelor. Verifică numărul de protocoale din rezumat.',
      ],
      [
        'Recitește înainte de a trimite',
        'Verifică motivul prezentării, planul și notițele din protocoale. Elimină nume, adrese sau alte detalii care ar putea identifica persoana. Generează PDF-ul și citește fișierul înainte de a-l folosi la supervizare.',
      ],
    ],
  },
} as const;

export type GuideId = keyof typeof guides;
export const guideIds = Object.keys(guides) as GuideId[];
export const questions = [
  [
    'Ce este Terafolio?',
    'Terafolio este o aplicație web în limba română pentru psihoterapeuți. Reunește dosarele clienților, protocoalele ACCPI, programările, plățile și scalele clinice.',
  ],
  [
    'Cât costă?',
    'În perioada beta, toate funcțiile sunt gratuite. Pentru înregistrare ai nevoie de o adresă de email.',
  ],
  [
    'Trebuie să introduc numele clientului?',
    'Nu. Poți identifica dosarul printr-un cod de până la patru caractere. Dacă alegi să adaugi un nume, acesta se criptează pe dispozitiv împreună cu dosarul.',
  ],
  [
    'Pot folosi același cont pe telefon și pe calculator?',
    'Da. Autentifică-te pe fiecare dispozitiv și lasă datele să se sincronizeze. Pentru deblocare fără internet, configurează un PIN separat pe fiecare dispozitiv.',
  ],
  [
    'Cum aflu că mi-a răspuns un pacient?',
    'Răspunsul din portal te așteaptă în Astăzi, iar în meniu rămâne un punct până îl marchezi ca citit. Trebuie să deschizi aplicația: nu trimitem notificări, SMS-uri sau emailuri.',
  ],
  [
    'Cum găsesc ceva ce am scris într-o ședință?',
    'Deschide căutarea rapidă și scrie unul sau mai multe cuvinte, cu sau fără diacritice. Găsești pasajul în protocoale, în notițe, în motivul prezentării și în planul terapeutic. Căutarea se face pe dispozitivul tău.',
  ],
  [
    'Are aplicația un model de acord terapeutic?',
    'Da. În dosar, la „Mai multe”, găsești acordul terapeutic și informarea despre date, completate cu ce ai scris deja. Le descarci în PDF, le tipărești și notezi când au fost semnate. Textul este un model: adaptează-l în Setări și arată-l unui jurist înainte să îl folosești.',
  ],
] as const;
