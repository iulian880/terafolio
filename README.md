# Terafolio

A Romanian-language web app for psychotherapists to manage client records, session notes and appointments. It encrypts clinical content on the device and synchronizes records across devices.

[Documentație în română](README.ro.md) · [Production checklist](docs/SECURITY-CHECKLIST.md) · [Security notes](docs/SECURITY-NOTES.md)

## When two devices edit the same note

One device loses its connection. A second device saves a different edit to the same field. On reconnect, the author can compare both versions and choose which text to keep or combine. The [end-to-end test](apps/e2e/tests/offline-provisional-conflict.spec.ts) checks that the result reaches both devices.

![Two browser sessions start with the same note, edit it separately, resolve the conflict and display the same merged text](docs/offline-conflict.gif)

These five frames come from a local Playwright run using synthetic records. [Read the specification](docs/superpowers/plans/2026-12-13-terafolio-v2-etapa2-biblioteca-dosar-protocol.md) or [check the latest synchronization tests](https://github.com/iulian880/terafolio/actions/workflows/verify.yml).

## Workflows

- Organize client files and filter them by appointment, supervision status or unfinished sessions.
- Record sessions using ACCPI forms and track PHQ-9, GAD-7, WHO-5, CORE-10 and YP-CORE assessments.
- Schedule appointments, export calendar entries and prepare reports.
- Share appointments, free times, worksheets and questionnaires with a client through an encrypted portal. Clients can ask for one of the offered times; nothing is booked until the therapist accepts. Replies wait on the first screen.
- Issue numbered receipts for cash payments and export the register for an accountant.
- Prepare a therapy agreement and a GDPR notice, filled in from the client file.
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
pnpm -F @terafolio/e2e exec playwright install chromium
pnpm -F @terafolio/e2e test
```

## Deployment

The [Romanian guide](README.ro.md) covers local Docker Compose, production with Caddy and hosting with Tailscale Funnel. Review the [production checklist](docs/SECURITY-CHECKLIST.md) before using real records. Configure database backups separately and test a restore. An installation from before 2026-12-24 needs [a few extra steps](docs/redenumire-terafolio.md) (in Romanian) when it is updated.

## License

No project-wide license is included. The bundled fonts have their own [license](apps/web/src/assets/fonts/LICENSE-OFL.txt).
