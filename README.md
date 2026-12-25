<div align="center">

<img src="docs/assets/banner.webp" alt="Terafolio, encrypted practice records for psychotherapists" width="860" />

### The whole practice on one shelf, on a server that cannot read it.

Terafolio is a web app for psychotherapists in Romania. It holds client files, session protocols, the calendar, clinical scales and payments, on the phone between sessions and on the computer at the desk. It is in beta: still in development, and free of charge while the beta lasts.

[![Tests](https://img.shields.io/github/actions/workflow/status/iulian880/terafolio/verify.yml?branch=main&style=flat&label=tests&labelColor=1B342D)](https://github.com/iulian880/terafolio/actions/workflows/verify.yml)
![Encryption](https://img.shields.io/badge/encrypted%20on%20the%20device-AES--256--GCM-1F7A5A?style=flat&labelColor=1B342D)
![Offline](https://img.shields.io/badge/works-offline-1F7A5A?style=flat&labelColor=1B342D)
![Web app](https://img.shields.io/badge/React%2019-installable%20web%20app-B98543?style=flat&labelColor=1B342D)
![Server](https://img.shields.io/badge/Hono-PostgreSQL%2017-B98543?style=flat&labelColor=1B342D)
![Interface](https://img.shields.io/badge/interface-Romanian-5D7F92?style=flat&labelColor=1B342D)

**[📖 În română](README.ro.md)** · **[🖼️ Screens](#screens)** · **[🔐 Security](#-security)** · **[🧱 Architecture](#-architecture)** · **[🚀 Quick start](#-quick-start)**

<br />

<img src="docs/assets/hero.webp" alt="The client library with an open file on a computer, and the Today screen on a phone" width="100%" />

</div>

---

## ✨ Why Terafolio

<table>
  <tr>
    <td width="37%">🔐 <b>Sealed before it leaves</b></td>
    <td>Client files, notes, appointments, payments and documents are encrypted on the device. The server stores them and cannot read them.</td>
  </tr>
  <tr>
    <td width="37%">📶 <b>Works without internet</b></td>
    <td>With a PIN set, client files open and save offline. Changes wait on the device and are sent when the app is open, unlocked and online.</td>
  </tr>
  <tr>
    <td width="37%">🔀 <b>Two devices, one protocol</b></td>
    <td>If the same box was changed in two places, both versions are kept and the therapist chooses. The same goes for a client file's notes and therapy plan.</td>
  </tr>
  <tr>
    <td width="37%">📝 <b>The ACCPI protocol, in five boxes</b></td>
    <td>The session form of ACCPI, a Romanian association for integrative psychotherapy. Filled in on the phone or at the desk, with the earlier versions kept and an A4 PDF at the end.</td>
  </tr>
  <tr>
    <td width="37%">🌅 <b>The day is already prepared</b></td>
    <td>The first screen shows who comes next, what to follow up from last time, clients' replies and the reminders for tomorrow.</td>
  </tr>
  <tr>
    <td width="37%">💌 <b>A private page for each client</b></td>
    <td>Opened with a link and a separate code. The client confirms a session, asks for another time or fills in a questionnaire.</td>
  </tr>
  <tr>
    <td width="37%">🎨 <b>A shelf worth opening</b></td>
    <td>Cloth binders on an oak shelf, twelve themes, light and dark.</td>
  </tr>
</table>

## 🔁 How a note travels

```mermaid
flowchart TB
  subgraph phone["On the phone"]
    direction LR
    A["✍️ Written"] --> B["🔒 Sealed with<br/>AES-256-GCM"] --> W["📥 Waits here<br/>if offline"]
  end
  subgraph server["On the server"]
    C["🗄️ Kept sealed"]
  end
  subgraph computer["On the computer"]
    D["🔓 Opened with<br/>the same account"]
  end
  phone --> server --> computer
```

---

<a id="screens"></a>

## 🖼️ Screens

Taken from the real app, with an invented practice. The interface is in Romanian.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/assets/today.webp" alt="Today screen" /><br /><b>Today.</b> The next session, clients' replies, the agenda and the reminders for tomorrow.</td>
    <td width="50%" valign="top"><img src="docs/assets/dossier.webp" alt="Client library with an open file" /><br /><b>Library and client file.</b> Each client is a binder. The open one starts with the next session and what to follow up.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/assets/protocol.webp" alt="ACCPI session protocol, the first four boxes" /><br /><b>Session protocol.</b> The ACCPI form on lined paper: the first four of its five boxes.</td>
    <td width="50%" valign="top"><img src="docs/assets/calendar.webp" alt="Calendar, week view" /><br /><b>Calendar.</b> Repeating sessions, their status, and the time outside working hours.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/assets/scales.webp" alt="Clinical scales" /><br /><b>Clinical scales.</b> The app calculates the score and charts it over time.</td>
    <td width="50%" valign="top"><img src="docs/assets/payments.webp" alt="Payments" /><br /><b>Payments.</b> What was paid and how, what is still owed, and the receipts for cash.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/assets/reports.webp" alt="Reports" /><br /><b>Reports.</b> Sessions and income over the last twelve months.</td>
    <td width="50%" valign="top"><img src="docs/assets/appearance.webp" alt="Appearance settings" /><br /><b>Appearance.</b> Twelve themes, each light and dark, and three styles for the client files.</td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/phone-today.webp" alt="Today on a phone" width="144" />
  <img src="docs/assets/phone-dossier.webp" alt="Client file on a phone" width="144" />
  <img src="docs/assets/phone-library.webp" alt="Client library on a phone, dark theme" width="144" />
  <img src="docs/assets/phone-portal.webp" alt="The page that a client opens, on a phone" width="144" />
</p>

<p align="center"><b>On the phone:</b> the day, a client file between two sessions, the shelf in the dark theme, and the page that a client opens with a link and a code.</p>

---

<a id="when-two-devices-edit-the-same-note"></a>

## 🔀 When two devices edit the same note

<table>
  <tr>
    <td width="66%"><img src="docs/assets/conflict-1-offline.webp" alt="The computer is offline and the note waits to be sent" /><br /><b>1. The computer is offline.</b> The note is saved there and waits to be sent.</td>
    <td width="34%" rowspan="2"><img src="docs/assets/conflict-2-phone.webp" alt="The phone changes the same box" /><br /><b>2. The phone writes in the same box.</b> It is online, so its text reaches the server first.</td>
  </tr>
  <tr>
    <td><img src="docs/assets/conflict-3-choice.webp" alt="Both versions, with the differences marked" /><br /><b>3. The computer is back online.</b> Both texts are shown, with the differences marked. The therapist keeps one of them or combines both.</td>
  </tr>
</table>

Changes to different boxes merge on their own. An [end-to-end test](apps/e2e/tests/offline-provisional-conflict.spec.ts) checks that both texts survive and that the result reaches both devices.

---

## 🧩 Capabilities in detail

<details>
<summary><b>Open the full list</b></summary>

<br />

| Area | What Terafolio does |
| :--- | :--- |
| **Client files** | A shelf arranged by hand or a list, with sorting and filters for status, appointments, flags, supervision and unfinished sessions. The name is optional: a file can carry only a number and a code. Import from `.xlsx` or `.csv`. <kbd>Ctrl</kbd>+<kbd>K</kbd> searches the files, the appointments and the text of the sessions. |
| **Session protocol** | The ACCPI form with its five boxes. Each protocol gets its number automatically. A closed protocol can still be edited and keeps its earlier versions. A4 PDF, PDF with fields to fill in, and print. Notes can be dictated in Romanian where the browser recognises speech on the device. |
| **Calendar** | Agenda, week and month, repeating sessions, free hours, waiting list. The `.ics` export carries no names. An optional sync with a separate Google or Apple calendar shows only the client's code, the time and the length. |
| **Clinical scales** | PHQ-9, GAD-7, WHO-5, CORE-10, YP-CORE and stress from 1 to 10, with the score and the history of each client. The [sources of the texts](docs/reference) are documented. |
| **The client's page** | An invitation lasts 7, 30 or 90 days and needs a link and an eight-digit code, sent separately. The client can confirm, ask to move or cancel, ask for one of the offered hours, fill in a worksheet or questionnaires and leave a message. Nothing is booked until the therapist accepts. It is not an emergency channel, and the page says so. |
| **Payments and receipts** | Status and method on each session, a monthly summary and a CSV file for the accountant. Numbered receipts for cash, two copies on one A4 page. An issued receipt can be cancelled, not changed. Terafolio [does not issue invoices](docs/chitante-facturi.md). |
| **Supervision** | Files and sessions can be marked for supervision. The case summary, as a PDF, carries the code instead of the name. |
| **Documents** | PDF, PNG, JPEG, WebP and text files, up to 10 MB each and 250 MB per account, encrypted on the device. A therapy agreement and a GDPR notice can be filled in from the client file. |
| **Backup** | One file with everything, encrypted on the device with its own password. Importing it replaces the data or adds only what is missing. |
| **Account** | Verified email, a recovery kit, optional two-step sign-in with ten backup codes, unlocking with a PIN, Face ID or fingerprint, automatic lock, the list of signed-in devices, a security log and account deletion. |

</details>

---

## 🔐 Security

```mermaid
flowchart TB
  subgraph device["On the device"]
    direction LR
    P["Password<br/>Argon2id, HKDF"] --> W["Wrapping key"] --> D["Random<br/>data key<br/>AES-256-GCM"]
  end
  subgraph server["On the server"]
    direction TB
    A["Hash of the<br/>sign-in key"] ~~~ X["Wrapped<br/>data key"] ~~~ E["One envelope<br/>for each record"]
  end
  device --> server
```

- **The password stays on the device.** The server receives a separate sign-in key, the data key already wrapped, a proof that the device holds it, and sealed envelopes. Each envelope is tied to its account and its record.
- **A lost password needs the recovery kit** or a device that is still signed in. Without them nobody can open the records, not even the person who runs the server.
- **The app's code comes from the same server**, as with any web app. Encryption protects what the server stores, but it cannot protect against a server that delivers altered code.
- **The client's page has its own keys**, derived from the link and the code. It gives no access to the therapist's records.
- **Around the encryption:** a strict Content Security Policy, checked by the end-to-end tests, `__Host-` cookies, rate limits, and row-level security in PostgreSQL.

### What the server does see

| About | What it sees |
| :--- | :--- |
| **The account** | The email, sign-in times, how much the app is used, the browser, and the IP address, stored only shortened. |
| **The records** | The number, size and time of the encrypted records and documents, and how many client files, protocols and receipts there are. |
| **The clients' pages** | Which ones are open, until when, and whether the client has replied. When a client opens one, also the time, the browser and the IP address, stored only shortened. |
| **Calendar sync,** if turned on | The time, the length and the client's code, together with the sign-in details for that calendar: a Google authorization, or the Apple account address and an app-specific password. They pass through and are not stored. |
| **The recovery code,** if asked for by email | The code, which can open the records. It passes through and is not stored. |

The app lists all of this in **Setări → Securitate → Ce vede serverul**. With [statistics](docs/statistici.md) turned on by the administrator, the server also sees, in memory only, which kind of screen each signed-in account has open, such as the calendar or a client file.

---

## 🧱 Architecture

```mermaid
flowchart TB
  subgraph device["On the device"]
    direction LR
    UI["Interface<br/>React 19"] --> V["Vault<br/>Web Crypto, Argon2id"] --> DB[("IndexedDB<br/>sealed envelopes")] <--> SY["Sync<br/>field by field"]
  end
  subgraph server["On the server"]
    direction TB
    API["API<br/>Hono"] --> PG[("PostgreSQL 17<br/>row-level security")]
  end
  device <-- "HTTPS" --> server
```

| Folder | What is inside |
| :--- | :--- |
| [`apps/web`](apps/web) | React 19, TypeScript, Vite and Tailwind CSS 4, installable as a PWA. Dexie for local storage, React Aria for the controls, PDFs made in the browser. |
| [`apps/api`](apps/api) | Hono, Drizzle and PostgreSQL 17 with row-level security: accounts, sync, encrypted files, client pages, email. |
| [`packages/shared`](packages/shared) | Zod schemas for the requests and for the records inside the envelopes, and the constants of the encryption. |
| [`apps/e2e`](apps/e2e) | Playwright on the production build, on a phone and on a desktop, in Chromium and in WebKit. Also takes the pictures on this page. |
| [`deploy`](deploy), [`docker`](docker), [`scripts`](scripts) | Caddy, PostgreSQL roles, backup check, automatic deployment and the smoke test. |

---

## 🚀 Quick start

You need Node.js 26 and pnpm 12.29.0. Docker is not needed: the development server starts its own PostgreSQL.

```sh
git clone https://github.com/iulian880/terafolio.git
cd terafolio
npm install --global pnpm@12.29.0
pnpm install
pnpm dev
```

Open <http://localhost:5173> and register a test account. The verification code is in the email saved under `.data/mail/`; the terminal prints the file name. If the app cannot connect, check <http://localhost:8787/api/healthz>.

The first run writes random secrets to `.env.development` and keeps the database in `.data/pg`, on port 54320. Both stay out of git. Use invented data for development.

### Tests

Stop the development server first, because the end-to-end tests also use port 8787.

```sh
pnpm verify                                              # unit tests, types, lint, diacritics
pnpm build
pnpm -F @terafolio/e2e exec playwright install chromium  # once
pnpm -F @terafolio/e2e test
```

To take the pictures on this page again, after a build:

```sh
pnpm -F @terafolio/e2e readme
```

---

## 🚢 Deployment

The full guide is in Romanian.

| Where | What runs |
| :--- | :--- |
| [On your computer, to try it](README.ro.md#docker-compose) | Docker Compose with a local mailbox (Mailpit). |
| [On a server](README.ro.md#producție-vps-în-ue) | PostgreSQL, the migration, the API and Caddy, with automatic HTTPS. |
| [On a personal computer](README.ro.md#producție-pe-calculatorul-personal-tailscale-funnel) | Docker Desktop and Tailscale Funnel, without a domain and without open ports in the router. Optional: deploy the newest commit on `main` automatically, after its tests pass. |

Go through the [production checklist](docs/SECURITY-CHECKLIST.md) before using real records, set up database backups and test a [restore](docs/restaurare-backup.md). An installation from before 2026-12-24 needs [a few extra steps](docs/redenumire-terafolio.md) when it is updated.

---

## 📚 Documentation

In Romanian.

| Document | Contents |
| :--- | :--- |
| [Guide](README.ro.md) | Installation, production, updates, automatic deployment, tests. |
| [Production checklist](docs/SECURITY-CHECKLIST.md) · [Security notes](docs/SECURITY-NOTES.md) | HTTPS, containers, email, backup, restore and monitoring; the reviews of each stage and the accepted trade-offs. |
| [Calendar and client page](docs/calendar-portal.md) · [Receipts](docs/chitante-facturi.md) | Google and Apple calendars, invitations, questionnaires, numbered receipts. |
| [Running the beta](docs/operare-beta.md) · [Statistics](docs/statistici.md) · [Administration](docs/admin-operations.md) | Checking a backup, usage figures without content, what to look at after an update. |
| [Restoring a server backup](docs/restaurare-backup.md) | The whole server, or only something deleted by mistake; the way back. |
| [The rename from 2026-12-24](docs/redenumire-terafolio.md) | What changed, the old names kept for compatibility, updating an older installation. |
| [Design](docs/superpowers/specs/2026-12-13-terafolio-v2-design.md) · [Requirements](docs/superpowers/specs/2026-12-13-terafolio-v2-requirements.md) · [Product](PRODUCT.md) | How the app was planned and the rules it follows. |

## License

No project-wide license is included. The bundled fonts have their own [license](apps/web/src/assets/fonts/LICENSE-OFL.txt), and the texts of WHO-5, CORE-10 and YP-CORE have their own [non-commercial licenses](docs/reference/scale-who5-core-ro.md). The questionnaires and the ACCPI form belong to their respective owners; Terafolio is not affiliated with or endorsed by them.
