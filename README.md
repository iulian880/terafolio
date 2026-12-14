# Dosare clienți

Aplicație web pentru psihoterapeuți, cu documentare conform standardului ACCPI. Funcționează pe telefon ca PWA instalabilă și pe desktop în vedere împărțită. Se sincronizează între dispozitive și are criptare end-to-end cu cunoaștere zero: serverul nu poate citi datele clinice.

> **Etapa 2** adaugă biblioteca de clienți, dosarele, planurile terapeutice, ședințele și protocoalele ACCPI cu istoric, export PDF și printare A4. Căutarea rapidă se deschide cu Ctrl/Cmd+K. Calendarul, plățile, scalele și documentele suplimentare sunt planificate pentru etapele următoare.

La actualizarea unei instalări existente, aplică migrațiile până la `0005_protocol_allocation` inclusiv înainte de a servi cereri cu noul API. Cu `DATABASE_URL_MIGRATOR` configurat, API-ul le aplică automat la pornire. Dacă rulezi migrațiile separat, execută `node apps/api/dist/migrate.js` după build, cu aceeași variabilă în mediul procesului de migrare.

## Cerințe

- Node.js **26** (vezi `.nvmrc`)
- pnpm **12**: `npm install --global pnpm@12.29.0`
- Opțional: Docker Desktop, pentru `docker compose`

Pentru dezvoltarea locală nu ai nevoie de Docker: `pnpm dev` pornește un PostgreSQL local, prin `embedded-postgres`.

## Pornire rapidă (fără Docker)

```sh
pnpm install
pnpm dev
```

- Aplicația: <http://localhost:5173>. API-ul: <http://localhost:8787/api/healthz>.
- La prima rulare se generează `.env.development` cu secrete aleatorii. Fișierul nu se publică.
- Datele PostgreSQL stau în `.data/pg` (port 54320).
- Emailurile (codurile de verificare și kitul de recuperare) se scriu în `.data/mail/`. Consola afișează calea fiecărui email salvat.

## Docker Compose

```sh
cp .env.example .env
# completează POSTGRES_PASSWORD, DC_APP_PASSWORD, APP_ENCRYPTION_KEY, SERVER_HMAC_SECRET,
# fiecare generată separat cu:
node -e "console.log(crypto.randomBytes(32).toString('base64url'))"
docker compose up --build
```

- Aplicația și API-ul: <http://localhost:8787>
- Mailpit, care afișează emailurile trimise: <http://localhost:8025>
- Rolul `dc_app`, supus RLS, se creează o singură dată, la inițializarea volumului `pgdata`, prin `docker/postgres-init/01-roles.sh`. Dacă schimbi ulterior `DC_APP_PASSWORD`, actualizează rolul manual (`ALTER ROLE dc_app PASSWORD '…'`) sau recreează volumul.
- Porturile sunt legate doar la `127.0.0.1`. În producție pui în față un reverse proxy cu HTTPS și setezi `PUBLIC_ORIGIN` la adresa publică.

Imaginea se construiește din `apps/api/Dockerfile`. Rulează ca utilizatorul neprivilegiat `node` și servește API-ul și aplicația web construită de pe același port.

## Teste și verificări

```sh
pnpm verify        # teste unitare (shared, web, api), typecheck, lint, diacritice
pnpm build         # build web + api
pnpm -F @dc/e2e exec playwright install chromium   # o singură dată
pnpm -F @dc/e2e test                               # E2E pe build-ul de producție (mobil și desktop)
```

Testele E2E pornesc un PostgreSQL temporar (port 54330) și API-ul pe portul 8787. Verifică CSP-ul strict pe fiecare pagină: orice încălcare face testul să pice.

## Structura

```
apps/
  api/      Hono + Drizzle + PostgreSQL (RLS): autentificare, sincronizare, emailuri, joburi
  web/      Vite + React + TypeScript: PWA, seif criptat (Dexie), motor de sincronizare, interfață
  e2e/      Playwright: fluxurile complete pe build-ul de producție
packages/
  shared/   contracte API (zod), plicuri criptate, constante criptografice
docker/     inițializarea PostgreSQL pentru Compose
scripts/    pnpm dev, garda de diacritice, verificarea glifelor din fonturi
patches/    patch-uri pnpm pentru dependențe (de ex. yoga-layout, compatibil cu CSP)
```

## Securitate pe scurt

- Fiecare cont are o cheie de date aleatorie (DEK), folosită pentru criptarea locală cu AES-GCM-256. DEK-ul e împachetat cu o cheie derivată din parolă (Argon2id + HKDF), cu codul de recuperare și, pe fiecare dispozitiv, cu PIN-ul.
- Serverul primește doar o cheie de autentificare derivată, DEK-ul împachetat și o dovadă a DEK-ului. Nu primește parola și nici DEK-ul.
- 2FA (TOTP) este obligatoriu și vine cu 10 coduri de rezervă. Emailurile conțin coduri, nu linkuri.
- CSP strict fără excepții, cookie `__Host-` și RLS pe tabelele cu date.

## Documentație

- Design: [`docs/superpowers/specs/2026-12-13-dosare-clienti-v2-design.md`](docs/superpowers/specs/2026-12-13-dosare-clienti-v2-design.md)
- Cerințe: [`docs/superpowers/specs/2026-12-13-dosare-clienti-v2-requirements.md`](docs/superpowers/specs/2026-12-13-dosare-clienti-v2-requirements.md)
- Planul etapei 1: [`docs/superpowers/plans/2026-12-13-dosare-clienti-v2-etapa1-fundatie.md`](docs/superpowers/plans/2026-12-13-dosare-clienti-v2-etapa1-fundatie.md)
- Direcția vizuală: [`PRODUCT.md`](PRODUCT.md), [`docs/design/`](docs/design/)
- Textele oficiale PHQ-9 și GAD-7: [`docs/reference/scale-phq9-gad7-ro.md`](docs/reference/scale-phq9-gad7-ro.md)
