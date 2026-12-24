# Restaurarea unui backup al serverului

Un backup al serverului (`.dump`) duce înapoi toate conturile odată: dosarele, dar și parolele, 2FA, invitațiile și răspunsurile pacienților. Ce s-a lucrat după ora lui rămâne numai pe dispozitive și se aduce înapoi la pasul 4.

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

Pe o instalare nouă, pune întâi în `.env` valorile de pe vechiul server. Cu alte valori pentru `APP_ENCRYPTION_KEY` și `SERVER_HMAC_SECRET`, conturile cu 2FA nu mai pot intra. Fișierul `.env` nu este în backup: păstrează-i o copie separat. Apoi pornește numai baza de date și treci la pasul 2:

```sh
$C up -d --wait postgres
```

### 1. Salvează ce s-a lucrat după backup

Dacă aplicația încă merge, fiecare utilizator își face un backup din ea, de pe dispozitivul folosit ultimul, după ce apare „Sincronizat”: Setări → Backup → „Exportă backup”. De aici până la sfârșitul pasului 4 nu mai lucrați în aplicație.

Dacă aplicația nu mai merge, faceți același lucru imediat după pasul 3.

### 2. Restaurează backup-ul într-o bază nouă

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

1. Deschide aplicația într-o fereastră privată și se autentifică cu parola de la ora backup-ului. Un cont făcut după aceea nu mai există: se creează din nou, tot în fereastra privată.
2. Tot acolo, la Setări → Backup, importă fișierul de la pasul 1 cu „Înlocuiește tot”, așteaptă „Sincronizat” și verifică dosarele.
3. Pe fiecare dispozitiv folosit înainte se autentifică, dacă i se cere, apoi se deconectează și se autentifică încă o dată. Dacă aplicația refuză din cauza unor modificări nesincronizate, șterge datele site-ului din browser sau, pe iPhone, aplicația de pe ecranul principal: ce era acolo este deja în fișier.

Dacă la export „un document nu a putut fi descărcat”, exportul se face de pe dispozitivul pe care a fost adăugat documentul. Invitațiile în portal trimise după backup se trimit din nou.

### 5. Șterge baza păstrată

Numai după ce toți utilizatorii au terminat pasul 4:

```sh
$C exec -T postgres psql -U postgres -c 'DROP DATABASE inainte_de_restaurare'
```

## Întoarcerea la baza dinainte

Cea restaurată rămâne cu numele `restaurare`:

```sh
$C stop api
$C exec -T postgres psql -U postgres -d template1 -1 -v ON_ERROR_STOP=1 \
  -c 'ALTER DATABASE postgres RENAME TO restaurare' \
  -c 'ALTER DATABASE inainte_de_restaurare RENAME TO postgres'
$C up -d
```

Dacă s-a intrat în aplicație între timp, urmează pasul 4.3 pe fiecare dispozitiv. Ce s-a lucrat pe baza restaurată se salvează înainte, ca la pasul 1.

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

## De știut

- Nu folosi `pg_restore --clean` peste baza existentă. Un backup din 2026-12-21 sau mai vechi poate să nu conțină toate tabelele de azi: atunci conturile se dublează, iar aplicația nu mai pornește. În plus, rolul aplicației poate primi acces la toate coloanele din `patient_portals`, nu doar la cele permise.
- `scripts/verify-backup.mjs` restaurează un backup de probă, separat de aplicație, inclusiv unul dinainte de redenumire. Vezi [`operare-beta.md`](operare-beta.md).
