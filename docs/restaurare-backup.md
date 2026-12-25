# Restaurarea unui backup al serverului

Un backup al serverului (`.dump`) duce înapoi toate conturile odată: dosarele, dar și parolele, 2FA, invitațiile și răspunsurile pacienților. Ce au lucrat utilizatorii după ora lui rămâne numai pe dispozitive și se aduce înapoi la pasul 4. Răspunsurile trimise de pacienți după acea oră se pierd.

| Ce s-a întâmplat                                              | Ce faci                                                                                |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Baza de date s-a pierdut sau s-a stricat, ori muți serverul   | [Restaurezi serverul](#restaurarea-serverului)                                         |
| Un dosar, o ședință sau un document a fost șters din greșeală | [Aduci înapoi doar acel lucru](#doar-ceva-șters-din-greșeală), fără să atingi serverul |
| Ai restaurat și vrei înapoi baza dinainte                     | [Te întorci la ea](#întoarcerea-la-baza-dinainte), cât timp nu ai șters-o              |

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

Dacă muți serverul sau îl instalezi din nou, pregătește-l înainte de pasul 1:

1. Pune în `.env` valorile de pe vechiul server. Schimbă `TERAFOLIO_DOMAIN` numai dacă adresa este alta. Cu alte valori pentru `APP_ENCRYPTION_KEY` și `SERVER_HMAC_SECRET`, conturile cu 2FA nu mai pot intra. Fișierul `.env` nu este în backup: păstrează-i o copie separat.
2. Pe calculatorul personal, creează și volumele. Cele care există deja nu se schimbă. Restul instalării este în [`README.ro.md`](../README.ro.md#producție-pe-calculatorul-personal-tailscale-funnel).

   ```sh
   for v in pgdata caddy_data caddy_config calendar_config; do docker volume create terafolio_$v; done
   ```

3. Pornește numai baza de date:

   ```sh
   $C up -d --wait postgres
   ```

### 1. Salvează ce s-a lucrat după backup

Dacă aplicația încă merge, fiecare utilizator, de pe dispozitivul folosit ultimul:

1. citește răspunsurile primite de la pacienți și adaugă chestionarele în dosar, pentru că răspunsurile nu intră în fișierul de mai jos;
2. după ce apare „Sincronizat”, își face un backup din aplicație: Setări → Backup → „Exportă backup”.

De aici până la sfârșitul pasului 4 nu mai lucrați în aplicație.

Dacă aplicația nu mai merge, faceți backup-ul din aplicație imediat după pasul 3. Atunci:

- În loc de „Sincronizat” poate rămâne „Eroare de sincronizare · Reîncearcă”. Exportați așa: modificările de pe acel dispozitiv intră în fișier. Pe telefon, starea se vede dacă atingi punctul colorat din partea de sus.
- Cine și-a făcut contul după backup nu mai poate intra. Pe dispozitivul lui, oprește internetul (modul avion), deschide aplicația, deblocheaz-o cu PIN-ul și exportă de acolo. Fără PIN, exportul nu este posibil: nu șterge nimic de pe acel dispozitiv și sari peste pasul 5.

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

Dacă apare o eroare, oprește-te aici. Baza de acum este neatinsă, iar `$C up -d` pornește aplicația la loc. Înainte de o nouă încercare, șterge baza începută:

```sh
$C exec -T postgres psql -U postgres -c 'DROP DATABASE IF EXISTS restaurare'
```

### 3. Treci aplicația pe baza restaurată

```sh
$C exec -T postgres psql -U postgres -d template1 -1 -v ON_ERROR_STOP=1 \
  -c 'ALTER DATABASE postgres RENAME TO inainte_de_restaurare' \
  -c 'ALTER DATABASE restaurare RENAME TO postgres'
$C up -d
```

Dacă backup-ul este mai vechi, `migrate` aduce tabelele la zi.

O eroare la schimbarea numelor înseamnă că nu s-a schimbat nimic și că aplicația a pornit cu baza dinainte. Fie a rămas o bază `inainte_de_restaurare` de la o restaurare mai veche, fie cineva era conectat la bază, de exemplu backup-ul zilnic. După ce rezolvi cauza, rulează `$C stop api` și repetă pasul 3.

### 4. Fiecare utilizator își aduce contul la zi

Un dispozitiv folosit înainte își arată propria copie, chiar dacă serverul nu o mai are, și nu o trimite singur din nou. De aceea, fiecare utilizator, pentru contul lui:

1. Deschide aplicația într-o fereastră privată și se autentifică cu parola și 2FA de la ora backup-ului. Dacă a reconfigurat 2FA după aceea, sunt valabile codurile din configurarea veche. Un cont făcut după backup nu mai există: se creează din nou, tot în fereastra privată.
2. Tot acolo, la Setări → Backup, importă fișierul de la pasul 1 cu „Înlocuiește tot”, așteaptă „Sincronizat” și verifică dosarele.
3. Pe fiecare dispozitiv folosit înainte se autentifică, dacă i se cere, apoi se deconectează (Setări → Securitate → „Deconectează-te”) și se autentifică încă o dată.

   Dacă aplicația refuză din cauza unor modificări nesincronizate, uită-te ce dispozitiv este:

   - pe cel de pe care s-a făcut fișierul de la pasul 1, modificările sunt deja în fișier;
   - pe oricare altul sunt numai acolo, iar un import nu le poate aduce. Compară dosarele la care s-a lucrat ultima dată pe el cu cele din fereastra privată și trece de mână ce lipsește.

   Abia apoi [șterge datele aplicației](#de-știut) de pe el și autentifică-te din nou.

4. Pe dispozitivul care sincroniza calendarul, conectează din nou Google sau Apple Calendar, pentru că deconectarea a șters legătura. Șterge întâi vechiul calendar „Terafolio” din contul Google sau Apple. Altfel, la Google programările apar de două ori, iar la Apple sincronizarea este refuzată.

Nu uita niciun dispozitiv. Unul deschis abia după mai mult de 7 zile poate șterge de pe server documente adăugate între timp, pe care nu le cunoaște. De pe acela [șterge datele aplicației](#de-știut) înainte să o deschizi.

Dacă la export „un document nu a putut fi descărcat”, exportul se face de pe dispozitivul pe care a fost adăugat documentul. Invitațiile în portal trimise după backup se trimit din nou, iar răspunsurile primite după el se cer din nou.

### 5. Șterge baza păstrată

Numai după ce toți utilizatorii au terminat pasul 4:

```sh
$C exec -T postgres psql -U postgres -c 'DROP DATABASE inainte_de_restaurare'
```

## Întoarcerea la baza dinainte

Dacă s-a intrat în aplicație pe baza restaurată, fiecare utilizator, **înainte de comenzi**:

1. își salvează munca, ca la pasul 1;
2. se deconectează pe fiecare dispozitiv pe care a intrat (Setări → Securitate → „Deconectează-te”). Unde deconectarea nu merge, [șterge datele aplicației](#de-știut) înainte să o mai deschizi.

Pe un dispozitiv rămas conectat, prima sincronizare poate șterge de pe server documente din baza dinainte.

Baza restaurată rămâne cu numele `restaurare`:

```sh
$C stop api
$C exec -T postgres psql -U postgres -d template1 -1 -v ON_ERROR_STOP=1 \
  -c 'ALTER DATABASE postgres RENAME TO restaurare' \
  -c 'ALTER DATABASE inainte_de_restaurare RENAME TO postgres'
$C up -d
```

După comenzi, autentifică-te din nou și importă fișierul salvat cu „Adaugă doar ce lipsește”. Aduce ce s-a creat pe baza restaurată. Modificările făcute acolo în înregistrări mai vechi se trec de mână.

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

Uită-te întâi în `$C logs --tail 20 postgres`. Dacă discul este plin, eliberează spațiu și pornește din nou. Dacă fișierele bazei sunt stricate, pune-le deoparte și pornește o bază goală, apoi continuă cu pasul 2:

```sh
V=terafolio_pgdata   # pe un VPS: V=terafolio-prod_pgdata
$C down
docker volume create ${V}_stricat
MSYS_NO_PATHCONV=1 docker run --rm --network none -v $V:/din:ro -v ${V}_stricat:/in \
  postgres:17-alpine cp -a /din/. /in/ && docker volume rm $V && docker volume create $V
$C up -d --wait postgres
```

Pe un VPS, Compose avertizează că volumul nu a fost creat de el. Este normal.

## De știut

- **Ștergerea datelor aplicației de pe un dispozitiv:** șterge datele site-ului din browser sau, pe iPhone, aplicația de pe ecranul principal. Dispar copia locală, PIN-ul și tot ce nu s-a sincronizat.
- **Restaurarea anulează și măsurile de siguranță luate după backup.** Dispozitivele deconectate de la distanță, invitațiile retrase, conturile șterse și parola veche redevin active. După pasul 4, fiecare utilizator își schimbă din nou parola, dacă o schimbase, revocă sesiunile vechi la Setări → Securitate și retrage din nou accesul la invitații. Un cont șters se șterge din nou.
- Nu folosi `pg_restore --clean` peste baza existentă. Un backup din 2026-12-21 sau mai vechi poate să nu conțină toate tabelele de azi: atunci conturile se dublează, iar aplicația nu mai pornește. În plus, rolul aplicației poate primi acces la toate coloanele din `patient_portals`, nu doar la cele permise.
- `scripts/verify-backup.mjs` restaurează un backup de probă, separat de aplicație, inclusiv unul dinainte de redenumire. Vezi [`operare-beta.md`](operare-beta.md).
