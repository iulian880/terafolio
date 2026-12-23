# WHO-5, CORE-10 și YP-CORE — sursele, licențele și ce s-a schimbat

Textele sunt în `packages/shared/src/domain/scale.ts` (`SCALE_FORMS`). Aceleași texte apar în formularul terapeutului și în portalul pacientului. Portalul nu îi arată pacientului scorul total.

Cele trei scale se pot folosi gratuit doar în scop **necomercial**. Aplicația este acum gratuită. Dacă devine cu plată, cere înainte acordul scris al OMS (WHO-5) și al CORE System Trust (CORE-10, YP-CORE) sau scoate scalele.

## WHO-5

- **Text:** [traducerea în română publicată de OMS](<https://cdn.who.int/media/docs/default-source/mental-health/five-well-being-index-(who-5)/who-5_romanian.pdf?sfvrsn=cee3da3f_3>), versiunea 1998.
- **Licență:** CC BY-NC-SA 3.0 IGO, © WHO 2024 (WHO/UCN/MSD/MHE/2024.1). Citarea apare sub formular. Adaptarea de mai jos rămâne sub aceeași licență.
- **Ce s-a schimbat față de sursă** (sursa este scrisă fără diacritice):
  - s-au adăugat diacriticele;
  - la afirmația 2, „calma si relaxata” a devenit „calm(ă) și relaxat(ă)”, ca la celelalte afirmații;
  - din instrucțiune s-a scos exemplul cu pătratul marcat pe hârtie.
- **Scor:** suma celor cinci răspunsuri (0–5) × 4, deci 0–100. Scorul mai mare înseamnă o stare mai bună.
- **Prag:** OMS indică sub 50 ca semn pentru o evaluare suplimentară. Aplicația îl arată ca linie în grafic și ca notă, nu ca severitate.

## CORE-10 și YP-CORE

- **Text:** formularele românești ale CORE System Trust: [CORE-10](https://www.coresystemtrust.org.uk/wp-content/uploads/2024/03/CORE-10_Romanian_FM.pdf) și [YP-CORE](https://www.coresystemtrust.org.uk/wp-content/uploads/2024/03/YP-CORE_Romanian_FM.pdf), varianta cu ambele genuri (FM). YP-CORE este pentru adolescenți de aproximativ 11–16 ani.
- **Licență:** CC BY-NC-ND 4.0. [CORE System Trust](https://www.coresystemtrust.org.uk/home/copyright-licensing/) permite includerea în programe dacă textul și ordinea rămân neschimbate, nu se câștigă bani din instrumente și apare mențiunea de drept de autor. **Nu reformula, nu scurta și nu reordona întrebările.**
- **Ce s-a schimbat față de sursă:** doar ortografia ş→ș și ţ→ț. „10 de enunțuri” este scris așa în sursă.
- **YP-CORE, ultimul răspuns:** în PDF, eticheta este tăiată după „de cele mai multe ori sau”. Aplicația folosește eticheta întreagă din CORE-10: „de cele mai multe ori sau tot timpul”.
- **Punctele** se văd lângă răspunsuri, ca pe formular. Întrebările formulate pozitiv se numără invers: 2 și 3 la CORE-10, respectiv 3, 5 și 10 la YP-CORE. În dosar se păstrează punctele, nu poziția răspunsului.
- **Scor:** suma punctelor, 0–40. Scorul mai mare înseamnă mai multă suferință.
- **Fără praguri de severitate:** pragurile publicate sunt pentru Regatul Unit. La data adăugării nu am găsit norme pentru România, așa că aplicația arată doar evoluția.

## Semnalul de risc

| Scală   | Întrebarea | Despre                                 |
| ------- | ---------- | -------------------------------------- |
| PHQ-9   | 9          | gânduri de moarte sau de auto-vătămare |
| CORE-10 | 6          | planuri de a-și pune capăt zilelor     |
| YP-CORE | 4          | gânduri de a se răni                   |

Orice răspuns peste zero aprinde semnalul în dosar și în Astăzi, iar pacientul vede pe loc unde poate cere ajutor. La YP-CORE, lista include Telefonul Copilului.

## De ce nu sunt și altele

O scală intră în aplicație doar cu un text românesc dintr-o sursă oficială și cu o licență care permite folosirea ei într-un program. La 23.12.2026 nu am putut confirma amândouă condițiile pentru DASS-21, PCL-5, ITQ și AUDIT. Dacă ai un acord sau o versiune oficială, scala se adaugă în `SCALE_FORMS`.
