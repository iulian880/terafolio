---
name: Terafolio
description: Terafolio, dosare clinice criptate pentru psihoterapeuți, legate ca într-un atelier de pânză de carte și alamă.
world: '002a36fe23dcf2e7'
colors:
  forest-bookcloth: '#1b342d'
  forest-bookcloth-hover: '#24443b'
  forest-bookcloth-dark: '#142621'
  rail-text: '#eef3ef'
  rail-muted: '#a3bdb4'
  alabaster-canvas: '#f8f7f3'
  paper: '#ffffff'
  paper-alt: '#f1eee6'
  linen-border: '#ddd6c7'
  linen-border-strong: '#c8beaa'
  control-border: '#887d6a'
  ink: '#1a1d1b'
  ink-muted: '#5d5b54'
  burnished-brass: '#9a6b2f'
  brass-soft: '#f5ebd9'
  pine: '#17684f'
  pine-hover: '#186449'
  pine-soft: '#e0efe7'
  pine-contrast: '#ffffff'
  danger: '#c0392b'
  danger-hover: '#a12f23'
  danger-soft: '#fdecea'
  warning: '#8a5610'
  info: '#1b4d6e'
  info-soft: '#e9f0f8'
  pin-dot: '#1b342d'
  anthracite-canvas: '#1c1b18'
  anthracite-paper: '#25231f'
  anthracite-paper-alt: '#2e2b26'
  anthracite-border: '#3a362f'
  chalk-ink: '#eeebe3'
  chalk-ink-muted: '#aba498'
  lamplit-brass: '#d4a15e'
  pine-dark: '#50be94'
  pine-contrast-dark: '#10211b'
  status-activ: '#2e9e4f'
  status-pauza: '#3b82f6'
  status-incheiat: '#8a8a8a'
  accpi-title: '#1b3a5c'
  accpi-nr: '#8c1d40'
  accpi-q1-bg: '#e8f5f2'
  accpi-q1-accent: '#0f9aa0'
  accpi-q2-bg: '#f1ecf8'
  accpi-q2-accent: '#6b3fa0'
  accpi-q3-bg: '#e9f0f8'
  accpi-q3-accent: '#1f4e79'
  accpi-q4-bg: '#fff6e6'
  accpi-q4-accent: '#d9701a'
  accpi-q5-bg: '#fbeaf0'
  accpi-q5-accent: '#8c1d40'
  lp-paper: '#fdfcf8'
  lp-paper-dark: '#ebe6da'
  lp-paper-ink: '#1a1d1b'
  lp-paper-muted: '#4f4d47'
  lp-label: '#f3ecdc'
  lp-cloth-title: '#e9dcc2'
typography:
  display:
    fontFamily: 'Literata, Georgia, Cambria, serif'
    fontSize: 'clamp(1.7rem, 3vw, 2.1rem)'
    fontWeight: 600
    lineHeight: 1.22
    letterSpacing: '-0.035em'
  headline:
    fontFamily: 'Literata, Georgia, Cambria, serif'
    fontSize: '1.5rem'
    fontWeight: 700
    letterSpacing: '-0.01em'
  title:
    fontFamily: 'Literata, Georgia, Cambria, serif'
    fontSize: '1.35rem'
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: '-0.01em'
  title-sm:
    fontFamily: 'Literata, Georgia, Cambria, serif'
    fontSize: '1.125rem'
    fontWeight: 700
  body:
    fontFamily: "'Source Sans 3', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: '0.9375rem'
    fontWeight: 400
    lineHeight: 1.5
  intro:
    fontFamily: "'Source Sans 3', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: '1.06rem'
    fontWeight: 400
    lineHeight: 1.48
  label:
    fontFamily: "'Source Sans 3', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: '0.9375rem'
    fontWeight: 600
  caption:
    fontFamily: "'Source Sans 3', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: '0.86rem'
    fontWeight: 400
    lineHeight: 1.35
  mono:
    fontFamily: "'Source Code Pro', ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: '1rem'
    fontWeight: 600
    lineHeight: 1.6
    fontFeature: '"tnum" 1'
  mono-key:
    fontFamily: "'Source Code Pro', ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: '1.15rem'
    fontWeight: 600
    lineHeight: 1
    fontFeature: '"tnum" 1'
rounded:
  sm: '6px'
  md: '10px'
  lg: '14px'
  pill: '999px'
spacing:
  xs: '0.25rem'
  sm: '0.5rem'
  md: '0.75rem'
  lg: '1rem'
  xl: '1.25rem'
  2xl: '1.5rem'
