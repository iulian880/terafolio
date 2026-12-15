---
version: 1
slug: "src-features-landing-landingscreen-tsx"
primary_target: "src/features/landing/LandingScreen.tsx"
related_targets: []
---

# Surface brief — Terafolio, pagina de prezentare (`/bun-venit`)

- **Scope:** Prima pagină pentru un dispozitiv pe care nu a existat niciodată un cont: primul ecran („Raftul cu dosare”) plus secțiunile de dedesubt (ce îți ușurează, cum îți sunt protejate datele, de ce e gratuit, cine îl face, îndemn final). Rută leneșă în SPA-ul existent.
- **Visitor mode:** Persuade
- **Audience & job:** Psihoterapeut din România care n-a auzit de Terafolio; trebuie să înțeleagă în câteva secunde ce face, de ce e sigur și că e gratuit în beta, apoi să apese „Creează cont gratuit”.
- **Proof:** Doar afirmații verificate în cod (spec §6): criptare AES-256 pe dispozitiv, serverul nu poate citi, dosare fără nume, 2FA obligatoriu, offline după prima autentificare, backup criptat.
- **Constraints:** CSP strict (fără style inline), fonturi locale, fără capturi de ecran, fără preț după beta, WCAG 2.2 AA, `prefers-reduced-motion`, mod luminos și întunecat, un singur CTA pine per ecran.
- **Unresolved decisions:** none.

## Direction contract

- **THESIS:** Cabinetul terapeutului ca raft de dosare legate în pânză verde, pe care le tragi unul câte unul; refuză landing-ul SaaS generic (hero cu gradient, grilă de carduri cu iconițe, capturi de ecran, „Trusted by”).
- **OWN-WORLD:** Pânză de carte verde-pădure `#1b342d` cu țesătură fină (linii repetate subtile), raft și ornamente de alamă `#9a6b2f`, pânze de cotor în tonuri de in, salvie și ocru stins, etichete de cotor pe hârtie `#f3ecdc` cu chenar de alamă și verigă rotundă de alamă, pagină de dosar albă cu bordură superioară de alamă; Literata pentru titluri și cotoare, Source Sans 3 pentru text, Source Code Pro doar pentru numere exacte (Nr. 0042). Pine `#1f7a5a` numai pe CTA și pe a doua jumătate a titlului.
- **STORY:** Vizitatorul citește „Tot cabinetul tău, într-un loc sigur și accesibil de oriunde.”, vede raftul cu șase dosare (fiecare o funcție), trage un cotor și vede pagina funcției, citește trei garanții scurte (criptat pe dispozitiv, fără nume de clienți, construit de Iulian Petcu), află că e gratuit cât timp e în beta și apasă „Creează cont gratuit”; cine are deja cont apasă „Am deja cont”.
- **FIRST VIEWPORT:** Desktop 1440×900: antet alabastru 76px (marcă Terafolio stânga, „Am deja cont” dreapta); dedesubt grilă 600px | 1fr. Stânga pe alabastru: H1 Literata ~54px pe trei rânduri, a doua parte în pine; text de 20px; rând cu CTA pine 18px + link alamă „Vezi cum îți protejează datele”; linia de beta; sub o linie fină, trei garanții. Dreapta: panou de pânză verde cu filet de alamă la stânga (border complet de 3px pe muchia panoului, nu dungă pe card rotunjit), titlul „Trage un dosar de pe raft”, raftul de alamă jos, șase cotoare de înălțimi diferite, dosarul selectat scos în sus ca pagină albă de ~340px. Mobil: titlu, text, CTA, garanții, apoi raftul ca șir orizontal de cotoare cu pagina dedesubt.
- **FORM:** Raftul cu dosare — structura atribuită din tragerea de suprafață (lead, dealt index 4), seed:fd791051d2a2a9f2. Signature interaction: „trage un dosar de pe raft” — cotoarele sunt file (tablist); dosarul ales alunecă în sus (transform + opacity, 240ms, ease-out exponențial), iar pagina lui apare; fără mișcare sub reduced-motion.
- **FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
