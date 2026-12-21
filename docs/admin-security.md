# Accesul administratorului la statistici

Doar proprietarul identificat de `ANALYTICS_OWNER` poate deschide statisticile și listele de conturi. Serverul verifică la fiecare cerere sesiunea completă, starea contului, confirmarea adresei și amprenta contului. Opțiunea `ANALYTICS_REQUIRE_2FA` este dezactivată implicit. Ea privește exclusiv accesul de administrare.

## Activare

1. Intră în contul administratorului și deschide **Setări → Securitate**. Activează autentificarea în doi pași, păstrează codurile de rezervă în siguranță și verifică autentificarea de pe un al doilea dispozitiv.
2. Setează `ANALYTICS_REQUIRE_2FA=true` în mediul serviciului API. Păstrează valoarea existentă pentru `ANALYTICS_OWNER`. Aplică migrările de bază de date până la `0016_admin_verification` și recreează serviciul API cu noua configurație.
3. Reîncarcă aplicația și deschide **Setări → Profil → Statistici Terafolio**. Pe o sesiune veche, confirmă cu un cod nou din aplicația de autentificare sau cu un cod de rezervă de unică folosință. Dacă ai introdus chiar acum un cod, așteaptă următorul cod înainte de o nouă verificare.
4. Verifică și **Conturi online**. În aceeași sesiune, ambele pagini folosesc aceeași confirmare. După 15 minute, serverul solicită un nou cod. O altă sesiune are nevoie de propria confirmare.

## Ce se întâmplă după activare

- Autentificarea cu al doilea factor în contul administratorului deschide și fereastra de 15 minute. Actualizările automate și opțiunea de memorare a dispozitivului nu o prelungesc.
- Dacă lipsește al doilea factor, administratorul vede un link către **Setări → Securitate**. Accesul la restul aplicației rămâne disponibil.
- Serverul verifică separat raportul agregat, prezența în timp real, lista conexiunilor și registrul conturilor. Limitarea verificărilor suplimentare este de cinci încercări pe cont în 15 minute. Schimbarea factorului invalidează confirmarea anterioară.
- Dacă pierzi dispozitivul, folosește un cod de rezervă sau fluxul de recuperare a autentificării în doi pași. Pentru revenirea la configurația inițială, setează `ANALYTICS_REQUIRE_2FA=false` și recreează serviciul API. Această operație păstrează autentificarea în doi pași a contului, dar elimină cerința de confirmare recentă pentru statistici.
