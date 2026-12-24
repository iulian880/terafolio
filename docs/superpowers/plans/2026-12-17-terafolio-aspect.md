# Implementarea preferințelor de aspect

> Execuție în această sesiune, pas cu pas, cu verificări automate.

**Scop** — 8 palete × 3 stiluri cu previzualizare în Setări → Profil.

**Arhitectură** — Profilul are două câmpuri opționale. La deblocare, preferințele selectează variabilele CSS pentru întregul spațiu de lucru.

**Tehnologii** — React, TypeScript, Zod, CSS, Vitest, Playwright.

**Specificație** — `docs/superpowers/specs/2026-12-17-terafolio-aspect-design.md`

## Constrângeri

- Pădure și Atelier păstrează aspectul actual. Modul Sistem urmărește dispozitivul.
- Fără schimbări ale statusurilor, foii ACCPI, exporturilor sau protecției CSP.
- Texte românești, contrast 4,5 la 1, ținte de minimum 44 px.

## Puncte de verificat

1. Un profil anterior funcționează fără cele două câmpuri.
2. Schimbarea stilului păstrează paleta și invers.
3. Preferințele persistă după reîncărcare și sincronizare.
4. Schimbarea modului sistemului actualizează interfața și culoarea browserului.
5. Previzualizările, numele lungi și comenzile încap la 320 px.

## 1. Profil și alegerea aspectului

- [ ] În `apps/web/src/features/settings/profile.test.tsx` verifică primele două cazuri, revenirea la implicit și salvarea criptată. Rulează `pnpm -F @terafolio/web exec vitest run src/features/settings/profile.test.tsx` înainte și după implementare.
- [ ] Adaugă `palette` și `design` în `packages/shared/src/domain/profile.ts`, extinde `applyTheme(theme, palette, design)` din `apps/web/src/theme/apply-theme.ts` și conectează `ProfileScreen.tsx`.
- [ ] În același director cu profilul creează `AppearanceSettings.tsx` cu grupuri radio și exemple sintetice. Adaugă textele în `apps/web/src/text/ro.ts`.

## 2. Palete, stiluri și verificare

- [ ] În `apps/e2e/tests/appearance.spec.ts` acoperă selecția, revenirea la implicit, contrastul, schimbarea Sistem și reîncărcarea. Rulează pe mobil și desktop.
- [ ] În `apps/web/src/styles/appearance.css` mapează paletele la culorile existente și definește stilurile. În `apps/web/src/features/library/shelf.css` aplică variantele dosarelor. Păstrează toate gesturile.
- [ ] Verifică vizual setările, biblioteca, agenda și contrastul în ambele moduri de lumină. Testează și un profil sincronizat pe două dispozitive.
- [ ] Rulează `pnpm verify`, `pnpm build` și suita Playwright. După integrarea în main, verifică copia de siguranță, serviciile și fișierele PWA publicate.
