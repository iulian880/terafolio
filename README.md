# Terafolio

A Romanian-language web app for psychotherapists to manage client records, session notes and appointments. It encrypts clinical content on the device and synchronizes records across devices.

[Documentație în română](README.ro.md) · [Production checklist](docs/SECURITY-CHECKLIST.md) · [Security notes](docs/SECURITY-NOTES.md)

## Workflows

- Organize client files and filter them by appointment, supervision status or unfinished sessions.
- Record sessions using ACCPI forms and track PHQ-9 and GAD-7 assessments.
- Schedule appointments, export calendar entries and prepare reports.
- Work offline and download a password-encrypted backup from **Setări → Backup**.

## Local development

Use Node.js 26 and pnpm 12.29.0. The development server starts its own PostgreSQL instance.

```sh
git clone https://github.com/iulian880/terafolio.git
cd terafolio
npm install --global pnpm@12.29.0
pnpm install
pnpm dev
```

Open [the app](http://localhost:5173) and register a test account. Read the verification code in the email file saved under `.data/mail/`. The terminal prints the filename. Check the [API health endpoint](http://localhost:8787/api/healthz) if the app cannot connect.

The first run generates secrets in `.env.development`. PostgreSQL stores data in `.data/pg` and listens on port 54320. Keep these files private and use synthetic data for development.

## Architecture

| Layer | Implementation |
| --- | --- |
| [Web app](apps/web) | React, TypeScript, Vite PWA and Dexie for local storage |
| [API](apps/api) | Hono, Drizzle and PostgreSQL with row-level security |
| [Shared contracts](packages/shared) | Zod schemas for API requests and encrypted records |
| [End-to-end tests](apps/e2e) | Playwright with mobile and desktop Chromium profiles |

## Verification

Stop the development server before running the end-to-end suite. The test API also uses port 8787.

```sh
pnpm verify
pnpm build
pnpm -F @dc/e2e exec playwright install chromium
pnpm -F @dc/e2e test
```

## Deployment

The [Romanian guide](README.ro.md) covers local Docker Compose, production with Caddy and hosting with Tailscale Funnel. Review the [production checklist](docs/SECURITY-CHECKLIST.md) before using real records. Configure database backups separately and test a restore.

## License

No project-wide license is included. The bundled fonts have their own [license](apps/web/src/assets/fonts/LICENSE-OFL.txt).
