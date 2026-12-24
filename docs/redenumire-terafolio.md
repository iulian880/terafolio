# Redenumirea identificatorilor interni în Terafolio

La 2026-12-15 aplicația a primit numele Terafolio în tot ce vede utilizatorul. La 2026-12-24 același nume a ajuns și în interior: imagini și volume Docker, foldere, pachete, variabile, chei din browser. Numele de dinainte era „Dosare clienți”, cu prefixul `dc`.

Documentul spune ce s-a schimbat, cum trec datele existente pe numele noi, ce nume vechi rămân și de ce.

## Ce s-a schimbat

| Unde                                               | Înainte                                                                                | Acum                                                                                                                      |
| -------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Imagini Docker                                     | `dosare-clienti-api`, `-caddy`, `-postgres`                                            | `terafolio-api`, `-caddy`, `-postgres`                                                                                    |
| Volume Docker                                      | `dosare-clienti_pgdata`, `_caddy_data`, `_caddy_config`, `_calendar_config`            | `terafolio_pgdata`, `_caddy_data`, `_caddy_config`, `_calendar_config`                                                    |
| Proiectul Compose de pe VPS                        | `dosare-clienti-prod`                                                                  | `terafolio-prod`                                                                                                          |
| Folderul privat al serverului                      | `dosare-clienti-server/`                                                               | `terafolio-server/`                                                                                                       |
| Backup-urile serverului                            | `dosare-AAAA-LL-ZZ_HHmm.dump`                                                          | `terafolio-AAAA-LL-ZZ_HHmm.dump`                                                                                          |
| Sarcina programată din Windows                     | „Dosare clienti - backup zilnic”                                                       | „Terafolio - backup zilnic”                                                                                               |
| Căi și domenii din exemple                         | `/opt/dosare`, `/var/backups/dosare`, `dosare.exemplu.ro`                              | `/opt/terafolio`, `/var/backups/terafolio`, `terafolio.exemplu.ro`                                                        |
| Variabile de mediu                                 | `DC_DOMAIN`, `DC_APP_PASSWORD`, `DC_BACKUP_*`, `DC_E2E_*` și celelalte `DC_*`          | aceleași, cu `TERAFOLIO_` în loc de `DC_`                                                                                 |
| Rolul aplicației în PostgreSQL                     | `dc_app`                                                                               | `terafolio_app`                                                                                                           |
| Pachete                                            | `dosare-clienti-v2`, `@dc/*`                                                           | `terafolio`, `@terafolio/*`                                                                                               |
| Clase CSS, id-uri și evenimente DOM                | `dc-`                                                                                  | `tf-`                                                                                                                     |
| Baza locală din browser (IndexedDB)                | `dosare-clienti`                                                                       | `terafolio`                                                                                                               |
| Preferințe din browser                             | `dc.calendar.view`, `dc.library.view`, `dc.sidebar`, `dc.hide-names`, `dc-a-avut-cont` | `terafolio.calendar.view`, `terafolio.library.view`, `terafolio.sidebar`, `terafolio.hide-names`, `terafolio-a-avut-cont` |
| Blocări și canal între file                        | `dc-replica`, `dc-sync`, `dc-lock`                                                     | `terafolio-replica`, `terafolio-sync`, `terafolio-lock`                                                                   |
| Cookie-ul de sesiune                               | `__Host-dc_session`                                                                    | `__Host-terafolio_session`                                                                                                |
| Antete HTTP                                        | `X-DC-User`, `X-DC-CSRF`, `X-DC-Blob-IV`, `X-DC-Blob-Kind`                             | `X-Terafolio-User`, `X-Terafolio-CSRF`, `X-Terafolio-Blob-IV`, `X-Terafolio-Blob-Kind`                                    |
| Formatul backup-ului descărcat de utilizator       | `dosare-clienti-backup`                                                                | `terafolio-backup`                                                                                                        |
| Identificatorii evenimentelor din fișierele `.ics` | `dc-…@dosare-clienti.local`                                                            | `terafolio-…@terafolio.local`                                                                                             |
| Planurile și documentele de design                 | `docs/superpowers/**/…-dosare-clienti-v2-….md`                                         | `docs/superpowers/**/…-terafolio-v2-….md`                                                                                 |

## Cum trec datele existente

Nimeni nu trebuie să facă nimic în aplicație. Sesiunea, PIN-ul, preferințele și modificările nesincronizate se păstrează.

