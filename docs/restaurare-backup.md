# Restaurarea unui backup al serverului

Un backup al serverului (`.dump`) duce înapoi toate conturile odată: dosarele, dar și parolele, 2FA, invitațiile și răspunsurile pacienților. Ce au lucrat utilizatorii după ora lui rămâne numai pe dispozitive și se aduce înapoi la pasul 4. Răspunsurile trimise de pacienți după acea oră se pierd.

| Ce s-a întâmplat                                              | Ce faci                                                                                |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Baza de date s-a pierdut sau s-a stricat                      | [Restaurezi serverul](#restaurarea-serverului)                                         |
| Muți serverul sau îl instalezi din nou                        | Pregătești [noul server](#pe-un-server-nou), apoi restaurezi                           |
| Un dosar, o ședință sau un document a fost șters din greșeală | [Aduci înapoi doar acel lucru](#doar-ceva-șters-din-greșeală), fără să atingi serverul |
| Ai restaurat și vrei înapoi baza dinainte                     | [Te întorci la ea](#întoarcerea-la-baza-dinainte), cât timp nu ai șters-o              |
| Ai restaurat un fișier greșit                                 | [Pui fișierul bun în locul lui](#ai-restaurat-un-fișier-greșit)                        |

## Restaurarea serverului

Backup-ul intră într-o bază nouă, alături de cea de acum. Cea de acum se păstrează până la pasul 5.

Comenzile folosesc `C` și `F`. Setează-le în fiecare terminal nou, din folderul proiectului.

Pe calculatorul personal, din Git Bash (PowerShell nu acceptă `<`):

```sh
C="docker compose -f docker-compose.prod.yml -f docker-compose.funnel.yml --env-file terafolio-server/.env -p terafolio"
F=terafolio-server/backups/terafolio-AAAA-LL-ZZ_HHmm.dump
```

Pe un VPS, după ce ai decriptat backup-ul ca în [`SECURITY-CHECKLIST.md`](SECURITY-CHECKLIST.md#6-test-de-restaurare-lunar):

```sh
C="docker compose -f docker-compose.prod.yml"
F=db.dump
```

### Pe un server nou

Dacă muți serverul sau îl instalezi din nou, pregătește-l de la A la E, apoi treci la pasul 1.

**A. Programele și codul.** Pe un VPS, fă numai instalarea programelor și descărcarea codului din [`README.ro.md`](../README.ro.md#producție-vps-în-ue). Pe calculatorul personal, instalează Docker Desktop, Git, Node.js 26 și Tailscale, apoi descarcă codul cu `git clone https://github.com/iulian880/terafolio.git`. Nu genera secrete și nu rula „Pornire”. Fișierul `.env` vine de pe vechiul server, iar aplicația nu se mai poate conecta la o bază pornită întâi cu alte parole.

**B. Adresa.** Păstreaz-o dacă poți, pentru că datele de pe dispozitive țin de ea. Pe un VPS, mută înregistrarea DNS înainte de pasul 3. La Tailscale, redenumește vechiul calculator și dă-i celui nou numele lui, înainte de punctul E.

Dacă adresa se schimbă, aplicația pornește goală pe fiecare dispozitiv și ia datele de pe server. Atunci:

- fiecare utilizator exportă de la adresa veche, ca la pasul 1, după ce toate dispozitivele lui arată „Sincronizat”;
- dacă vechiul server nu mai merge, aplicația de la adresa veche se deschide în continuare cu PIN-ul, fără internet. Exportul reușește numai pe un dispozitiv care are toate documentele din dosare. Ce nu se poate exporta și ce a rămas nesincronizat pe celelalte dispozitive se trece de mână la adresa nouă;
- pasul 4 se face la adresa nouă, fără punctul 3. Aplicația de la adresa veche se șterge de pe un dispozitiv abia după ce dosarele de pe el au fost comparate cu cele de la adresa nouă;
- toate invitațiile în portal se trimit din nou;
- adresa de redirecționare la Google se schimbă, ca în [`calendar-portal.md`](calendar-portal.md#activarea-google-pentru-administrator).

**C. Vechiul server, dacă încă merge.** Oprește aplicația pe el și fă un backup nou:

```sh
$C stop api
$C exec -T postgres pg_dump -U postgres -d postgres --format=custom > mutare.dump
```

Copiază fișierul pe noul server, pune-i numele la `F` și nu mai porni aplicația pe cel vechi. Dacă adresa rămâne aceeași, nu se pierde nimic: sari peste pașii 1 și 4, dar verifică dosarele înainte de pasul 5.

**D. Fișierele care nu sunt în backup.** Copiază-le de pe vechiul server și ține o copie a lor și în alt loc:

- pe un VPS: `.env`, `backup.pub` și, pentru Google Calendar, `terafolio-server/integrations/google-calendar.json`. Pune la loc și comanda din cron pentru [backup-ul zilnic](SECURITY-CHECKLIST.md#5-backup-urile-bazei-de-date);
- pe calculatorul personal: tot folderul `terafolio-server`, cu `.env`, scriptul de backup, backup-urile și fișierul pentru Google, dar fără `auto-publish.json`. Creează din nou în Windows sarcina programată „Terafolio - backup zilnic”: în fiecare zi la 03:00, cu opțiunea de a rula cât mai curând după o pornire ratată, `powershell.exe -NoProfile -ExecutionPolicy Bypass -File` și calea completă a lui `backup.ps1`. După pasul 3, activează Google cu `node scripts/configure-google-calendar.mjs`.

În `.env`, schimbă `TERAFOLIO_DOMAIN` numai dacă adresa este alta. Numai dacă `.env` nu mai există nicăieri, fă altul, cu secrete noi, ca în README. Backup-ul se restaurează și așa, dar conturile cu 2FA intră abia după ce își resetează 2FA, ceea ce durează 7 zile, iar invitațiile în portal nu se mai deschid: fiecare terapeut le retrage și creează altele.

**E. Baza de date.** Pe calculatorul personal, creează întâi volumele și deschide adresa publică. Volumele care există deja nu se schimbă, iar la adresă nu răspunde nimic până la pasul 3:

```sh
for v in pgdata caddy_data caddy_config calendar_config; do docker volume create terafolio_$v; done
tailscale funnel --bg --proxy-protocol=2 --tls-terminated-tcp=443 tcp://127.0.0.1:8080
```

Peste tot, pornește numai baza de date:

```sh
$C up -d --wait postgres
```

### 1. Salvează ce s-a lucrat după backup

Dacă aplicația încă merge, fiecare utilizator, de pe dispozitivul folosit ultimul:

1. citește răspunsurile primite de la pacienți și adaugă chestionarele în dosar, pentru că răspunsurile nu intră în fișierul de mai jos;
2. după ce apare „Sincronizat”, își face un backup din aplicație: Setări → Backup → „Exportă backup”.

De aici până la sfârșitul pasului 4 nu mai lucrați în aplicație. Pe celelalte dispozitive țineți-o închisă până la punctul 3 al pasului 4: ce au nesincronizat ar ajunge pe server înainte de import, iar „Înlocuiește tot” l-ar șterge.

Dacă aplicația nu mai merge, faceți backup-ul din aplicație imediat după pasul 3, de pe dispozitivul folosit ultimul cât timp serverul încă mergea. Atunci:

- În loc de „Sincronizat” poate rămâne „Eroare de sincronizare · Reîncearcă”. Exportați așa: modificările de pe acel dispozitiv intră în fișier. Pe telefon, starea se vede dacă atingi punctul colorat din partea de sus.
- Dacă exportul se oprește la un document care „nu mai este pe server”, caută-l întâi pe celelalte dispozitive: de obicei a fost adăugat după backup, de pe unul dintre ele. Oprește internetul acolo (modul avion), deblochează aplicația cu PIN-ul, descarcă documentul și închide aplicația înainte să pornești la loc internetul. Fără PIN, autentifică-te cu parola și notează-ți ce s-a lucrat numai acolo, pentru că „Înlocuiește tot” poate șterge și de acolo. Apoi, pe dispozitivul de pe care faci backup-ul, șterge documentul din dosar, adaugă-l din nou, dacă l-ai găsit, și reia exportul.
- Cine și-a făcut contul după backup nu mai poate intra. Pe dispozitivul lui, oprește internetul (modul avion), deschide aplicația, deblocheaz-o cu PIN-ul și exportă de acolo. Fără PIN, scoate-i datele din baza dinainte, dacă era bună: după pasul 3, fă din ea un fișier cu comanda de mai jos și continuă cu el de la punctul 2 din [Doar ceva șters din greșeală](#doar-ceva-șters-din-greșeală). Dacă nu era bună, nu te autentifica pe acel dispozitiv, nu șterge nimic de pe el și amână pasul 5. Un specialist mai poate încerca să le recupereze.

  ```sh
  $C exec -T postgres pg_dump -U postgres -d inainte_de_restaurare --format=custom > inainte.dump
  ```

### 2. Restaurează backup-ul într-o bază nouă

Dacă `postgres` nu rămâne pornit, vezi întâi [Baza de date nu mai pornește](#baza-de-date-nu-mai-pornește).

```sh
$C stop api
$C exec -T postgres psql -U postgres -c 'CREATE DATABASE restaurare TEMPLATE template0'
# Un backup dinainte de 2026-12-24 conține drepturi pentru rolul dc_app. La pornire, migrate îi dă înapoi numele nou.
if $C exec -T postgres pg_restore -f - --schema-only < "$F" | grep dc_app > /dev/null; then
  $C exec -T postgres psql -U postgres -c 'ALTER ROLE terafolio_app RENAME TO dc_app'
fi
$C exec -T postgres pg_restore -U postgres -d restaurare --exit-on-error --single-transaction < "$F"
```

Dacă apare o eroare, oprește-te aici. Baza de acum este neatinsă, iar `$C up -d` pornește aplicația la loc. Pe un server nou sau după [Baza de date nu mai pornește](#baza-de-date-nu-mai-pornește), baza de acum este goală: nu porni aplicația, ci încearcă din nou.

Înainte de o nouă încercare, șterge baza începută. Prima comandă dă rolului numele nou, dacă a rămas cu cel vechi:

```sh
$C run --rm migrate
$C exec -T postgres psql -U postgres -c 'DROP DATABASE IF EXISTS restaurare'
```

### 3. Treci aplicația pe baza restaurată

```sh
$C exec -T postgres psql -U postgres -d template1 -1 -v ON_ERROR_STOP=1 \
  -c 'ALTER DATABASE postgres RENAME TO inainte_de_restaurare' \
  -c 'ALTER DATABASE restaurare RENAME TO postgres' &&
  $C up -d
```

Dacă backup-ul este mai vechi, `migrate` aduce tabelele la zi.

Înainte să intre ceilalți, autentifică-te într-o fereastră privată, uită-te dacă dosarele sunt cele de la ora backup-ului și închide fereastra. [Un fișier greșit](#ai-restaurat-un-fișier-greșit) se înlocuiește ușor cât timp nu a lucrat nimeni pe el.

O eroare la schimbarea numelor înseamnă că nu s-a schimbat nimic, iar aplicația a rămas oprită:

- „is being accessed by other users”: cineva era conectat la bază, de exemplu backup-ul zilnic. Repetă pasul 3 după câteva minute.
- „"inainte_de_restaurare" already exists”: baza este păstrată de la o restaurare de dinainte. Dacă acea restaurare s-a încheiat, șterge baza cu comanda de la pasul 5 și repetă pasul 3. Dacă tocmai ai restaurat [un fișier greșit](#ai-restaurat-un-fișier-greșit), **nu o șterge: este baza originală**.

### 4. Fiecare utilizator își aduce contul la zi

Un dispozitiv folosit înainte își arată propria copie, chiar dacă serverul nu o mai are, și nu o trimite singur din nou. De aceea, fiecare utilizator, pentru contul lui:

1. Deschide aplicația într-o fereastră privată și se autentifică cu parola și 2FA de la ora backup-ului. Dacă a reconfigurat 2FA după aceea, sunt valabile codurile din configurarea veche. Un cont făcut după backup nu mai există: se creează din nou, tot în fereastra privată.
2. Tot acolo, la Setări → Backup, importă fișierul de la pasul 1 cu „Înlocuiește tot”, așteaptă „Sincronizat” și verifică dosarele. Dacă fișierul are multe documente, importul durează câteva minute. Cât timp merge, atinge ecranul, apasă o tastă sau derulează pagina de câteva ori pe minut. Altfel aplicația se blochează, iar importul trebuie luat de la început.
3. Pe fiecare dispozitiv folosit înainte se autentifică, dacă i se cere, apoi se deconectează (Setări → Securitate → „Deconectează-te”) și se autentifică încă o dată.

   Dacă aplicația refuză din cauza unor modificări nesincronizate, uită-te ce dispozitiv este:

   - pe cel de pe care s-a făcut fișierul de la pasul 1, modificările sunt deja în fișier;
   - pe oricare altul sunt numai acolo, iar un import nu le poate aduce. Compară dosarele la care s-a lucrat ultima dată pe el cu cele din fereastra privată și trece de mână ce lipsește.

   Abia apoi [șterge datele aplicației](#de-știut) de pe el și autentifică-te din nou.

4. Pe dispozitivul care sincroniza calendarul, conectează din nou Google sau Apple Calendar, pentru că deconectarea a șters legătura. Înainte, mută în alt calendar evenimentele adăugate de tine direct în vechiul calendar „Terafolio”, apoi șterge-l din contul Google sau Apple. Dacă îl lași, la Google programările apar de două ori, iar la Apple sincronizarea este refuzată.

Nu uita niciun dispozitiv. Unul deschis abia după mai mult de 7 zile poate șterge de pe server documente adăugate între timp, pe care nu le cunoaște. De pe acela [șterge datele aplicației](#de-știut) înainte să o deschizi.

Invitațiile în portal trimise după backup se trimit din nou, iar răspunsurile primite după el se cer din nou.

### 5. Șterge copiile rămase

După ce toți utilizatorii au terminat pasul 4, dar în cel mult 30 de zile, cât promite aplicația că se păstrează copiile bazei de date:

```sh
$C exec -T postgres psql -U postgres -c 'DROP DATABASE inainte_de_restaurare'
```

Șterge și celelalte copii, dacă există:

- volumul `…_stricat_…` de la [Baza de date nu mai pornește](#baza-de-date-nu-mai-pornește): îl găsești cu `docker volume ls` și îl ștergi cu `docker volume rm NUME`;
- fișierele `db.dump`, `mutare.dump` și `inainte.dump`;
- după o mutare, baza de pe vechiul server, dar numai după ce ai verificat dosarele pe cel nou și ai făcut acolo primul backup. Backup-urile vechi rămân bune până la 30 de zile: mută-le pe noul server.

## Întoarcerea la baza dinainte

Dacă s-a intrat în aplicație pe baza restaurată, fiecare utilizator, **înainte de comenzi**, pe fiecare dispozitiv pe care a intrat:

1. își face un backup din aplicație, ca la pasul 1, chiar dacă rămâne „Eroare de sincronizare”. Un singur fișier nu ajunge: un dispozitiv folosit și înainte de restaurare arată „Sincronizat” fără să fi primit ce au trimis celelalte. Toate fișierele dintr-o zi au același nume, așa că adaugă în el numele dispozitivului;
2. își notează ce a modificat în înregistrări mai vechi, în setări și în șabloane, pentru că importul nu le aduce: după restaurare, dar și înainte de ea, cât timp serverul nu mergea. Unde exportul nu reușește, notează tot ce apare numai acolo și descarcă documentele;
3. se deconectează (Setări → Securitate → „Deconectează-te”). Unde deconectarea nu merge, [șterge datele aplicației](#de-știut) înainte să o mai deschizi.

Pe un dispozitiv rămas conectat, prima sincronizare poate șterge de pe server documente din baza dinainte.

Baza restaurată primește numele `restaurare`. Dacă există deja una cu acest nume, de la o încercare neterminată, șterge-o întâi cu ultima comandă de la pasul 2. Tot așa o ștergi și pe aceasta când nu mai ai nevoie de ea, în cel mult 30 de zile.

```sh
$C stop api
$C exec -T postgres psql -U postgres -d template1 -1 -v ON_ERROR_STOP=1 \
  -c 'ALTER DATABASE postgres RENAME TO restaurare' \
  -c 'ALTER DATABASE inainte_de_restaurare RENAME TO postgres' &&
  $C up -d
```

După comenzi, autentifică-te cu parola și 2FA dinaintea restaurării și importă fișierele salvate, pe rând, cu „Adaugă doar ce lipsește”, începând cu cel de pe dispozitivul folosit ultimul. Așa revine tot ce s-a creat pe baza restaurată, uneori cu alt număr, dar și ce ștersesei după backup: pe acelea șterge-le din nou. Ce ai notat se trece de mână. Conectează din nou și calendarul, ca la pasul 4.

## Ai restaurat un fișier greșit

Secțiunea este pentru aplicația care merge deja pe fișierul greșit. Dacă nu ai făcut pasul 3 sau te-ai întors la baza dinainte, baza originală este încă `postgres`. Șterge baza `restaurare` cu cele două comenzi de la sfârșitul pasului 2 și pune la `F` fișierul bun. Reia apoi de la pasul 2 sau, dacă te-ai întors la baza dinainte, de la pasul 1, ca fișierul din aplicație să aibă și ce s-a lucrat între timp.

**Nu șterge baza `inainte_de_restaurare` înainte de pasul 5: este cea originală.**

1. Închide fereastra privată în care te-ai uitat la dosare, fără să faci backup din ea. Dacă în rest aplicația a stat închisă, treci la punctul 2.

   Altfel, fiecare utilizator face întâi cei trei pași de la [Întoarcerea la baza dinainte](#întoarcerea-la-baza-dinainte). Dacă aplicația este deja oprită, pornește-o pentru asta cu `$C up -d`. Unde exportul se oprește la un document care „nu mai este pe server”, nu te deconecta și nu șterge nimic: ține aplicația închisă acolo și fă backup-ul imediat după punctul 3, când documentul este din nou pe server.

2. Pune la `F` fișierul bun, făcut înainte de restaurarea greșită, și repetă pasul 2, dacă nu l-ai restaurat deja în `restaurare`.
3. Treci aplicația pe el:

   ```sh
   $C stop api
   $C exec -T postgres psql -U postgres -d template1 -1 -v ON_ERROR_STOP=1 \
     -c 'ALTER DATABASE postgres RENAME TO gresita' \
     -c 'ALTER DATABASE restaurare RENAME TO postgres' &&
     $C up -d
   ```

   „"gresita" already exists” înseamnă că baza a rămas de la alt fișier greșit. Șterge-o cu comanda de la punctul 5 și repetă punctul 3.

4. Fiecare utilizator reia pasul 4. Cu „Înlocuiește tot” importă fișierul de la pasul 1. Dacă nu îl are sau îl importase deja pe baza greșită, ia în locul lui fișierul nou de pe dispozitivul folosit ultimul înainte de restaurare, cât timp serverul încă mergea. Dacă nici acela nu există, îl face acum de pe acel dispozitiv, ca la pasul 1, înainte să se deconecteze. Apoi importă celelalte fișiere noi, pe rând, cu „Adaugă doar ce lipsește”. La sfârșit șterge din nou ce a reapărut și trece de mână ce și-a notat, dacă lipsește.
5. După ce au terminat toți, dar în cel mult 30 de zile, șterge baza greșită, apoi fă și pasul 5:

   ```sh
   $C exec -T postgres psql -U postgres -c 'DROP DATABASE gresita'
   ```

## Doar ceva șters din greșeală

Nu restaura serverul pentru asta. Dispozitivele folosite înainte ar șterge din nou de pe el documentele pe care nu le mai cunosc.

1. Caută un backup descărcat din aplicație înainte de ștergere. Dacă îl ai, treci la ultimul pas.
2. Dacă nu îl ai, scoate datele din backup-ul serverului, într-o copie separată pe calculatorul tău. Ai nevoie de Docker, de codul proiectului și de `.env` al serverului. Căile de mai jos sunt pentru calculatorul personal:

   ```sh
   C="docker compose -p terafolio-copie -f docker-compose.yml --env-file terafolio-server/.env"
   F=terafolio-server/backups/terafolio-AAAA-LL-ZZ_HHmm.dump
   $C up -d --wait postgres
   ```

   Rulează apoi, în același terminal, comenzile de la pașii 2 și 3 de mai sus. Prima pornire durează câteva minute.

3. În Chrome, Edge sau Firefox, deschide <http://localhost:8787> într-o fereastră privată, autentifică-te cu parola de la ora backup-ului și alege Setări → Backup → „Exportă backup”.
4. Șterge copia:

   ```sh
   docker compose -p terafolio-copie -f docker-compose.yml --env-file terafolio-server/.env down -v --rmi local
   ```

5. În aplicația adevărată, la Setări → Backup, importă fișierul cu „Adaugă doar ce lipsește”. Ce există deja nu se schimbă. Revine însă tot ce ai șters după acel backup, nu doar lucrul căutat, iar un protocol readus poate primi alt număr.

## Baza de date nu mai pornește

Uită-te întâi în `$C logs --tail 20 postgres`. Dacă discul este plin, eliberează spațiu și pornește din nou. Dacă fișierele bazei sunt stricate, pune-le deoparte și pornește o bază goală:

```sh
V=terafolio_pgdata   # pe un VPS: V=terafolio-prod_pgdata
S=${V}_stricat_$(date +%Y%m%d_%H%M%S)
$C down
docker volume create $S
MSYS_NO_PATHCONV=1 docker run --rm --network none -v $V:/din:ro -v $S:/in \
  postgres:17-alpine cp -a /din/. /in/ && docker volume rm $V && docker volume create $V &&
  $C up -d --wait postgres
```

Continuă apoi cu pasul 2. Pe un VPS, Compose avertizează că volumul nu a fost creat de el. Este normal.

Dacă apare o eroare la copiere, baza veche nu a fost ștearsă. Șterge copia începută cu `docker volume rm $S`, eliberează spațiu și rulează comenzile din nou.

## De știut

- **Ștergerea datelor aplicației de pe un dispozitiv:** șterge datele site-ului din browser sau, pe iPhone, aplicația de pe ecranul principal. Dispar copia locală, PIN-ul și tot ce nu s-a sincronizat.
- **Restaurarea anulează și măsurile de siguranță luate după backup.** Dispozitivele deconectate de la distanță, invitațiile retrase, conturile șterse și parola veche redevin active. După pasul 4, fiecare utilizator își schimbă din nou parola, dacă o schimbase, revocă sesiunile vechi la Setări → Securitate și retrage din nou accesul la invitații. Un cont șters se șterge din nou.
- Nu folosi `pg_restore --clean` peste baza existentă. Un backup din 2026-12-21 sau mai vechi poate să nu conțină toate tabelele de azi: atunci conturile se dublează, iar aplicația nu mai pornește. În plus, rolul aplicației poate primi acces la toate coloanele din `patient_portals`, nu doar la cele permise.
- `scripts/verify-backup.mjs` restaurează un backup de probă, separat de aplicație, inclusiv unul dinainte de redenumire. Vezi [`operare-beta.md`](operare-beta.md).
