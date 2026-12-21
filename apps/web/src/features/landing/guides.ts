export const guides = {
  protocol: {
    title: 'Cum completezi protocolul ACCPI de ședință',
    description:
      'Deschide o ședință în dosarul clientului, completează cele cinci secțiuni ACCPI și exportă protocolul în format PDF A4 din Terafolio.',
    sections: [
      [
        'Pornește din dosarul clientului',
        'În Bibliotecă, deschide dosarul și alege „Ședință nouă”. Verifică data și codul clientului. Numărul protocolului ține de toate ședințele cabinetului, iar numărul ședinței se raportează doar la dosarul deschis.',
      ],
      [
        'Completează cele cinci secțiuni',
        'Începe cu starea clientului la sosire. Notează tema care se conturează și ce ați lucrat împreună. În a patra casetă descrie intervențiile tale. În ultima, consemnează ce ai reținut și ce vrei să urmărești data viitoare. Câmpurile se extind pe măsură ce scrii.',
      ],
      [
        'Revino la o ședință în lucru',
        'Dacă mai ai de completat, alege „Salvează și închide”. Găsești protocolul în fila Ședințe. O ședință goală, închisă fără finalizare, se elimină automat.',
      ],
      [
        'Păstrează sau tipărește o copie',
        'Folosește exportul PDF pentru o copie A4. Verifică documentul înainte să îl partajezi. Fișierul exportat poate fi citit și în afara seifului Terafolio.',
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
        'În Calendar, alege „Programare”, apoi clientul, data, ora și durata. Dacă pornești din fila Programări a dosarului, clientul este deja selectat.',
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
        'Exportă calendarul',
        'Alege „Exportă .ics” și importă fișierul în aplicația de calendar. Titlurile folosesc numărul dosarului, fără numele clientului. Exportul este o copie la momentul descărcării. Modificările ulterioare rămân în Terafolio.',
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
] as const;