### În browser

La prima pornire a versiunii noi, înainte de orice citire (`apps/web/src/local/legacy-db.ts`):

1. filele rămase pe versiunea veche primesc cererea de blocare, își salvează ultima modificare și se blochează;
2. înregistrările, PIN-ul, cheia dispozitivului și setările locale se copiază într-o singură tranzacție, apoi documentele păstrate offline;
3. baza veche se golește și se șterge.

Dacă mutarea nu reușește, de exemplu pentru că o filă veche nu răspunde, aplicația arată „Stocarea locală nu este disponibilă” și păstrează baza veche. „Reîncearcă” reia mutarea. Aplicația nu pornește goală, ca și cum pe dispozitiv nu ar fi existat un cont.

Dacă o filă veche se autentifică din nou după mutare, modificările ei nesincronizate se adaugă la pornirea următoare și trec prin îmbinarea obișnuită. Datele altui cont nu se amestecă: baza lor așteaptă neschimbată până când contul curent iese de pe dispozitiv.

Preferințele se mută fiecare la prima citire (`apps/web/src/local/legacy-keys.ts`).

### Pe server

- **Sesiuni:** serverul acceptă ambele cookie-uri. Îl înlocuiește pe cel vechi când sesiunea se reînnoiește (`apps/api/src/legacy-names.ts`, `apps/api/src/auth/session.ts`).
- **Antete:** serverul acceptă ambele forme, pentru aplicațiile încă neactualizate.
- **Rolul din PostgreSQL:** serviciul `migrate` redenumește `dc_app` înainte de pornirea API-ului (`apps/api/src/db/bootstrap.ts`). Drepturile și parola rămân ale aceluiași rol.
- **Backup-uri descărcate de utilizatori:** ambele formate se importă. Fișierele noi au numele nou.

## Nume vechi care rămân

### Pentru totdeauna: etichetele de criptare

`dc/v1/auth`, `dc/v1/kek`, `dc/v1/recovery`, `dc/v1/pin`, `dc/v1/dek-proof`, `dc/v1|…`, `dc:v1:blob:…`, `dc:device-prf:v1:…` și `dc/v1/device-unlock/…` intră în calculul cheilor și în autentificarea datelor criptate. Cu alt text, din aceeași parolă ar ieși alte chei: conturile existente nu s-ar mai putea deschide, iar dosarele nu s-ar mai putea citi. Serverul nu le poate converti, pentru că nu are cheile. Etichetele nu apar nicăieri în aplicație.

### Pentru compatibilitate

| Ce rămâne                                                            | Unde                                                                                  | Când se poate șterge                                                                                                 |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Formatul `dosare-clienti-backup` la import                           | `packages/shared/src/domain/backup.ts`                                                | niciodată: un utilizator poate importa oricând un backup vechi                                                       |
| Cookie-ul și antetele vechi                                          | `apps/api/src/legacy-names.ts` și filtrul de jurnal din cele două fișiere `Caddyfile` | la un an de la publicarea versiunii noi. Atunci expiră și ultima sesiune „Mereu”                                     |
| Mutarea bazei și a preferințelor din browser, blocarea filelor vechi | `apps/web/src/local/legacy-db.ts`, `legacy-keys.ts`, `apps/web/src/lock/broadcast.ts` | cel mai devreme la un an de la publicare. Un dispozitiv nedeschis până atunci își pierde modificările nesincronizate |
| Redenumirea rolului `dc_app`                                         | `apps/api/src/db/bootstrap.ts`, `scripts/verify-backup.mjs`                           | când nu mai există backup-uri ale serverului dinainte de 2026-12-24                                                  |

### Ca istoric

- Istoricul git, cererea inițială din `docs/superpowers/specs/2026-12-13-terafolio-v2-requirements.md` și deciziile din 2026-12-15 despre numele vechi.
- Eticheta „Dosare clienți” din aplicațiile de autentificare, la cei care au activat 2FA înainte de 2026-12-15. Codurile merg în continuare.
- Cuvântul „dosar”, care numește dosarul unui client: `/dosare`, `/ghid/dosare-offline`, `Model-dosare.csv`.

## Efecte vizibile

