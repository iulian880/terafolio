---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: []
---

# Surface brief — Dosare clienți v2 (App Shell & Core Workspace)

- **Scope:** Primary web/PWA application (`apps/web`) — mobile-first shell (bottom bar + bottom sheets + safe-area) and desktop collapsible sidebar + master-detail split-view.
- **Visitor mode:** Operate
- **Audience & job:** Romanian psychotherapists managing anonymized client dossiers (`#001 · COD`), ACCPI session protocols, appointments, clinical scales (PHQ-9, GAD-7, stres 1–10), payments, supervision summaries, and zero-knowledge E2EE security settings between 50-minute sessions and at their desk.
- **Constraints:** Fixed status colors (`#2e9e4f`, `#3b82f6`, `#8a8a8a`) and ACCPI protocol palette (`#1b3a5c`, `#8c1d40`, 5 colored boxes); warm-charcoal dark mode (never pure black); self-hosted OFL fonts with full Romanian comma-below glyphs (`ș ț Ș Ț ă â î Ă Â Î`); strict CSP (`style-src 'self'`, `font-src 'self'`, zero runtime injected `<style>`); WCAG 2.2 AA; zero native browser dialogs.
- **Unresolved decisions:** Final user approval of the 7 key-screen mockups (Light + Dark) in Task 2 Step 4 before Task 12 UI implementation begins.

## Direction contract

- **THESIS:** *Atelier Pânză de Carte & Alamă* treats confidential psychotherapy records like bound linen clinical dossiers on a quiet studio shelf, refusing sterile clinical-blue SaaS dashboards and pastel wellness templates alike.
- **OWN-WORLD:** Deep forest-slate bookcloth navigation rail (`#1b342d` light / `#142621` dark), warm alabaster-chalk canvas (`#f7f6f2` light / `#1c1b18` warm anthracite dark), crisp paper work surfaces (`#ffffff` light / `#25231f` dark), burnished brass selection/accent line (`#9a6b2f` light / `#c99652` dark), therapeutic pine primary action (`#1f7a5a` light / `#34a07a` dark), paired with self-hosted **Source Sans 3** (UI), **Literata** (dossier & ACCPI paper headings), and **Source Code Pro** (tabular dossier `#001`, protocol `0001`, dates, fees).
- **STORY:** Between 50-minute sessions, the therapist opens the PWA, unlocks locally with a 4–12 digit PIN, immediately sees active dossiers, today's sessions, encrypted sync status, and vault auto-lock cadence, and completes or exports an A4 ACCPI protocol without distraction or data-loss anxiety.
- **FIRST VIEWPORT:** On desktop (≥1024px), a collapsible forest-bookcloth left rail (`228px`) anchors navigation, sync indicator, and quick lock; the master pane displays the interactive dossier shelf/list with live search, status filter chips, and `"N dosare • M cu programare azi"`; the detail pane opens the selected dossier or ACCPI paper protocol. On mobile (<1024px), a single focused column sits above a safe-area bottom bar with bottom sheets for quick actions.
- **FORM:** *Atelier Pânză de Carte & Alamă* — candidate 1 of 7 on the grounded list (selected via IMPECCABLE'S PICK over the dealt candidate 3), `seed:002a36fe23dcf2e7`. Signature interaction: tactile numbered linen dossier binders on a brass-trimmed shelf ledge with status tabs and blue pin bookmarks, paired with a distraction-free Zen/Focus paper protocol sheet.
- **FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
