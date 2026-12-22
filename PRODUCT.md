# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Vite + React + TypeScript (SPA/PWA, Tailwind CSS v4, React Aria Components, Dexie, Zustand, `hash-wasm`, `@react-pdf/renderer`, `vite-plugin-pwa`) + API Node 26 LTS (Hono, Drizzle ORM, PostgreSQL 17 cu Row-Level Security), monorepo pnpm. (Confirmed by user in design decision A.)

## Users

Psihoterapeuți din România (practică individuală; înregistrare deschisă, fiecare terapeut cu propriul cont izolat, fără dosare partajate). Lucrează în două contexte principale: pe telefon/tabletă între ședințe de 50 de minute pentru notițe rapide, protocoale ACCPI și programări, și pe desktop cu ecran split-view pentru gestionarea dosarelor, supervizare, raportare și evidență financiară.

## Product Purpose

**Terafolio** (fost „Dosare clienți” până la 2026-12-15) este spațiul complet de documentare clinică și organizare a cabinetului pentru psihoterapeuți (în limba română, cu suport nativ pentru standardul de protocol ACCPI). Permite gestionarea dosarelor anonimizate ale clienților, completarea și exportul PDF A4 al protocoalelor de ședință, calendarul cu recurențe, evidența plăților, scalele clinice (PHQ-9, GAD-7, stres 1–10), pregătirea supervizării și rapoartele de cabinet — cu sincronizare multi-device și funcționare completă offline.

## Positioning

Arhitectură **Zero-Knowledge / End-to-End Encrypted (E2EE)**: tot conținutul clinic, programările, sumele și documentele sunt criptate pe dispozitiv cu AES-GCM-256 (DEK/KEK) înainte de a ajunge la server. Serverul stochează doar plicuri opace și nu poate citi notițele clinice, păstrând totuși recuperarea contului prin email cu un cod de recuperare R (varianta 2, fără stocarea lui R pe server) și 2FA TOTP opțional la înregistrare.

## Operating Context

- **Ritual clinic:** ședințe standard de 50 de minute; clienții au un cod (1–4 caractere), număr de dosar și un nume opțional criptat.
- **Standard ACCPI:** formular structurat cu antet, „PROTOCOL DE ȘEDINȚĂ TERAPEUTICĂ”, chenar „PROTOCOL Nr.” (autoincrement global `0001`), grilă 2×2 și 5 casete colorate dedicate, editabil după finalizare cu istoric de revizii și export PDF A4.
- **Confidențialitate operațională:** deblocare rapidă cu PIN local (offline), auto-blocare configurabilă la inactivitate (implicit 2 min) cu ștergerea imediată a cheii și a datelor decriptate din memorie și din DOM.
- **Medii de lucru:** PWA instalabil pe mobil (iOS/Android cu safe-area și coduri de 8 cifre pe email în loc de linkuri) și aplicație desktop cu sidebar colapsabil și master-detail.
- **Locale:** strict limba română (`ro-RO`), diacritice cu virgulă (`ș ț Ș Ț`, niciodată sedilă `ş ţ`), format dată `dd.mm.yyyy`, săptămâna începe luni, fus orar `Europe/Bucharest`, moneda `RON`.

## Capabilities and Constraints

- **Funcționalități planificate (5 etape):**
  - Etapa 1 (curentă): cont complet (email verificat cu cod 8 cifre, 2FA opțional cu 10 coduri de rezervă, kit de recuperare PDF, PIN opțional sau acces printr-o apăsare în sesiunea online), login, auto-blocare, recuperare prin email, „Am pierdut 2FA” (așteptare 7 zile), profil sincronizat criptat, PWA offline.
  - Etapa 2: bibliotecă (raft și listă), dosar client, protocol ACCPI cu ecran complet, PDF A4 și printare, command palette (`Ctrl/Cmd+K`).
  - Etapa 3: calendar (Agendă, Săptămână, Lună, recurențe, export `.ics` local anonimizat) și evidență financiară (CSV contabilitate local).
  - Etapa 4: scale clinice oficiale RO (PHQ-9, GAD-7, stres 1–10), supervizare (PDF rezumat de caz), documente atașate criptate (250 MB/cont), rapoarte.
  - Etapa 5: setări complete, backup `.json` criptat, audit, ștergere cont (`ȘTERG`), producție Caddy.
  - După etape: portalul pacientului (răspunsuri în Astăzi, PHQ-9 și GAD-7 completate de pacient), mementouri pentru ziua următoare, căutare în tot textul ședințelor, acord terapeutic și informare GDPR ca PDF A4.