- **Fișiere `.ics`:** dacă imporți un export nou în calendarul în care ai mai importat unul vechi, programările comune apar a doua oară, o singură dată. Calendarele conectate din aplicație (Google și Apple) nu sunt afectate.
- **File deschise în timpul actualizării:** se blochează și cer PIN-ul sau parola, ca la o blocare obișnuită.

## Mutarea instalării de pe calculatorul personal

Făcută la 2026-12-24, după o repetiție completă pe o copie izolată, inclusiv cu revenirea la vechea instalare. Site-ul a fost întrerupt 16 secunde.

1. Backup al bazei, verificat prin restaurare de probă.
2. Volumele, copiate sub numele noi și comparate fișier cu fișier: conținut, proprietar, permisiuni.
3. Folderul privat, cele 38 de backup-uri existente și numele variabilelor din `.env`, redenumite. Valorile au rămas aceleași.
4. Rolul `dc_app`, redenumit `terafolio_app`. Apoi fiecare tabel a fost comparat cu starea dinainte: număr de rânduri, conținut, drepturi și politici de acces.
5. Sarcina de backup, recreată sub numele nou cu aceleași setări și rulată o dată.
6. Volumele și imaginile vechi, șterse abia după un backup nou, verificat la fel. Backup-urile au rămas toate.

## Actualizarea altei instalări

Pentru o instalare pe VPS făcută înainte de 2026-12-24. Compose adaugă numele proiectului în fața volumelor, deci fără pasul 3 ar porni cu o bază goală.

1. Fă un backup și verifică-l.
2. Oprește instalarea **înainte** de `git pull`: `docker compose -f docker-compose.prod.yml down` (fără `-v`).
3. Copiază volumele sub numele noi, apoi actualizează codul:
   ```sh
   for v in pgdata caddy_data caddy_config; do
     docker volume create terafolio-prod_$v
     docker run --rm --network none -v dosare-clienti-prod_$v:/din:ro -v terafolio-prod_$v:/in \
       postgres:17-alpine cp -a /din/. /in/
   done
   git pull
   ```
4. În `.env`, schimbă doar numele variabilelor, nu și valorile: `DC_DOMAIN` devine `TERAFOLIO_DOMAIN`, `DC_APP_PASSWORD` devine `TERAFOLIO_APP_PASSWORD`.
5. Pornește: `docker compose -f docker-compose.prod.yml up -d --build`. Rolul din baza de date se redenumește singur.
6. Verifică autentificarea și datele. Abia apoi șterge volumele vechi.

Pentru dezvoltare, schimbă aceleași nume de variabile în `.env` și `.env.development`.

## Restaurarea unui backup dinainte de 2026-12-24

Un backup vechi conține drepturi pentru rolul `dc_app`, deci rolul trebuie să existe când rulează `pg_restore`:

```sh
C="docker compose -f docker-compose.prod.yml"
$C stop api
$C exec -T postgres psql -U postgres \
  -c 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM terafolio_app' \
  -c 'ALTER ROLE terafolio_app RENAME TO dc_app'
$C exec -T postgres pg_restore -U postgres -d postgres --clean --if-exists < db.dump
$C exec -T postgres psql -U postgres -c 'ALTER ROLE dc_app RENAME TO terafolio_app'
$C up -d
```

- Pe calculatorul personal, `C` este `docker compose -f docker-compose.prod.yml -f docker-compose.funnel.yml --env-file terafolio-server/.env -p terafolio`. Comenzile se rulează din Git Bash: PowerShell nu acceptă `<`.
- `ALTER DEFAULT PRIVILEGES` e necesar la orice restaurare peste o bază existentă, și cu un backup nou. Fără el, rolul aplicației primește acces la toate coloanele din `patient_portals`, nu doar la cele permise. Backup-ul pune singur drepturile implicite la loc.
- `scripts/verify-backup.mjs` pregătește singur ambele roluri, deci verifică și backup-urile vechi.

## Revenirea la versiunea dinainte

O versiune mai veche a aplicației nu cunoaște numele noi din browser. După o revenire:

- utilizatorii se autentifică din nou, iar datele sincronizate se descarcă de pe server;
- modificările nesincronizate făcute în versiunea nouă nu se văd, dar nici nu se pierd: rămân în baza `terafolio` și se sincronizează după următoarea actualizare;
- filele rămase pe versiunea nouă nu pot salva documente și nu pot folosi calendarul conectat și portalul până la reîncărcare, pentru că serverul vechi nu cunoaște antetele noi.
