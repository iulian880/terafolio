<div align="center">

<img src="docs/assets/banner.ro.webp" alt="Terafolio, dosare criptate pentru psihoterapeuți" width="860" />

### Tot cabinetul pe un singur raft, pe un server care nu îl poate citi.

Terafolio este o aplicație web pentru psihoterapeuți: dosare, protocoale de ședință după standardul ACCPI, calendar, scale clinice și încasări, pe telefon între ședințe și pe calculator la birou. Este în versiune beta: încă în dezvoltare și gratuită cât timp rămâne în beta.

**[📖 In English](README.md)** · **[🖼️ Ecrane](#ecrane)** · **[🚀 Pornire rapidă](#pornire-rapidă-fără-docker)** · **[🚢 Producție](#producție-vps-în-ue)** · **[🔐 Securitate](#securitate-pe-scurt)** · **[📚 Documentație](#documentație)**

<br />

<img src="docs/assets/hero.ro.webp" alt="Biblioteca și un dosar deschis pe calculator, ecranul Astăzi pe telefon" width="100%" />

</div>

---

Terafolio funcționează pe telefon ca PWA instalabilă și pe desktop în vedere împărțită. Se sincronizează între dispozitive și are criptare end-to-end: serverul nu poate citi datele clinice.

Aplicația include dosare ACCPI, ședințe, scale clinice, portal pentru pacienți, cu cerere de programare, mementouri, acord terapeutic cu informare GDPR, documente, logo, calendar, evidență financiară, chitanțe pentru plățile cash, rapoarte, setări, backup criptat cu parolă, sesiuni active, jurnal de securitate și ștergerea contului. Pentru instalarea în producție, vezi instrucțiunile Docker și Caddy de mai jos.

## Ecrane

Pozele sunt din aplicația reală, cu un cabinet inventat.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/assets/today.webp" alt="Ecranul Astăzi" /><br /><b>Astăzi.</b> Următoarea ședință, răspunsurile clienților, agenda și mementourile pentru mâine.</td>
    <td width="50%" valign="top"><img src="docs/assets/dossier.webp" alt="Biblioteca și un dosar deschis" /><br /><b>Biblioteca și dosarul.</b> Fiecare client are un dosar pe raft. Cel deschis începe cu următoarea ședință și cu ce ai de urmărit.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/assets/protocol.webp" alt="Protocolul de ședință ACCPI, primele patru casete" /><br /><b>Protocolul de ședință.</b> Formularul ACCPI, pe foaie liniată: primele patru dintre cele cinci casete.</td>
    <td width="50%" valign="top"><img src="docs/assets/calendar.webp" alt="Calendarul, pe săptămână" /><br /><b>Calendarul.</b> Ședințele care se repetă, statusul lor și orele din afara programului.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/assets/scales.webp" alt="Scalele clinice" /><br /><b>Scalele clinice.</b> Aplicația calculează scorul și arată cum se schimbă în timp.</td>
    <td width="50%" valign="top"><img src="docs/assets/payments.webp" alt="Încasările" /><br /><b>Încasările.</b> Ce s-a plătit și cum, ce a rămas de încasat și chitanțele pentru plățile cash.</td>
  </tr>
</table>

## Biblioteca de dosare

- În **Raft**, ține apăsat un dosar aproximativ o jumătate de secundă. Trage-l pe poziția dorită sau ridică degetul și atinge destinația. Cu tastatura, folosește Alt + ← sau →. Poți și să selectezi un dosar cu Spațiu, să navighezi la destinație cu Tab și să confirmi cu Enter. Escape anulează mutarea.
- **Sortare și filtre** permite combinarea programărilor cu statusul, marcajele, supervizarea și ședințele în lucru. Lista afișează următoarea programare din intervalul de 90 de zile. Pentru a reveni la aranjamentul personal după o altă sortare, selectează **Ordinea mea**.
- Ordinea și criteriul de sortare se sincronizează în profilul criptat. O mutare sub un filtru păstrează pozițiile dosarelor ascunse. Numele pacientului este opțional și intră în conținutul criptat al dosarului.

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
- Emailurile (codurile de verificare și, dacă îl ceri, codul de recuperare) se scriu în `.data/mail/`. Consola afișează calea fiecărui email salvat.

## Docker Compose

```sh
cp .env.example .env
# completează POSTGRES_PASSWORD, TERAFOLIO_APP_PASSWORD, APP_ENCRYPTION_KEY, SERVER_HMAC_SECRET,
# fiecare generată separat cu:
node -e "console.log(crypto.randomBytes(32).toString('base64url'))"
docker compose up --build
```

- Aplicația și API-ul: <http://localhost:8787>
- Mailpit, care afișează emailurile trimise: <http://localhost:8025>
- Rolul `terafolio_app`, supus RLS, se creează o singură dată, la inițializarea volumului `pgdata`, prin `docker/postgres-init/01-roles.sh`. Dacă schimbi ulterior `TERAFOLIO_APP_PASSWORD`, actualizează rolul manual (`ALTER ROLE terafolio_app PASSWORD '…'`) sau recreează volumul.
- Porturile sunt legate doar la `127.0.0.1`. Acest compose e pentru dezvoltare și verificare locală. Pentru producție, vezi secțiunea următoare.
- Verificare rapidă: `node scripts/smoke-docker.mjs http://localhost:8787` afișează `OK`.
- E2E pe containere: `TERAFOLIO_E2E_BASE_URL=http://localhost:8787 TERAFOLIO_E2E_MAILPIT=http://localhost:8025 TERAFOLIO_E2E_PG_CONTAINER=terafolio-dev-postgres-1 pnpm -F @terafolio/e2e test` (ultima variabilă golește limitele de rată între teste prin `docker exec`).

Imaginea se construiește din `apps/api/Dockerfile`. Rulează ca utilizatorul neprivilegiat `node` și servește API-ul și aplicația web construită de pe același port.

## Producție (VPS în UE)

`docker-compose.prod.yml` pornește PostgreSQL, migrarea, API-ul și Caddy. Caddy se ocupă de HTTPS automat (Let's Encrypt) și de HSTS. Numai Caddy publică porturi (80 și 443). Containerele au sistemul de fișiere rădăcină doar pentru citire și escaladarea privilegiilor dezactivată. PostgreSQL și Caddy primesc explicit anumite capabilități Linux, enumerate în lista de verificare. Imaginile PostgreSQL și Caddy sunt fixate prin digest. API-ul și migrarea folosesc o imagine construită local pe baza `node:26-slim`.

1. **Server:** un VPS într-un centru de date din UE, cu Docker Engine și pluginul Compose. Firewall-ul permite doar 22 (SSH, de preferat doar cu cheie), 80 și 443.
2. **DNS:** înregistrări A (și AAAA, dacă ai IPv6) pentru domeniu, către IP-ul VPS-ului.
3. **Cod și configurare:**
   ```sh
   git clone https://github.com/iulian880/terafolio.git /opt/terafolio && cd /opt/terafolio
   cp deploy/.env.prod.example .env
   # completează TERAFOLIO_DOMAIN, ACME_EMAIL, cele patru secrete (generate separat), SMTP_URL, MAIL_FROM
   chmod 600 .env
   ```
4. **Pornire:**
   ```sh
   docker compose -f docker-compose.prod.yml up -d --build
   node scripts/smoke-docker.mjs https://terafolio.exemplu.ro   # așteptat: OK
   ```
5. **Verificări:** parcurge [`docs/SECURITY-CHECKLIST.md`](docs/SECURITY-CHECKLIST.md) (HTTPS, antete, containere, email SPF/DKIM/DMARC, backup, monitorizare).

**Actualizare:**

```sh
cd /opt/terafolio && git pull
docker compose -f docker-compose.prod.yml up -d --build --pull always
node scripts/smoke-docker.mjs https://terafolio.exemplu.ro
```

Serviciul `migrate` aplică migrațiile noi înainte ca API-ul să pornească. Dacă o migrare eșuează, API-ul nu pornește și versiunea veche rămâne oprită. Fă un backup înainte de fiecare actualizare.

Dacă rulezi API-ul fără Docker, execută `node apps/api/dist/migrate.js` după build, cu `DATABASE_URL_MIGRATOR` în mediul procesului. O instalare făcută înainte de 2026-12-24 are nevoie de câțiva pași în plus: [`docs/redenumire-terafolio.md`](docs/redenumire-terafolio.md).

**Backup și restaurare:** baza de date conține numai date criptate de client și metadatele descrise în aplicație la „Ce vede serverul”. Configurează separat un backup zilnic criptat cu `age`, cu retenție de 30 de zile. Testează restaurarea lunar. Comenzile exacte sunt în [`docs/SECURITY-CHECKLIST.md`](docs/SECURITY-CHECKLIST.md), secțiunile 5 și 6, iar pașii unei restaurări în [`docs/restaurare-backup.md`](docs/restaurare-backup.md). Independent de asta, fiecare utilizator își poate descărca din aplicație un backup propriu, criptat cu parolă (Setări → Backup).

## Producție pe calculatorul personal (Tailscale Funnel)

În Docker Desktop, containerele se numesc `terafolio-api`, `terafolio-postgres`, `terafolio-caddy`, `terafolio-monitor` și `terafolio-migrate`. Grupul `terafolio` folosește volume externe existente. Dacă lipsește un volum, pornirea se oprește. Verifică mai întâi conexiunea la Docker și copiile de siguranță.

Varianta fără VPS și fără domeniu: serverul rulează în Docker Desktop pe Windows, iar Tailscale Funnel îi dă o adresă publică stabilă, `https://<calculator>.<rețea>.ts.net`, cu certificat automat și fără porturi deschise în router.

- **Configurația:** `docker-compose.funnel.yml` (peste `docker-compose.prod.yml`) și `deploy/funnel/Caddyfile`.
  - Caddy ascultă doar pe `127.0.0.1:8080`.
  - Primește IP-ul real al vizitatorului prin protocolul PROXY v2.
  - Fișierele de configurare intră în imagini, deci nu depind de partajarea discului în Docker Desktop.
- **Secretele și backup-urile** stau în `terafolio-server/` (exclus din git): `.env`, generat ca `deploy/.env.prod.example`, cu `TERAFOLIO_DOMAIN=<calculator>.<rețea>.ts.net`.
- **Doar la instalarea pe un sistem nou**, creează volumele cu `docker volume create NUME` pentru fiecare dintre `terafolio_pgdata`, `terafolio_caddy_data`, `terafolio_caddy_config` și `terafolio_calendar_config`.
- **Pornire:**
  ```sh
  docker compose -f docker-compose.prod.yml -f docker-compose.funnel.yml \
    --env-file terafolio-server/.env -p terafolio up -d --build
  tailscale funnel --bg --proxy-protocol=2 --tls-terminated-tcp=443 tcp://127.0.0.1:8080
  ```
  Funnel cere o singură dată activarea în consola Tailscale (HTTPS + Funnel). Cu `--bg`, setarea rămâne și după repornire.
- **Oprire:** `docker compose -f docker-compose.prod.yml -f docker-compose.funnel.yml --env-file terafolio-server/.env -p terafolio down` (volumele externe se păstrează). Funnel se oprește cu `tailscale funnel --tls-terminated-tcp=443 off`.
- **Publicarea automată (opțional):** `scripts/auto-publish.mjs` verifică `main` și publică un commit nou numai dacă CI-ul lui a trecut pe `main`.
  - Ordinea: backup cu restaurare de probă, păstrarea imaginilor sub numele `:inainte`, construire, pornire, smoke test pe adresa publică.
  - Dacă un pas de după backup eșuează, revine la imaginile și la commitul de dinainte și nu mai încearcă același commit. Baza de date nu se restaurează automat: o migrare deja aplicată rămâne.
  - Dacă PC-ul se oprește în timpul publicării, următoarea verificare revine singură la versiunea veche.
  - Nu face nimic dacă folderul are modificări nesalvate, fișiere noi sau nu este pe `main`.
  - Jurnalul este `terafolio-server/logs/auto-publish.log`. Conține pași, commituri și coduri de ieșire, fără rezultatul comenzilor.
  - Probă, fără nicio schimbare: `node scripts/auto-publish.mjs --dry-run`.
  - Sarcina programată, la 15 minute: `pwsh -File deploy/windows/auto-publish-task.ps1` o creează oprită, `-Enable` o pornește, `-Remove` o șterge. Are nevoie de `gh` autentificat și de utilizatorul conectat în Windows.
  - Oricine poate scrie pe `main` poate publica pe site. Protejează ramura și contul GitHub.
- **Calculatorul trebuie să fie pornit și treaz** pentru sincronizare. Când e oprit, aplicația merge offline pe celelalte dispozitive și se sincronizează la repornire.

## Teste și verificări

```sh
pnpm verify        # teste unitare (shared, web, api), typecheck, lint, diacritice
pnpm build         # build web + api
pnpm -F @terafolio/e2e exec playwright install chromium   # o singură dată
pnpm -F @terafolio/e2e test                               # E2E pe build-ul de producție (mobil și desktop)
```

Testele E2E pornesc un PostgreSQL temporar (port 54330) și API-ul pe portul 8787. Verifică CSP-ul strict pe fiecare pagină: orice încălcare face testul să pice.

Pozele din README se refac după build, cu un cabinet inventat (`apps/e2e/capture/readme`), dacă se schimbă interfața:

```sh
pnpm -F @terafolio/e2e readme
```

## Structura

```
apps/
  api/      Hono + Drizzle + PostgreSQL (RLS): autentificare, sincronizare, emailuri, joburi
  web/      Vite + React + TypeScript: PWA, seif criptat (Dexie), motor de sincronizare, interfață
  e2e/      Playwright: fluxurile complete pe build-ul de producție
packages/
  shared/   contracte API (zod), plicuri criptate, constante criptografice
docker/     inițializarea PostgreSQL pentru Compose
deploy/     Caddyfile și modelul de .env pentru producție
scripts/    pnpm dev, garda de diacritice, verificarea glifelor din fonturi, smoke test Docker
patches/    patch-uri pnpm pentru dependențe (de ex. yoga-layout, compatibil cu CSP)
```

## Securitate pe scurt

- Fiecare cont are o cheie de date aleatorie (DEK), folosită pentru criptarea locală cu AES-GCM-256. DEK-ul e împachetat cu o cheie derivată din parolă (Argon2id + HKDF), cu codul de recuperare și, pe dispozitivele unde îl activezi, cu PIN-ul.
- Serverul primește doar o cheie de autentificare derivată, DEK-ul împachetat și o dovadă a DEK-ului. Nu primește parola și nici DEK-ul.
- 2FA (TOTP) este opțional la înregistrare și vine cu 10 coduri de rezervă. Emailurile conțin coduri, nu linkuri.
- „Ține minte acest dispozitiv” este opțional la înregistrare și la autentificare. După autentificare, sesiunea din browser poate dura 30 sau 90 de zile fixe. „Mereu” reînnoiește perioada de 365 de zile la redeschiderea online. Ștergerea cookie-urilor, revocarea sesiunii sau deconectarea cer o nouă autentificare.
- Blocarea seifului rămâne activă pe dispozitivele memorate. La revenire introduci PIN-ul local sau, dacă ai ales să îl omiți, apeși „Deschide seiful” cu o sesiune validă și o conexiune la internet. Pe acest dispozitiv oricine are acces la browser poate folosi butonul. În acest mod, DEK-ul local este protejat cu AES-GCM folosind HKDF cu o cheie locală neexportabilă și un salt specific sesiunii, returnat doar la cerere după validarea cookie-ului. Poți verifica și revoca celelalte sesiuni din Setări → Securitate. Dacă deconectarea eșuează din lipsă de conexiune, seiful se blochează și trebuie să repeți deconectarea online.
- Numele pacientului este opțional și se criptează în dosar. Este vizibil pe raft după deblocare. Exporturile de calendar, încasări și supervizare omit câmpul de nume. Chitanțele și registrul lor (CSV) conțin numele plătitorului. Verifică separat orice nume introdus în text liber.
- CSP strict fără excepții, cookie `__Host-` și RLS pe tabelele cu date.
- Documentele și logoul sunt criptate pe dispozitiv cu AAD legat de cont și de identificatorul fișierului. Serverul stochează doar text cifrat, iar copia offline din IndexedDB rămâne și ea cifrată.

## Documentație

- Lista de verificare pentru producție: [`docs/SECURITY-CHECKLIST.md`](docs/SECURITY-CHECKLIST.md)
- Restaurarea unui backup al serverului: [`docs/restaurare-backup.md`](docs/restaurare-backup.md)
- Note de securitate pe etape: [`docs/SECURITY-NOTES.md`](docs/SECURITY-NOTES.md)
- Redenumirea din 2026-12-24, compatibilitate și actualizare: [`docs/redenumire-terafolio.md`](docs/redenumire-terafolio.md)
- Design: [`docs/superpowers/specs/2026-12-13-terafolio-v2-design.md`](docs/superpowers/specs/2026-12-13-terafolio-v2-design.md)
- Cerințe: [`docs/superpowers/specs/2026-12-13-terafolio-v2-requirements.md`](docs/superpowers/specs/2026-12-13-terafolio-v2-requirements.md)
- Planul etapei 1: [`docs/superpowers/plans/2026-12-13-terafolio-v2-etapa1-fundatie.md`](docs/superpowers/plans/2026-12-13-terafolio-v2-etapa1-fundatie.md)
- Direcția vizuală: [`PRODUCT.md`](PRODUCT.md), [`docs/design/`](docs/design/)
- Textele oficiale PHQ-9 și GAD-7: [`docs/reference/scale-phq9-gad7-ro.md`](docs/reference/scale-phq9-gad7-ro.md)
- Portalul, calendarul și cererea de programare: [`docs/calendar-portal.md`](docs/calendar-portal.md)
- Chitanțe și facturi: [`docs/chitante-facturi.md`](docs/chitante-facturi.md)
- WHO-5, CORE-10 și YP-CORE, surse și licențe: [`docs/reference/scale-who5-core-ro.md`](docs/reference/scale-who5-core-ro.md)
