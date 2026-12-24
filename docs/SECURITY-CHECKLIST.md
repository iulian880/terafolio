# Listă de verificare pentru producție

Fiecare punct are o comandă de verificare. Rulează lista la prima instalare, apoi lunar și după fiecare actualizare. În comenzi, `terafolio.exemplu.ro` ține locul domeniului tău (`TERAFOLIO_DOMAIN`).

## 1. HTTPS, TLS și HSTS

- [ ] DNS-ul A/AAAA pentru domeniu indică VPS-ul, iar porturile 80 și 443 (TCP și UDP) sunt deschise doar către Caddy.
      `docker compose -f docker-compose.prod.yml ps` arată porturi publicate numai pentru `caddy`.
- [ ] Certificatul e valid și se reînnoiește automat.
      `curl -sI https://terafolio.exemplu.ro/api/healthz | head -1` întoarce `HTTP/2 200`, iar `docker compose -f docker-compose.prod.yml logs caddy | grep -i "certificate obtained"` confirmă emiterea.
- [ ] HTTP redirecționează la HTTPS.
      `curl -sI http://terafolio.exemplu.ro/` întoarce `308`, cu `Location: https://…`.
- [ ] HSTS e prezent, fără `preload`.
      `curl -sI https://terafolio.exemplu.ro/ | grep -i strict-transport` afișează `max-age=63072000; includeSubDomains`.
- [ ] **Preload (opțional, ireversibil practic):** se activează doar după cel puțin 30 de zile fără probleme pe HTTPS și numai dacă **toate** subdomeniile servesc HTTPS. Atunci adaugă `; preload` în `deploy/Caddyfile` și în `apps/api/src/security/headers.ts`, apoi trimite domeniul la hstspreload.org. Ieșirea din listă durează luni.

## 2. Antete de securitate

- [ ] Testul automat trece:
      `node scripts/smoke-docker.mjs https://terafolio.exemplu.ro` afișează `OK`. Verifică CSP-ul exact, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP și HSTS.
- [ ] Antetul `Server` nu apare: `curl -sI https://terafolio.exemplu.ro/ | grep -i '^server:'` nu afișează nimic.
- [ ] CSP-ul este setat numai de API (`apps/api/src/security/headers.ts`) și nu se relaxează. Caddy nu adaugă un CSP propriu.

## 3. Containere

- [ ] Sistemul de fișiere e doar citibil: `docker compose -f docker-compose.prod.yml exec api touch /app/x` eșuează cu `Read-only file system`.
- [ ] Verifică `CapDrop: ALL` și `no-new-privileges` pentru toate serviciile. API-ul și serviciul de migrare nu primesc capabilități suplimentare. PostgreSQL primește `CHOWN`, `DAC_OVERRIDE`, `FOWNER`, `SETGID` și `SETUID`, iar Caddy primește `NET_BIND_SERVICE`.
      `docker inspect $(docker compose -f docker-compose.prod.yml ps -q) --format '{{.Name}} ro={{.HostConfig.ReadonlyRootfs}} drop={{.HostConfig.CapDrop}} add={{.HostConfig.CapAdd}} sec={{.HostConfig.SecurityOpt}}'`.
- [ ] API-ul rulează ca utilizatorul `node`: `docker compose -f docker-compose.prod.yml exec api id -u` afișează `1000`.
- [ ] Baza de date nu e expusă: `docker compose -f docker-compose.prod.yml port postgres 5432` nu afișează nimic.
- [ ] Postgres stă doar în rețeaua internă `backend`, fără ieșire în afară:
      `docker compose -f docker-compose.prod.yml exec postgres sh -c 'wget -q -T 5 -O /dev/null http://example.com && echo IESE || echo BLOCAT'` afișează `BLOCAT`.

## 4. Limitarea cererilor

- [ ] Limitele de rată sunt active: după 11 cereri de autentificare greșite în 15 minute, de la același IP, apare `429`.
      `for i in $(seq 1 11); do curl -s -o /dev/null -w '%{http_code}\n' -X POST https://terafolio.exemplu.ro/api/auth/login -H 'Content-Type: application/json' -H 'Origin: https://terafolio.exemplu.ro' -H 'X-Terafolio-CSRF: 1' -d '{"email":"nu-exista@example.invalid","authKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}'; done | tail -1` afișează `429`.
- [ ] `TRUST_PROXY=true` este setat **numai** pentru că API-ul nu are port publicat și e accesibil doar prin Caddy, care suprascrie `X-Forwarded-For` și `X-Real-IP`.

## 5. Backup-urile bazei de date