components:
  button-primary:
    backgroundColor: '{colors.pine}'
    textColor: '{colors.pine-contrast}'
    rounded: '{rounded.sm}'
    padding: '0.5rem 1rem'
    height: '2.5rem'
  button-primary-hover:
    backgroundColor: '{colors.pine-hover}'
  button-secondary:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    rounded: '{rounded.sm}'
    padding: '0.5rem 1rem'
    height: '2.5rem'
  button-secondary-hover:
    backgroundColor: '{colors.paper-alt}'
  button-danger:
    backgroundColor: '{colors.danger}'
    textColor: '{colors.pine-contrast}'
    rounded: '{rounded.sm}'
    padding: '0.5rem 1rem'
    height: '2.5rem'
  button-danger-hover:
    backgroundColor: '{colors.danger-hover}'
  button-ghost:
    textColor: '{colors.ink}'
    rounded: '{rounded.sm}'
    padding: '0.5rem 1rem'
  button-ghost-hover:
    backgroundColor: '{colors.paper-alt}'
  input:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    typography: '{typography.body}'
    rounded: '{rounded.sm}'
    padding: '0.5rem 0.75rem'
    height: '2.625rem'
  code-cell:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    typography: '{typography.mono}'
    rounded: '{rounded.sm}'
    width: '2.75rem'
    height: '3.125rem'
  page-card:
    backgroundColor: '{colors.paper}'
    rounded: '{rounded.lg}'
    padding: '1.5rem'
  lock-card:
    backgroundColor: '{colors.paper}'
    rounded: '{rounded.lg}'
    padding: 'clamp(1.1rem, 4vw, 1.6rem)'
  key:
    backgroundColor: '{colors.paper-alt}'
    textColor: '{colors.ink}'
    typography: '{typography.mono-key}'
    rounded: '{rounded.md}'
    height: '3rem'
  key-hover:
    backgroundColor: '{colors.brass-soft}'
  key-ok:
    backgroundColor: '{colors.pine}'
    textColor: '{colors.pine-contrast}'
    rounded: '{rounded.md}'
    height: '3rem'
  rail:
    backgroundColor: '{colors.forest-bookcloth}'
    textColor: '{colors.rail-text}'
    width: '228px'
  rail-link:
    textColor: '{colors.rail-muted}'
    rounded: '{rounded.sm}'
    padding: '0.625rem 0.75rem'
  rail-link-hover:
    backgroundColor: '{colors.forest-bookcloth-hover}'
    textColor: '{colors.rail-text}'
  bottom-link-active:
    backgroundColor: '{colors.brass-soft}'
    textColor: '{colors.ink}'
    rounded: '{rounded.sm}'
    height: '2.75rem'
  settings-row:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    padding: '0.85rem 0.95rem'
  settings-row-active:
    backgroundColor: '{colors.brass-soft}'
  ledger-row:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    padding: '0.85rem 1rem'
    height: '3.5rem'
  ledger-row-hover:
    backgroundColor: '{colors.paper-alt}'
  save-badge:
    backgroundColor: '{colors.pine-soft}'
    textColor: '{colors.ink}'
    rounded: '{rounded.pill}'
    padding: '0.35rem 0.75rem'
  save-badge-pending:
    backgroundColor: '{colors.brass-soft}'
  save-badge-danger:
    backgroundColor: '{colors.danger-soft}'
  dialog:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    rounded: '{rounded.lg}'
    width: '30rem'
  sheet-handle:
    backgroundColor: '{colors.linen-border-strong}'
    rounded: '{rounded.pill}'
    width: '2.6rem'
    height: '0.3rem'
  landing-cta:
    backgroundColor: '{colors.pine}'
    textColor: '{colors.pine-contrast}'
    rounded: '{rounded.md}'
    padding: '0.85rem 1.6rem'
    height: '3.25rem'
  landing-page:
    backgroundColor: '{colors.lp-paper}'
    textColor: '{colors.lp-paper-ink}'
    padding: '1rem 1.4rem 1.4rem'
    width: '23rem'
  landing-sheet:
    backgroundColor: '{colors.lp-paper}'
    textColor: '{colors.lp-paper-ink}'
  landing-contents-entry:
    textColor: '{colors.lp-paper-ink}'
    padding: '1rem 0.25rem'
    height: '2.75rem'
---

# Design System: Terafolio

## Overview

**Creative North Star: "Atelier Pânză de Carte & Alamă" (The Bookcloth & Brass Atelier)**

Confidential psychotherapy records are treated as bound linen dossiers on a quiet studio shelf. The chrome is deep forest-green bookcloth: the desktop navigation rail, the mobile header and the cover half of the entry screens. The work happens on paper: white sheets in light mode, warm anthracite sheets in dark mode, set on an alabaster or charcoal canvas. A single burnished brass line is the trim that binds the two. It edges the rail and the mobile header, crowns the lock card, marks the selected row and underlines every text link. Pine green is reserved for the one action that moves the therapist forward.

The system refuses sterile clinical-blue SaaS dashboards and pastel wellness templates. It is an Operate-mode tool used between 50-minute sessions, so it stays calm: flat paper with hairline linen borders, serif headings that read like dossier labels, and mono tabular figures wherever a number has to be read exactly (codes, PINs, fees). Security is shown as quiet, factual state (the save badge, the security status list, the ledger of actions), never as alarm.

Phase 2 adds the library, client dossier, ACCPI session protocol and command palette to the account, lock, recovery and settings screens. Phase 3 adds the recurring calendar (Agendă, Săptămână, Lună), appointment sheet, anonymized `.ics` export, dossier `Programări` tab, protocol payment bar and monthly financial summary with accounting `.csv` export.

The product is named Terafolio. Internal ids follow it: the IndexedDB database `terafolio`, the `tf-` class prefix and the `terafolio.` storage keys. The presentation page at `/bun-venit` („Raftul cu dosare”) takes the same atelier outward: a bookcloth panel holds a shelf of binder spines, choosing one pulls its paper page out, and the protection band sets what the therapist sees beside what the server sees.

**Key Characteristics:**

- Forest bookcloth chrome, paper work surfaces, one brass trim line.
- Pine green for primary actions only. Brass for selection, focus, links and trim.
- Literata for headings, Source Sans 3 for UI, Source Code Pro for every exact number.
- Flat, hairline-bordered paper. Shadows are soft and ambient, reserved for floating layers.
- A warm-charcoal dark mode that is never pure black.
- Romanian-only copy with comma-below ș ț Ș Ț.

## Colors

A warm, low-chroma library palette: forest cloth, linen paper and brass hardware, with pine as the only saturated action color.

### Primary

