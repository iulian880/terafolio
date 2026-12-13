# Recomandări UI/UX Pro Max — Dosare clienți v2

> **Rol:** Input pentru procesul de design **impeccable** (Sarcina 2, Pasul 1). Nu reprezintă decizii finale de identitate vizuală; direcția finală este aleasă și aprobată prin fluxul `impeccable` și `docs/design/APPROVAL.md`.

**Interogări rulate (`ui-ux-pro-max` v2.15.0):**
- `--design-system "clinical psychotherapy records calm tactile editorial app" --density 5 --motion 3 -p "Dosare clienti"`
- `--domain ux`: `"accessible authentication form validation"`, `"bottom navigation mobile safe area"`
- `--domain color`: `"mental health therapy wellness calm"`
- `--domain typography`: `"editorial calm readable clinical"`
- `--stack react`: `"modal focus keyboard form"`

---

## 1. Stil, densitate și mișcare recomandate (Operate)
- **Stil de bază identificat:** Minimalism & Swiss Style — suport nativ light + dark, contrast înalt, ierarhie tipografică clară, performanță optimă (`cost: low`), risc a11y scăzut.
- **Densitate:** Standard (`5/10`), spațiere echilibrată între scanabilitate desktop și confort tactil pe mobil.
- **Mișcare:** Subtilă (`3/10`) — tranziții scurte `150–300 ms`, respectare strictă `prefers-reduced-motion`, fără animații ornamentale care întârzie fluxul clinic.

## 2. Reguli UX & Accesibilitate (CRITICAL / HIGH)
1. **Autentificare accesibilă (WCAG 2.2 AA — CRITICAL):**
   - Permite managerii de parole și operația `paste` pe toate câmpurile (inclusiv `CodeInput` de 6/8 cifre și codul de recuperare R); nu folosi `onpaste preventDefault`.
   - Atribute `autocomplete` corecte (`email`, `current-password`, `new-password`, `one-time-code`) și `inputMode="numeric"` pe coduri/PIN.
2. **Păstrarea datelor la eroare de validare / server (HIGH):**
   - Nu reseta formularul după o eroare; păstrează valorile introduse și marchează clar câmpurile problematice (câmpurile secrete pot fi golite doar unde securitatea cere).
3. **Etichete și feedback (HIGH):**
   - Fiecare input are `<label>` asociat vizibil (niciodată placeholder-only).
   - Butoanele doar cu iconiță au `aria-label` clar în română.
   - Feedback explicit de încărcare → succes / eroare la operații asincrone (ex. derivare Argon2id „Se generează cheile…”).
4. **Focus & Modale React (HIGH):**
   - Focus trap în dialoguri și bottom sheets, returnarea focusului la elementul declanșator la închidere (asigurat de React Aria Components).
   - Indicator de focus vizibil de minimum `2px` cu contrast ≥ 3:1 (`outline: 2px solid ...; outline-offset: 2px`).
5. **Navigație mobilă & Responsive (HIGH):**
   - Mobile-first (`375px` / `390px`), bară de navigare jos cu ≤5 itemi și compensare `env(safe-area-inset-bottom)` + padding pe conținut pentru a evita suprapunerea.
   - Comportament predictibil al butonului Back (history real, fără `location.replace` abuziv).
   - Ținte tactile de minimum `44×44px` și spațiere minimă `8px`.

## 3. Palete și tipografie (referințe din baza de date, filtrate prin constrângerile proiectului)
- **Palete propuse de motor:**
  - *Patient Portal / Health Records:* albastru clinic `#0284C7` / `#0C4A6E` + verde `#16A34A` + alertă `#DC2626`.
  - *Healthcare App:* cyan calm `#0891B2` + verde `#059669`.
  - *Mental Health App:* lavandă `#8B5CF6` + verde `#059669`.
  - *Notă de filtrare:* Paletele de tip „portal medical albastru” și „wellness lavandă” sunt **rut-ul categoriei**; direcția finală `impeccable` le va evalua fără să preia clișeele și va respecta constrângerile fixe ale proiectului:
    - culori fixe de status (`Activ #2e9e4f`, `În pauză #3b82f6`, `Încheiat #8a8a8a`);
    - culori fixe ale protocolului ACCPI (titlu `#1b3a5c`, chenar `#8c1d40`, cele 5 casete);
    - dark mode în tonuri calde de antracit (nu negru pur).
- **Tipografie propusă de motor:**
  - *News Editorial:* Newsreader + Roboto; *Magazine Style:* Libre Bodoni + Public Sans; *Wellness Calm:* Lora + Raleway; *Monochrome Editorial:* Source Serif 4 + JetBrains Mono.
  - *Notă de filtrare:* Toate fonturile finale trebuie **auto-găzduite local** (fără Google Fonts CDN, din cauza CSP `font-src 'self'`) și verificate prin `scripts/check-font-glyphs.mjs` pentru suport complet de diacritice românești cu virgulă (`ș ț Ș Ț ă â î Ă Â Î`, licență OFL).

## 4. Anti-pattern-uri de evitat & Checklist Pre-Delivery
- Fără emoji ca iconițe (doar SVG dedicate).
- Contrast minim 4.5:1 pentru text în ambele teme (light + dark).
- Fără stiluri inline sau `<style>` injectate la rulare (CSP strict `style-src 'self'`).
- Fără scroll orizontal la `375px`, `768px`, `1024px`, `1440px`.
- Verificare manuală pe `prefers-reduced-motion` și navigare completă din tastatură.