Backup-urile conțin doar date deja criptate de client, plus metadatele descrise în „Ce vede serverul”. Se criptează totuși încă o dată, cu [`age`](https://age-encryption.org), către o cheie publică a cărei cheie privată **nu** stă pe server.

- [ ] Backup zilnic criptat, cu retenție de 30 de zile. Retenția trebuie să rămână aliniată cu textul din aplicație („expiră în 30 de zile”). Exemplu de cron (ora 03:15):
  ```sh
  15 3 * * * cd /opt/terafolio && docker compose -f docker-compose.prod.yml exec -T postgres \
    pg_dump -U postgres -d postgres --format=custom \
    | age -r "$(cat /opt/terafolio/backup.pub)" > /var/backups/terafolio/db-$(date +\%F).dump.age \
    && find /var/backups/terafolio -name 'db-*.dump.age' -mtime +30 -delete
  ```
- [ ] Copia de backup ajunge și în afara VPS-ului (alt furnizor din UE), cu aceeași retenție.
- [ ] Verificare: `ls -l /var/backups/terafolio | tail -3` arată fișierul de azi, cu dimensiune nenulă. Niciun fișier nu e mai vechi de 31 de zile.

## 6. Test de restaurare lunar

- [ ] Restaurează cel mai recent backup într-un stack separat, pe altă mașină:
  ```sh
  age -d -i backup.key db-AAAA-LL-ZZ.dump.age > db.dump
  docker compose -f docker-compose.prod.yml up -d postgres
  docker compose -f docker-compose.prod.yml exec -T postgres pg_restore -U postgres -d postgres --clean --if-exists < db.dump
  docker compose -f docker-compose.prod.yml up -d
  ```
  Pașii sunt pentru o bază goală. Peste o bază existentă sau cu un backup dinainte de 2026-12-24, urmează [`redenumire-terafolio.md`](redenumire-terafolio.md#restaurarea-unui-backup-dinainte-de-2026-12-24).
- [ ] Verificare: `node scripts/smoke-docker.mjs https://<gazda-de-test>` afișează `OK`, iar autentificarea cu un cont de test merge până la lista de clienți.
- [ ] Notează data testului și durata restaurării.

## 7. Actualizări

- [ ] Dependențe fără vulnerabilități cunoscute: `pnpm audit --prod` nu raportează nimic `high` sau `critical`.
- [ ] Digest-urile imaginilor sunt reîmprospătate lunar:
      `docker buildx imagetools inspect postgres:17-alpine --format '{{.Manifest.Digest}}'` (la fel pentru `caddy:2-alpine`). Actualizează `@sha256:` în `docker-compose.prod.yml`, apoi rulează `pnpm verify` și smoke testul înainte de a publica.
- [ ] Imaginea de bază `node:26-slim` din `apps/api/Dockerfile` se reconstruiește la fiecare actualizare: `docker compose -f docker-compose.prod.yml build --pull`.
- [ ] Sistemul de operare al VPS-ului primește actualizări automate de securitate (de exemplu `unattended-upgrades`).

## 8. Rotirea secretelor

Secretele se generează fiecare separat: `node -e "console.log(crypto.randomBytes(32).toString('base64url'))"`.

- [ ] **`TERAFOLIO_APP_PASSWORD` / `POSTGRES_PASSWORD`:** schimbă parola rolului în Postgres (`ALTER ROLE terafolio_app PASSWORD '…'`, respectiv pentru `postgres`), actualizează `.env`, apoi rulează `docker compose -f docker-compose.prod.yml up -d`.
- [ ] **`SERVER_HMAC_SECRET`:** după rotire, codurile de email în curs, codurile de rezervă 2FA și invitațiile din portalul pacientului nu mai sunt valide. Utilizatorii își regenerează codurile de rezervă din Setări → Securitate și trimit pacienților invitații noi. Anunță-i înainte.
- [ ] **`APP_ENCRYPTION_KEY`:** cu ea sunt sigilate secretele TOTP. **Nu există încă un script de re-sigilare cu cheie nouă.** Până la apariția lui, rotirea înseamnă că fiecare utilizator își reconfigurează 2FA. Rotește doar la suspiciune de compromitere.
- [ ] **SMTP:** rotește parola la furnizor, actualizează `SMTP_URL` și repornește `api`.
- [ ] Verificare după orice rotire: rulează smoke testul, apoi o autentificare completă cu 2FA pe un cont de test.

## 9. Email (SMTP)

- [ ] Domeniul din `MAIL_FROM` are SPF, DKIM și DMARC:
      `dig +short TXT exemplu.ro | grep spf1`, `dig +short TXT <selector>._domainkey.exemplu.ro`, `dig +short TXT _dmarc.exemplu.ro` (cel puțin `p=quarantine`).
- [ ] Conexiunea SMTP e criptată (`smtps://` sau STARTTLS impus de furnizor).
- [ ] Un email de test ajunge în Inbox, nu în Spam: creează un cont de test și verifică codul de confirmare.

## 10. Monitorizare

- [ ] Un monitor extern verifică `https://terafolio.exemplu.ro/api/healthz` la fiecare minut și alertează după 3 eșecuri.
- [ ] Healthcheck-ul intern e `healthy`: `docker compose -f docker-compose.prod.yml ps` arată `(healthy)` la `api` și `postgres`.
- [ ] Jurnalele nu conțin date sensibile:
      `docker compose -f docker-compose.prod.yml logs --since 24h | grep -Ei 'cookie|authKey|totp|\?code=|@'` nu afișează nimic relevant. Jurnalele Caddy nu au query string, cookie-uri, `Referer` sau `Origin`, iar `remote_ip`/`client_ip` se termină în `.0` (IP mascat /24, /48 pentru IPv6).
- [ ] Spațiul pe disc rămâne sub 80%: `df -h /var/lib/docker /var/backups`.