- **Therapeutic Pine** (#17684f light, #50be94 dark): primary buttons, the keypad OK key, checked choice chips, the save badge's "synced" tone and positive status values (`Activă`, `Setat`). Hover deepens to #186449 in light mode and lifts to #69cfa9 in dark. Text on pine is white in light mode and #10211b in dark.

### Secondary

- **Burnished Brass** (#9a6b2f light, Lamplit Brass #d4a15e dark): the trim line (2px rail edge, 2px mobile-header base, 3px lock-card crown), the focus ring, the caret, link underlines, the progress bar, secondary and input hover borders, and the pending save tone. **Brass Soft** (#f5ebd9 light, #352b1d dark) fills selected settings rows, the active bottom-nav item, keypad hover and the text selection.

### Tertiary

- **Forest Bookcloth** (#1b342d light, #142621 dark): the desktop rail (228px, collapsing to 68px), the mobile header, the entry cover panel and the active tab. Rail text is #eef3ef, muted rail text is #a3bdb4 (#98b2a8 dark), and inside the rail the focus ring switches to #d4a15e.

### Neutral

- **Alabaster Canvas** (#f8f7f3) / **Anthracite Canvas** (#1c1b18): the page background.
- **Paper** (#ffffff) / **Anthracite Paper** (#25231f): cards, dialogs, inputs and rows. **Paper Alt** (#f1eee6 / #2e2b26) is used for row hover, keypad keys, dialog footers and disabled fields.
- **Linen Border** (#ddd6c7 / #3a362f) for hairlines between rows. **Linen Border Strong** (#c8beaa / #4d473d) for card and dialog edges. **Control Border** (#887d6a) for the edges of inputs, choice chips and secondary buttons (3:1 against paper).
- **Ink** (#1a1d1b / #eeebe3) for text. **Ink Muted** (#5d5b54 / #aba498) for descriptions, captions and placeholders.
- **Feedback:** danger #c0392b (dark #e06457) on #fdecea; warning text #8a5610 (dark #e0b270) on the brass-soft tint; info #1b4d6e (dark #8ec0e8) on #e9f0f8.
- **PIN dot** (`--color-pin`: #1b342d light, #d4a15e dark): fill for entered PIN dots. Bookcloth in light mode, brass in dark, so the dots stay visible on either paper.
- **Landing paper** (scoped to `.lp`, landing only): warm paper `--lp-paper` #fdfcf8 (#ebe6da in dark, so sheets stay light paper on the anthracite canvas), ink #1a1d1b, muted #4f4d47, spine labels #f3ecdc (#e6dcc6 dark), cloth-panel heading #e9dcc2. Headings on landing paper are forest #1b342d.
- **Binder cloths** (`.lp-c-<id>` sets `--cloth` and spine height `--h`): protocol #8fa58b, programari #c4a57a, plati #e2d8c2, scale #4e7a63, supervizare #a59a6f, securitate #b9c2a9. They colour spines, the pulled page's top edge and the contents chips, nothing else.

### Fixed brand constraints

- **Dossier status:** Activ #2e9e4f, În pauză #3b82f6, Încheiat #8a8a8a.
- **ACCPI protocol:** title #1b3a5c, "PROTOCOL Nr." frame #8c1d40, and five boxes (background / accent): #e8f5f2 / #0f9aa0, #f1ecf8 / #6b3fa0, #e9f0f8 / #1f4e79, #fff6e6 / #d9701a, #fbeaf0 / #8c1d40. These are defined in tokens.css but not used yet. They are fixed by the brief.

### Named Rules

**The Fixed Palette Rule.** The status colors and the ACCPI protocol palette are non-negotiable brand constants. They never shift between themes, are never retuned for harmony, and are never used for anything other than dossier status and the ACCPI protocol.

**The One Pine Rule.** Pine marks the forward action and positive state only. Selection, focus and emphasis are brass. If a screen has two pine buttons, one of them is wrong.

**The Warm Charcoal Rule.** Dark mode is warm anthracite (#1c1b18 canvas, #25231f paper). Pure black (#000) is never a surface color. It appears only as low-alpha shadow ink.

## Typography

**Display Font:** Literata (fallback Georgia, Cambria, serif). A bookish serif for page titles, section titles and dialog titles, set slightly tight (-0.01em to -0.035em) like a stamped dossier label.
**Body Font:** Source Sans 3 (fallback system-ui, Segoe UI, sans-serif) for all UI text, at 400, 600 and 700.
**Label/Mono Font:** Source Code Pro at 400 and 600, always with tabular figures, for codes, PINs, backup codes, the TOTP secret and numeric fields (`.tf-field-mono`).

All three families are self-hosted woff2 files under the OFL with full Romanian glyph coverage (ș ț Ș Ț ă â î). The PDF uses TTF copies from `src/pdf/fonts`.

### Hierarchy

- **Display** (Literata 600, clamp(1.7rem, 3vw, 2.1rem), line-height 1.22, -0.035em, `text-wrap: balance`): the h1 on entry, lock and settings screens.
- **Headline** (Literata 700, 1.5rem): `.tf-page-title` on standalone page cards.
- **Title** (Literata 600, 1.35rem, line-height 1.4): settings section headings (h2).
- **Title Small** (Literata 700, 1.125rem): dialog and sheet titles. The security status card heading uses Literata 600 at 1.05rem.
- **Intro** (Source Sans 3 400, 1.06rem, line-height 1.48, muted): the lead sentence under a display heading.
- **Body** (Source Sans 3 400, 0.9375rem, line-height 1.5): default UI text and inputs. Inputs inside entry forms step up to 1rem.
- **Label** (Source Sans 3 600, 0.9375rem): field labels, legends and button text (buttons run 0.875 / 0.9375 / 1rem by size).
- **Caption** (Source Sans 3 400, 0.86 to 0.88rem, line-height 1.35, muted): row descriptions and badge text.
- **Mono** (Source Code Pro 600, 1rem, line-height 1.6, tabular): code lists and secrets. Code cells use 1.25rem and keypad digits 1.15rem.

**The Exact Figure Rule.** Source Code Pro is only for what is typed or copied character by character: one-time codes, backup and recovery codes, the TOTP secret, the ACCPI number and the guest code of the portal. Money, dates, hours and dossier numbers use Source Sans 3 with tabular figures.

## Layout

- **Breakpoints:** 1024px switches the shell from mobile (single column, forest header, fixed bottom bar with safe-area padding, sheets instead of dialogs) to desktop (228px collapsible rail and master-detail). Entry screens split into cover and form at 900px. Field pairs go to two columns at 680px. Code text and entry padding tighten at 420px and below.
- **Containers:** the main area is capped at 72rem with 1.5rem padding (mobile: 1rem, plus 5.5rem bottom clearance for the bar). Entry forms are capped at 26rem. Single-column settings are capped at 52rem.
- **Settings master-detail (desktop):** `.settings-split` is a 76rem grid with a sticky master column of minmax(17rem, 21rem) and a fluid detail column, separated by a clamp(1.5rem, 3vw, 2.5rem) gap. The master holds the h1, the section list and the security status card. The detail column opens with `.settings-topbar` (section title, description, save badge).
- **Entry split (≥900px):** a forest cover panel at minmax(22rem, 40%) carries the brand, the binder-shelf illustration and the "encrypted on device" line. The form column is centered.
- **Spacing rhythm:** recurring steps are 0.25, 0.5, 0.75, 1, 1.25 and 1.5rem, with 0.375 and 0.625rem inside controls. Vertical form stacks use a 1.05rem gap and preference groups 1.65rem. These are observed values, not custom properties.
- **Touch targets:** at least 44px (2.75rem) for bottom-nav items, choice chips, checkboxes, link-styled buttons and the sync indicator. Keypad keys are 3rem.

## Elevation & Depth

Flat paper on canvas, separated by hairline linen borders first and shadows second. Shadows are soft and ambient (never hard offsets) and grow only with how far a layer floats.

**Shadow Vocabulary:**

- **sm** (`0 1px 2px rgba(26,29,27,0.06)`; dark `0 1px 3px rgba(0,0,0,0.28)`): resting cards, page cards and secondary buttons.
- **md** (`0 6px 20px rgba(26,29,27,0.12)`; dark `0 8px 24px rgba(0,0,0,0.42)`): the lock card, toasts and the mobile bottom bar.
- **lg** (`0 16px 36px rgba(26,29,27,0.18)`; dark `0 18px 42px rgba(0,0,0,0.56)`): dialogs and sheets.
- **Overlay:** rgba(20,38,33,0.48) light, rgba(12,11,9,0.72) dark. Page scroll is locked while a modal is open.

**The Paper Stack Rule.** Rows and list items never get their own shadow. They are separated by 1px linen hairlines inside one bordered container (the settings section list and the security ledger).

On the landing, `.lp-sheet` takes shadow md and the pulled `.lp-page` floats with a deeper ambient shadow (`0 18px 40px rgb(0 0 0 / 0.34)`) because it sits on dark cloth. The brass ledge under the spines carries `0 8px 14px rgb(0 0 0 / 0.3)`. All three are soft and centred below; none is an offset.

## Motion

Motion says where something went. All of it lives in `styles/motion.css` and `ui/motion.ts`, uses transform, opacity and clip-path only, and is off with `prefers-reduced-motion`. No inline styles: keyframes, the Web Animations API and View Transitions.

- **Between screens** (`shell/route-motion.ts`): neighbours in the navigation slide sideways, in the direction of their place in the bar. A dossier or a protocol comes closer, and moves away on return. On phones the chosen folder grows into the cover of its dossier and goes back to its place on the shelf; beside the shelf, on wide screens, the cover swings open.
- **Selection:** the marker of a segmented control or of the navigation slides to the new item (360 ms).
- **Sheets** rise with a little weight and leave as a picture of themselves, while the page is already usable.
- **Theme:** a new theme spreads over the app in one circle, from the tile that was touched (620 ms).
- **Astăzi:** the land rises in layers, then the light. Water, stars and northern lights keep moving for less than a minute.
- **Never in the way:** a browser sends no touch to the page while a transition runs. `installPassThrough` ends the movement at the first touch and hands it to the button under the finger, so a quick user loses nothing. The second half of a double tap is ignored.
- **Presses:** buttons give in to 96.5%. Nothing bounces, and nothing moves on its own while someone writes.

## Shapes

Gently rounded, like bound board corners: 8px (`sm`) for buttons, inputs, code cells, nav links and chips. 12px (`md`) for banners, toasts, row containers, keypad keys and the PIN field. 16px (`lg`) for cards, dialogs and the top corners of sheets. 999px pills are used only for the save badge, the sheet handle and the scrollbar thumb. Circles are reserved for PIN dots and status dots.

Borders are 1px throughout. The only heavier lines are the brass trim (2px on the rail edge and mobile header, 3px on the lock-card crown) and the 1.5px PIN-dot ring. Icons are inline SVG line icons (1.75 stroke, round caps and joins) at 1, 1.125 and 1.375rem.

Landing paper (`.lp-page`, `.lp-sheet`) has square corners like a sheet pulled from a binder. Spines are 4px at the head and 2px at the foot.

**The Brass Trim Rule.** Brass edge lines belong to the binding: the rail, the mobile header, the lock card and, on the landing, the bookcloth panel's 3px edge and the top edges of paper sheets. Status, severity and selection are never signalled with a colored side stripe. Banners and toasts use a full border plus a soft tint and a leading icon. Selected rows use a brass-soft fill with an inset 1px brass ring.

## Components

### Buttons

Quiet bookbinder's hardware: solid where it acts, paper where it waits.

- **Shape:** 6px radius, 1px border, Source Sans 3 600. Sizes: sm 2rem (0.375rem 0.75rem), md 2.5rem (0.5rem 1rem), lg 2.875rem (0.625rem 1.25rem). Inside forms and dialogs buttons wrap text and are at least 2.8rem tall.
- **Primary:** pine fill with pine border; hover pine-hover.
- **Secondary:** paper fill, control-border edge, sm shadow; hover paper-alt with a brass border.
- **Danger:** danger fill; hover danger-hover. Used for destructive and exit actions (for example `Deconectează-te`).
- **Ghost:** transparent; hover paper-alt.
- **Link-styled ghost:** in entry link groups and dialog bodies, ghost buttons that switch mode ("Deblochează cu parola contului", "Folosește alt cont") read as the links beside them: weight 600, brass underline at a 0.28em offset, 2.75rem tall, turning pine on hover with no fill.
- **States:** focus is a 2px brass outline at a 2px offset. Disabled is 0.56 opacity with a not-allowed cursor. Transitions are 140ms ease on color properties only.

### Inputs

- **Text field:** paper, control-border edge, 6px radius, 2.625rem tall (2.95rem in entry stacks), 0.5rem 0.75rem padding. Hover gives a brass border. Focus gives a brass border plus a 2px brass outline. Invalid gives a danger border with a 600-weight danger-hover message below. Disabled is paper-alt with muted text. A password toggle sits inside the right edge.
- **Mono numeric field** (`.tf-field-mono`): the same input in Source Code Pro with tabular figures, for numbers such as fee and session length.
- **Code input:** one cell per digit, 2.75 × 3.125rem, Source Code Pro 600 at 1.25rem. Cells flex to fill the row inside forms. Paste is supported.
- **Choice chips:** radio labels as 6px chips with a control-border edge. When checked they take a pine-soft fill and a pine border.

### Cards and containers

- **Page card:** paper, strong linen border, 14px radius, 1.5rem padding (clamp(1rem, 3vw, 2rem) in settings), sm shadow.
- **Banner:** full 1px border plus a tinted fill plus a leading icon. Tones are info, success (pine), warning (brass border, warning text) and danger.
- **Toast:** a dark pill centred above the bottom bar, with at most one action (`Anulează`). A plain confirmation leaves after 3.5 s, one with an action after 8 s. Warnings and errors use the light card with a tone-colored border and stay longer.

### Navigation

- **Rail (desktop):** forest bookcloth, 228px wide (68px collapsed, 160ms width transition), with a 2px brass right edge. Links are muted rail text. Hover uses the rail-hover fill. The current page gets a translucent brass fill (rgba(212,161,94,0.2)) with a brass border. The footer holds the sync indicator and a "Blochează acum" lock button.
- **Mobile header and bottom bar:** a forest header with a 2px brass base. The bottom bar is paper with a strong top border, md shadow and safe-area padding. The active item gets a brass-soft fill with a brass border.
- **Settings:** five sections, `Cabinet`, `Aspect`, `Securitate`, `Backup` and `Ajutor`. On phones they are one row of icon tabs; on desktop a list with captions beside the open section. `Ștergerea contului` and `Ce vede serverul` are reached from Securitate.
- **Segmented controls (`.segments`):** every choice between a few exclusive options uses the same track with a marker that slides to the selected item (`data-glide`).

### Signature: Lock card and PIN keypad

Users who explicitly choose access without a PIN get a single “Deschide seiful” button in a valid online session. Anyone with access to that browser can use it. Enabling a PIN removes this shortcut. With a PIN, a paper `.lock-card` with a 3px brass crown, md shadow and 14px radius holds a centered PIN pad. The real `<input type="password">` stays in the form for labels, physical keyboards and assistive tech, and is drawn as a row of 0.8rem dots, one for each digit of the PIN set on this device (4–12). Until all of them are filled, OK stays disabled. Empty dots have a 1.5px strong-linen ring; filled dots take `--color-pin`. Focus rings the whole dot field in brass. Below it sits a 3 × 4 `.keypad` grid of 3rem paper-alt keys in Source Code Pro (hover brass-soft, press 1px down, 120ms ease-out). The bottom row is "Șterge" (sans text key), 0 and a pine OK key. An sr-only live region announces the digit count.

### Signature: Save badge and security status

- **Save badge:** saving is expected to work, so nothing is shown while it does. A pill with a leading dot appears only when edits are not safe or not synced: danger for a save or sync error, brass for work kept offline with its pending count. A passing sync never moves the page. The dot beside the product name (or in the rail) always shows the sync state and opens its details.
- **Security status:** each row in Securitate ends with its own state word (`Setat`, `Activă`, `Configurat`).

### Signature: Security ledger

Security actions are a ledger, not a button pile. A borderless list inside one 10px bordered container. Each `.ledger-row` is a full-width button at least 3.5rem tall: title plus muted caption, an optional pine state word (`Setat`, `Activă`) and a chevron. Hover is paper-alt. Focus is an inset 2px brass outline. Busy rows show a progress cursor. The exit action sits below a hairline, as a danger button.

### Dialogs and sheets

Custom dialogs only. Desktop dialogs are paper, 14px radius, lg shadow and 30rem wide (24 / 40rem variants), with a header (Literata title, hairline) and a paper-alt footer. On mobile the same content opens as a bottom sheet: full width, at most 85dvh, 14px top corners, safe-area bottom padding, and a 2.6 × 0.3rem pill drag handle in strong linen.

### Workspace appearance

Setări → Aspect has four independent choices: light, dark or system; the theme; the style of the dossiers; the spacing. The theme gallery shows twelve small landscapes, each at the hour that suits it. “Revino la aspectul inițial” restores Pădure and Atelier and keeps the choice of light or dark.

The themes are Pădure, Trandafir, Lavandă, Piersică, Salvie, Ocean, Prună, Grafit, Auroră, Apus, Miezul nopții and Chihlimbar. Each is a pair of hues in `styles/palettes.css`: a cover color and a second light, plus the colors of its landscape. The picker, the workspace and the scene on Astăzi read the same values. All twelve were measured in both modes, at five hours of the day: 4.5:1 for text and 3:1 for control edges.

Atelier is wood and bookcloth. Petale has a pressed sprig, rounded stationery and serif initials. Studio has sans-serif headings, compact index cards and flat controls. Dossier status colors, ACCPI paper and exported documents keep their original definitions in every combination.

### Library binders and list

The library opens at full width. Manila folders rest on pale oak shelves. A blue ribbon marks pinned dossiers. Each link shows the code, the optional patient name and a written status beside a dot. Keep clinical text off the cover. The selected folder has a two-tone pine and ivory outline. The local SVGs are decorative. Columns follow the width of the library pane, from two on small phones and three on regular phones to six on wide screens. List mode preserves the sort order and shows upcoming appointments. At 1024px and up, selecting a folder opens a second scrolling pane. Returning restores focus to that folder.

Keep status and supervision one tap away. The sort sheet combines appointment availability, marked folders and unfinished sessions. The encrypted profile stores the selected sort and the personal order. A 400ms hold lifts a folder. Drag to a slot or release and tap the destination. Space selects a folder, Alt + Left or Right moves it, and Escape cancels. Filtering preserves hidden slots. Reduced motion suppresses animated movement and vibration.

### Astăzi

The first screen after unlocking answers “what now”. The landscape carries the next session with `Începe ședința`; after the last one it says so and names the next appointment of the week. Below it come the agenda, unfinished protocols, what is to be collected and, when nothing is booked, the recent dossiers. The light follows the hour (5–9 dawn, 9–17 day, 17–21 dusk, 21–5 night) and words always sit on the dark side of the picture.

### Dossier tabs

The dossier opens under its own cover: back, the name plate with status and session count, the bookmark, and one primary action, `+ Ședință nouă`. Four tabs fit in one row of a phone: `Rezumat`, the first two sections in the order chosen by the therapist (initially `Ședințe` and `Plan`) and `Mai multe`.

`Rezumat` answers what is needed in the minutes before a session: an unfinished protocol, the next appointment, unpaid sessions, the conclusion of the last session and what to follow. `Ședințe` is a list of sessions with date, a line of preview and the payment. `Mai multe` holds the remaining sections, the case tools and the actions on the dossier. The delete dialog offers the `.csv` of payments before code confirmation.

### Calendar (Agendă, Săptămână, Lună)

A three-way segmented switcher toggles between `Agendă` (days with a date stamp and an `Azi` mark), `Săptămână` (an hour grid on wide screens, a list on phones) and `Lună` (a date grid with the chosen day below). Free hours, the waiting list, working hours, Google and Apple sync and the `.ics` export sit in one menu, `Organizare`. The button carries a mark when something waits for an answer. Outside-month cells use `paper-alt` with muted ink rather than reduced opacity so contrast stays AA in both themes.

### Appointment sheet and `.ics` export

Creating or editing an appointment opens a Dialog on desktop or bottom Sheet on mobile. Recurring occurrences present a two-option scope switcher (`Doar această ocurență` / `Toată seria`) and a quick action (`Marchează efectuată și deschide protocolul`) that links directly to the ACCPI protocol. The `.ics` export dialog leads with a warning banner stating that exported `.ics` files are unencrypted and anonymized (`Ședință #NNN`, no client codes or notes).

### Protocol payment bar and Financial summary

A session has one ending. `Încheie` opens a sheet with the payment (status, method, amount) and an optional next appointment, then returns to the dossier. Answers save themselves, so there is no save button. Full screen, supervision, earlier versions, PDF and printing are in the `Mai multe opțiuni` menu. A finished session shows its payment below the sheet; changing it creates no clinical revision.

`De încasat` follows one rule everywhere (`unpaidSessions`): marked unpaid, with an amount, and finished or dated before today. Astăzi, the dossier and Rapoarte → Încasări collect it in two taps, `Încasează` and then the method, and `Anulează` takes it back.

`Încasări` shows one month: collected, to be collected, methods, and a table that becomes a list on phones. One control per row holds both status and method. The month or the whole history exports as UTF-8 BOM `.csv`.

### ACCPI sheet

The sheet stays light in either theme. Navy headings, a wine protocol number and five fixed question colors follow the printed form. Each answer grows with a hidden text mirror. At 390px, metadata fits two columns with 44px date and therapist inputs. Focus mode removes workspace navigation. Provisional numbers block PDF and printing.

### Command palette

Ctrl/Cmd+K or the search button opens a combobox over grouped actions, dossiers and protocols. Arrow keys move the brass selection, Enter runs the command and Escape closes the dialog. Result rows are at least 44px high. Search terms stay in the open dialog.

### Entry cover illustration

Desktop entry screens (≥900px) show a CSS-drawn shelf of five linen binders (sage, tan, cream, forest and khaki spines with ruled brass-framed labels and ring holes) on a brass ledge, over faint woven bookcloth texture. It is decorative, drawn entirely in CSS, and stays within the CSP.

### Clinical scales and trend chart

The `Scale & Evoluție` tab filters by scale with chips (`Toate`, `PHQ-9`, `GAD-7`, `Stres 1–10`) and opens the scale form as a Dialog on desktop and a bottom Sheet on mobile. Each item is a fieldset of `aria-pressed` answer buttons at least 44px high. A positive PHQ-9 item 9 raises a persistent danger Banner (`Alertă clinică`) above the tabs. The trend chart is hand-drawn SVG: geometry lives in attributes and colour in CSS classes, so it stays inside the CSP. Severity bands are tinted, and risk points are filled `danger`. Each point is a focusable group with a transparent 28-unit hit circle, so it measures at least 24px on a 390px screen (WCAG 2.5.8). An `aria-live` caption repeats the score and severity of the focused point.

### Encrypted documents tab

`Documente (n)` lists files as hairline rows: name, size, date and the pinned state, followed by icon buttons (open, download, `Disponibil offline` toggle with `aria-pressed`, delete) at 44px. A `<meter>` above the list shows quota use out of 250 MB. Upload uses a visually hidden file input behind a primary button. Rejections (type, size, quota, offline) appear inline with `role="alert"`. Deletion always goes through the custom confirmation Dialog.

### Practice logo

Profile → `Logo cabinet` previews the decrypted logo from a revocable `blob:` URL, with replace and remove actions. The same logo replaces the ACCPI emblem in the protocol header and in the protocol PDF. Without a logo, the original emblem stays.

### Supervision marker and case summary

A brass-soft `În supervizare` pill (`.tf-supervision-badge`) marks dossiers on binders, in the table, in the dossier header and on marked sessions. The Library has an `În supervizare` filter chip. The `Rezumat de caz PDF` dialog has radio counts (3/5/10/all), plan and scales checkboxes, a live preview line and a mandatory anonymity confirmation checkbox. A warning Banner explains every block (provisional numbers, no finalized sessions).

### Reports dashboard

`Rapoarte` has two pages, `Activitate` and `Încasări`. Activitate opens with three figures (`Dosare active`, `Ședințe luna aceasta`, `Rata anulare & neprezentare`) set in one ruled row, without cards, followed by two 12-month SVG bar charts (sessions; revenue by payment method). Each month is a focusable group whose full-height hit rect spans its slot, and an `aria-live` tooltip announces the exact values. On narrow screens the chart scrolls inside its frame and starts at the current month, so the page itself never scrolls sideways.

### Sessions panel

Securitate → `Sesiuni active` is a hairline ledger (`.tf-account-list`). Each row shows the device name (derived from the browser string, e.g. `Chrome pe Windows`), with last activity and the truncated IP below it in small muted text. The current device shows an `Acest dispozitiv` state label instead of a button. Every other row has a secondary `Revocă` button whose accessible name includes the device. Revoking, or `Deconectează celelalte dispozitive` (shown when there are 2+ sessions), always confirms in the custom Dialog with a danger action. A revoked device is signed out on its next request.

### Security journal

`Jurnal de securitate` follows the Sessions panel on the same ledger pattern. Each row has a bold Romanian event label, a `<time>` and a muted `· device · IP` tail. It shows the last 50 events, never clinical data. Loading and errors use an inline Banner with a retry button.

### Backup screen

Setări → `Backup criptat` has two titled sections in one card:

- **Exportă backup:** a warning Banner says the backup password cannot be recovered. Below it are two PasswordFields with a live character counter (minimum 10) and a primary `Exportă backup` button with a download icon. The button stays disabled until both fields match.
- **Importă backup:** a secondary file-picker button over a hidden input, followed by the chosen file name in muted text. Then a PasswordField and a radio fieldset (`Adaugă doar ce lipsește` / `Înlocuiește tot`). `Înlocuiește tot` always opens a danger confirmation Dialog.

Progress appears in one `aria-live` line. Errors (wrong password, invalid file, document unavailable) appear in an inline danger Banner.

### Backup banner

When at least one dossier exists and the last backup on this device is older than 30 days (or there is none), one quiet line closes the Astăzi screen, with `Fă un backup` and `Amână`, which hides it for 7 days. It appears on no other screen.

### Account deletion

Setări → `Ștergerea contului` puts a danger Banner first (`Ștergerea este definitivă`), with the consequences and the 30-day operator backup expiry. Under it are underlined brass links to `Mergi la Backup` and `Ce vede serverul`. The form asks for the account password and a typed `ȘTERG` confirmation (the version without diacritics is accepted too). The danger submit stays disabled until both are valid. After deletion, local data is wiped and the app returns to `/autentificare`.

### „Ce vede serverul”

A plain reading page (`.tf-server-view`), reached from Securitate and from account deletion, not from the settings navigation. It has a short intro, a bulleted list of the technical metadata the server keeps, a `Ce nu vede niciodată` subheading with the zero-knowledge statement, and a muted note on operator backups. In-content links are underlined, brass, 600 weight, with a 44px hit height.

### Presentation page (`/bun-venit`)

„Raftul cu dosare” is the page for devices without an account (`src/features/landing/`). Every class is prefixed `lp-` and scoped under `.lp`; `landing.css` loads only with the landing chunk. Header: brand plus an underlined brass `.lp-link` to `/autentificare`. Hero (two columns from 1024px): Literata 600 h1 at clamp(2.2rem, 1.5rem + 2.2vw, 3.15rem) with one pine word, a muted lead, the pine `.lp-cta` (3.25rem tall, 10px radius) beside a brass link to `#protectie`, a beta line and a hairline-topped list of guarantees.

- **Bookcloth panel** (`.lp-cloth`): rail colour under the `--lp-weave` texture (two faint repeating-linear-gradients, one light horizontal, one dark vertical), with a 3px brass edge on top on narrow screens and on the left from 1024px. It holds the Shelf.
- **Shelf** (`Shelf.tsx`): a `tablist` of binder spines (`.lp-spine`, `role="tab"`, 3.5rem wide, 3rem on phones) standing on a brass-gradient ledge. Each spine is cloth plus weave with a darker strip on its right fifth, a brass-ringed ring hole and a vertical Literata label on `--lp-label` in a brass frame. The selected spine leans out with `rotate(-6deg)` from bottom centre (280ms, cubic-bezier(0.16, 1, 0.3, 1)); hover only brightens (`brightness(1.08)`), with no float. Focus is a 3px rail-accent outline. Below 640px the row scrolls sideways with scroll-snap and spines shrink to 68% height. The tablist comes first in the DOM and the panel (`tabIndex=0`) follows it; from 640px up CSS `order` lifts the pulled page above the shelf, while on phones it stays below the spines.
- **Pulled page** (`.lp-page`, `role="tabpanel"`): up to 23rem, square corners, a 6px top edge in the binder's cloth colour with a 1px brass hairline, a Literata label with the binder name, then a symbolic drawing (`.lp-art`: protocol boxes, rows, notes or cipher) and the binder's title and body. It enters with a 280ms rise (`lp-pull`), off under reduced motion.
- **Paper sheet** (`.lp-sheet`): landing paper with a 3px brass top edge and shadow md. Used for the contents list, the cipher sheet and the note.
- **Contents list** (`.lp-contents`, an `ol`): hairline-separated entries, each a full-width button that selects that binder's tab on the shelf. A cloth-coloured chip (weave over `--cloth`), Literata name, muted body and a brown chevron that slides 0.2rem on hover. At least 44px; four columns (chip, 10rem name, body, chevron) from 800px.
- **Protection band** (`#protectie`, `.lp-protect`): rail cloth with weave. A cipher sheet („Ce vezi tu” / „Ce vede serverul”: the plain line, then a mono hex string) sits under the heading, beside a `dl.lp-ledger` of facts, two columns from 800px, each item topped by a rail-accent hairline.
- **Signed note** (`.lp-note` on a paper sheet, on `surface-alt`): why the beta is free, closed by `.lp-sign`, the author's name in Literata above a hairline.
- **Closing:** a centred repeat of the CTA with the sign-in link, then a footer with the brand.

**The Verified Claims Rule.** Security claims on the landing are limited to what the product does today: AES-256 encryption on the device, a server that cannot read the data, no client names (code and number only), mandatory 2FA, offline unlock with a PIN, and an encrypted backup with a password of the therapist's choice. No certifications, no compliance badges and no post-beta pricing.

## Do's and Don'ts

### Do:

- **Do** keep every style in bundled stylesheets: `style-src 'self'`, no inline `style` attributes in the DOM, no runtime-injected `<style>`, and self-hosted fonts only (`font-src 'self'`).
- **Do** use the fixed status colors (#2e9e4f, #3b82f6, #8a8a8a) and the ACCPI palette (#1b3a5c, #8c1d40 and the five box pairs) exactly as specified, in both themes.
- **Do** keep dark mode warm anthracite (#1c1b18 canvas, #25231f paper, #eeebe3 ink).
- **Do** meet WCAG 2.2 AA in both themes: 4.5:1 for text, 3:1 for control edges (#887d6a on paper), a visible 2px brass focus ring, targets of at least 44px, and respect for `prefers-reduced-motion`.
- **Do** confirm, warn and collect input through the custom Dialog, Sheet, Banner and Toast components.
- **Do** write all UI copy in Romanian with comma-below ș ț Ș Ț (never cedilla ş ţ), with dates as dd.mm.yyyy.
- **Do** keep Source Code Pro for codes that are copied character by character. Amounts, dates and hours are Source Sans 3 with tabular figures.
- **Do** group related actions and settings as hairline-separated rows in one bordered 10px container.
- **Do** underline text links in brass at a 0.28em offset, and style mode-switch ghost buttons the same way.
- **Do** keep landing styles under `.lp` with the `lp-` prefix, and give a new binder a `.lp-c-<id>` class (`--h`, `--cloth`) rather than inline values.
- **Do** keep one pine action per viewport on the landing: the primary CTA (hero, repeated once in the closing band). Every other action there is a brass-underlined link.

### Don't:

- **Don't** call `alert`, `confirm` or `prompt`.
- **Don't** use pure black (#000) as a dark-mode surface or text color.
- **Don't** use clinical SaaS blue or pastel wellness tints as chrome. Blue (#3b82f6) exists only as the "În pauză" status.
- **Don't** signal status or selection with a colored side stripe. Brass edges are reserved for the rail, the mobile header, the lock-card crown and, on the landing, the cloth panel and paper sheet tops.
- **Don't** add a second pine action to a view, or use pine for selection or focus.
- **Don't** use system or fallback faces for headings. Headings are Literata.
- **Don't** add eyebrow or kicker labels above headings, or uppercase tracked micro-labels.
- **Don't** use emoji or font glyphs as icons. Icons are inline SVG line icons.
- **Don't** use hard offset shadows. Elevation is the three soft ambient steps.
- **Don't** claim certifications, compliance or post-beta pricing on the landing. Security claims stay within the verified list.
- **Don't** make landing spines float or jump on hover. Only the selected spine moves, and it leans.