- **Constrângeri tehnice nenegociabile:**
  - CSP strict fără stiluri injectate la rulare (`style-src 'self'`, `font-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'`); fonturi auto-găzduite local cu suport complet `ș ț Ș Ț ă â î Ă Â Î`.
  - Fără dialoguri native (`alert`/`confirm`/`prompt`); toate dialogurile, confirmările, sheet-urile și toast-urile sunt componente custom accesibile.
  - Fără import din v1 (v2 pornește curat, de la zero).
  - Fără abonamente/plăți către platformă și fără panou admin web.

## Brand Commitments

- **Nume produs:** „Terafolio” (fost „Dosare clienți” până la 2026-12-15). Identificatorii interni (`dosare-clienti-backup`, baza locală `dosare-clienti`, prefixele `dc-`) rămân neschimbați pentru compatibilitate.
- **Culori fixe nenegociabile (standard clinic & ACCPI):**
  - Statusuri dosar: Activ `#2e9e4f`, În pauză `#3b82f6`, Încheiat `#8a8a8a`.
  - Protocol ACCPI: titlu `#1b3a5c`, chenar „PROTOCOL Nr.” `#8c1d40`, și cele 5 casete:
    1. `#e8f5f2` / `#0f9aa0` (*Cum este clientul astăzi?*)
    2. `#f1ecf8` / `#6b3fa0` (*Ce se conturează în această ședință?*)
    3. `#e9f0f8` / `#1f4e79` (*Ce am lucrat astăzi?*)
    4. `#fff6e6` / `#d9701a` (*Ce am făcut ca terapeut?*)
    5. `#fbeaf0` / `#8c1d40` (*Cu ce rămân după această ședință și ce urmăresc mai departe?*)
- **Dark mode:** tonuri calde de antracit (nu negru pur), cu opțiune Sistem / Luminos / Întunecat.
- **Restul identității vizuale:** complet nou, decis prin fluxul `impeccable` + `ui-ux-pro-max` și aprobat explicit de utilizator înainte de implementarea UI.

## Evidence on Hand

- Specificație aprobată: `docs/superpowers/specs/2026-12-13-dosare-clienti-v2-design.md`.
- Cerință originală: `docs/superpowers/specs/2026-12-13-dosare-clienti-v2-requirements.md`.
- Texte oficiale validate în română pentru PHQ-9 și GAD-7: `docs/reference/scale-phq9-gad7-ro.md`.
- Recomandări `ui-ux-pro-max`: `docs/design/ui-ux-pro-max-recommendations.md`.
- Absențe declarate: fără logo comercial final al unui cabinet anume (se folosește un logo ACCPI/cabinet neutru configurabil de terapeut în setări); fără texte juridice (DPA/termeni — furnizate ulterior de operator); toate datele de demonstrație din machete sunt sintetice.

## Product Principles

1. **Confidențialitate demonstrabilă, nu promisă:** securitatea (blocare rapidă, stare criptată, anonimizare `#001 · COD`) e vizibilă și naturală în fluxul zilnic, fără fricțiune inutilă.
2. **Calm operațional între ședințe:** interfața susține concentrarea terapeutului în cele 5–10 minute dintre ședințe, fără zgomot vizual, fără chrome gratuit și fără pierdere de date offline.
3. **Fidelitate față de standardul ACCPI:** protocolul terapeutic păstrează claritatea și demnitatea unui formular clinic structurat atât pe ecran, cât și tipărit A4.
4. **Orientare instantanee pe mobil și desktop:** aceeași claritate informațională atât cu o singură mână pe telefon, cât și în split-view desktop la birou.

## Accessibility & Inclusion

- Conformitate **WCAG 2.2 AA** în ambele teme (luminos și întunecat).
- Navigare completă din tastatură, focus vizibil, `prefers-reduced-motion` respectat, etichete asociate explicit, suport complet pentru manageri de parole și `paste` pe coduri de autentificare, `I18nProvider locale="ro-RO"`.
