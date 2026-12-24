# Operarea cabinetului în Beta

Accesul rămâne gratuit. Nu se colectează date de plată. Înainte de orice abonament se vor testa separat prețurile, facturarea, anularea și menținerea accesului la export după expirare. Nu limitați accesul la dosarele existente pe baza statisticilor.

## Verificarea unui backup pe calculatorul cu Docker și Funnel

Comanda `node scripts/verify-backup.mjs terafolio-AAAA-LL-ZZ_HHmm.dump` primește doar numele unei arhive de încredere din `terafolio-server/backups`. Folosește imaginea locală a serverului PostgreSQL și un container temporar fără rețea, cu directoare de date în memorie și parole aleatorii. Verifică restaurarea într-o singură tranzacție, existența migrărilor și a regulilor de izolare pe rânduri și legăturile dintre conturi, înregistrări și fișiere. Containerul de test este eliminat după verificare. Rezultatul nu dovedește decriptarea pe dispozitivul terapeutului. Pentru aceasta se testează separat exportul și importul din aplicație cu date fictive.

Pentru instalarea locală copiați versiunea verificată a scriptului în `terafolio-server/verify-backup.mjs`, lângă scriptul de backup. Apelați-o cu numele arhivei după scriere și înaintea rotației. Nu utilizați o versiune neverificată dintr-o ramură de lucru pentru o sarcină programată. Dacă verificarea eșuează, păstrați copiile anterioare, verificați spațiul Docker (limita de test este 2 GiB), starea PostgreSQL și ultima rulare a sarcinii de backup. Nu restaurați în baza de producție la un test.

## Copie secundară opțională

Pentru o destinație separată aprobată, setați împreună `TERAFOLIO_BACKUP_SECONDARY` (director montat cu suport pentru hard link), `TERAFOLIO_BACKUP_CERT` (certificat public PEM al destinatarului) și, dacă este necesar, `TERAFOLIO_OPENSSL` (calea completă către OpenSSL 3). Păstrați cheia privată pe un dispozitiv separat. După o restaurare reușită, scriptul produce un fișier CMS binar criptat cu AES-256-GCM. Nu suprascrie o copie existentă. Testați recuperarea pe dispozitivul separat cu `openssl cms -decrypt -inform DER -binary -in arhiva.dump.cms -inkey cheia.pem -recip certificat.pem -out restaurare.dump` și verificați rezultatul înainte să îl utilizați. Administrați retenția și controlul accesului și pe destinația secundară. Fără aceste valori nu se scrie nicio copie externă.

## Verificări după actualizare

- Verificați pagina de stare, ruta publică `/api/healthz`, accesul refuzat la statisticile private fără sesiune și disponibilitatea copiei de rezervă.
- Verificați rezultatul testelor Chromium și WebKit, inclusiv reconectarea după o editare offline, recuperarea unei programări și salvarea unui protocol.
- Consultați rata erorilor de sincronizare și a răspunsurilor de server 5xx. Corelați cu ultima versiune și reproduceți problemele pe conturi fictive. Nu atașați conținut clinic mesajelor de feedback.
- Pentru revenire păstrați imaginile precedente ale API și Caddy. Dacă s-a modificat schema, verificați compatibilitatea înainte de revenire și nu înlocuiți baza activă cu o copie veche.
