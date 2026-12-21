# Pagini publice și statistici Terafolio

Prezentarea, cele trei ghiduri și documentele publice sunt generate din componentele React la compilare. Serviciul web completează adresele folosind `PUBLIC_ORIGIN` (în Docker, `DC_DOMAIN`). La schimbarea domeniului verifică din nou `/robots.txt`, `/sitemap.xml`, `/llms.txt`, linkurile canonice și imaginea `/preview.png`. Folosește serverul API pentru proba de producție. Vite în modul dezvoltare servește interfața fără aceste prelucrări.

## Dreptul de acces

Raportul este la **Setări → Profil → Statistici Terafolio**. Pentru a-l activa, identifică un singur cont verificat și activ. Într-o sesiune psql administrativă, setează variabila psql `owner_email` cu `\prompt 'Email: ' owner_email`, apoi rulează interogarea de mai jos. Nu publica rezultatul sau adresa în depozit.

```sql
SELECT encode(sha256(convert_to(
  id::text || ':' || floor(extract(epoch from created_at) * 1000)::bigint::text || ':' || lower(email),
  'UTF8')), 'hex')
FROM users
WHERE lower(email) = lower(:'owner_email')
  AND email_verified_at IS NOT NULL AND disabled_at IS NULL;
```

Pune rezultatul în `ANALYTICS_OWNER` din fișierul local de configurare și recreează serviciul API. Valoarea goală dezactivează accesul la raport. Identitatea combină contul, momentul creării și adresa verificată. Recrearea contului nu transferă accesul. Autorizarea se verifică la fiecare citire, inclusiv pentru cererile directe. Actualizează pagina după schimbarea drepturilor.

## Interpretare

- **Trafic** numără separat cererile de pagini HTML și afișările din aplicație. O pagină servită din cache poate avea o afișare fără o cerere HTML. Accesările de la asistenți sunt clasificate după domeniul sursă sau `utm_source` dintr-o listă fixă. O sursă absentă nu poate fi atribuită unui asistent. Clasificarea roboților se bazează pe agentul declarat și nu dovedește citări.
- **Trasee** grupează secvențe de 2–6 ecrane. Se finalizează la ascunderea paginii, la schimbarea stării de acces sau la atingerea limitei. Un pas poate fi comun la granița a două secvențe. Nu există identificator de persoană, dispozitiv sau sesiune în raport. Nu se trimit câmpuri de formular, trasee URL, parametri, coduri de dosar sau capturi de ecran. Se acceptă cel mult 256 de combinații distincte pe zi și proces. După 90 de zile, frecvențele se adună într-un total fără dată. Exportul acestor frecvențe este separat de cel zilnic.
- **Interes** include clicurile pe pagina publică și numărul etapelor de înscriere finalizate. Nu se poate deduce o rată de conversie individuală din aceste totaluri.
- **Conturi** calculează situația curentă din conturile active și sesiunile complete păstrate în baza de date. Aceste valori sunt independente de perioada selectată.
- **Serviciu** măsoară răspunsurile API. Sincronizările automate pot genera mai multe cereri decât interacțiunile unui om.
- **Toată perioada** include înscrierile și verificările de email ale conturilor existente la instalarea migrării 0012. Nu se reconstruiesc trasee din jurnale. Celelalte valori încep odată cu măsurarea. Graficele pe mai mult de 90 de zile sunt grupate lunar. CSV-ul păstrează detaliul zilnic. Zilele sunt delimitate după ora României.

Totalurile se scriu la 15 secunde și la cererea raportului. Pot lipsi acțiuni offline, solicitări blocate, evenimente de la închiderea bruscă a aplicației sau ultimele secunde dinaintea opririi neașteptate a serverului. Evenimentele client sunt orientative. Semnalele Do Not Track și Global Privacy Control sunt respectate. Endpointul de evenimente acceptă numai coduri prestabilite și nu folosește cookie-ul de sesiune. Nu se trimit date către servicii de analiză externe.
