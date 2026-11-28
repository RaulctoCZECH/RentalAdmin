# Kandidát pro další build · 27. listopadu 2026

**Produkční verdikt zůstává NO-GO.** Kandidát je v odděleném worktree `/tmp/rental-three-fixes` na větvi `release/preproduction-candidate`, s výchozím HEAD `f26b5647`. Build vychází z pracovního stromu včetně zachovaných rozpracovaných změn. Stav zatím není commitnutý ani publikovaný. Lokální image ID je `sha256:782187aede60285e8004c6e6f9533fce6a8bf23a1ad318cf118ad5282cd371b8`. Živý DEV a produkční nasazení zůstaly beze změny.

| Oblast | Důkaz kandidáta |
|---|---|
| Tři opravy z auditu | Regrese pro skladový prodej, opis PPD a identitu zákazníka prošly v sadě 73/73 bez přeskočených testů. Chromium ověřil skladový prodej a jeho dvojklik, původní i nový PPD, tisk do A4, storno a historický náhled. |
| Migrace | Stažená záloha syntetického DEV obnovena do nové PostgreSQL DB. Migrace doběhly z 33 na 35 záznamů i při opakování. Kontrola našla nula nesouladů alokací, předpisů, kreditů, plateb a dokladů. |
| Záloha přes síť | Skutečný přenos přes testovací WebDAV na stejném hostiteli, nový download a obnova. SHA‑256 a délka archivu shodné s manifestem. Ověřeno 23 zákazníků, 84 plateb, 139 předpisů, 19 dokumentů, zůstatek otevřených předpisů 135 391 Kč, kredit 800 Kč, součet plateb 159 565 Kč a alokací 151 674 Kč. Retence při nasazení zkušebních starých složek skončila na 30 denních a 12 měsíčních složkách. Lokální denní retence je nastavena na 14 denních období. |
| Přílohy | Devět vložených příloh zachovalo společný kontrolní otisk. Po stažení a obnově šly dekódovat a přihlášené API běžící v Docker obrazu je vrátilo. Zbývajících deset jsou v DEV relativní cesty syntetického seedu bez souborů v `public`. |
| Upozornění a stav | Izolovaný HTTPS webhook přijal upozornění na zastaralou kopii i chybu uploadu. Správce v prohlížeči viděl oddělené časy vytvoření, uploadu a ověření obnovy. Vlastní role získala 403 z API stavu záloh. |
| XLSX | Dokument exportovaný z druhé stránky obsahoval všech sedm filtrovaných dlužníků, čísla v číselných buňkách a součty shodné s filtrovaným součtem v Přehledu. VS zachoval počáteční nuly. Ověřen Správce, vlastní role s přiděleným exportem a čtenář bez exportní akce. |
| Build a závislosti | Lint, Vite build, serverový TypeScript, Docker build a HTTPS kontrola lokálního obrazu nad staženou obnovenou DB prošly. Ověřeno zdraví, SPA a JS, přihlášení a příznaky relace. Zod byl aktualizován z 4.5.4 na 4.6.7, také uvnitř obrazu. Vysoký nález se týkal vyčerpání paměti během validace a dostupnosti API. Vite byl aktualizován na 6.4.6. Oba npm audity včetně běhové sady vrátily nula známých nálezů. [Zod advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) |

## Podmínky produkčního green lightu

- Připravit reprodukovatelnou verzi zdrojů a cílový obraz s potvrzeným digestem. Na izolované kopii cílových dat spustit migraci, HTTPS a přihlášení, zopakovat tři klíčové regrese a porovnat finanční součty. Lokální smoke test používal syntetický archiv DEV.
- Nastavit konkrétní nezávislé vzdálené úložiště, jeho čtecí, zapisovací a retenční přístup a oddělený ověřovací PostgreSQL. Potvrdit skutečný bod obnovy a čas obnovy stažené kopie z cílového úložiště. Inventarizovat a samostatně ověřit dostupnost všech cílových příloh mimo DB.
- Nastavit produkční webhook a odpovědného příjemce. Doložit přijetí upozornění u této osoby. Přijetí lokálním testovacím webhookem potvrzuje integraci, doručení provozovateli zůstává otevřené.
- Provedeným nácvikem doložit návrat kompatibilního páru předchozí obraz a předmigrační DB. Záznam musí obsahovat verzi obrazu, použitý snapshot, úspěšné přihlášení a finanční kontrolu i rozhodnutí o zápisech po bodu obnovy. Cvičení návratu přesného produkčního páru zatím neproběhlo.
- Prvotní import zůstává v návrhu. Vstupem pro implementaci je skutečný zdrojový soubor a rozhodnutý rozsah převáděných záznamů. Před zahájením rutinního bankovního účetnictví ověřit reprezentativní výpis cílové banky.

[Provozní příručka](OPERATIONS.md) · [Původní návrh a akceptace](NAVRH_PRED_SPUSTENIM_2026-11-27.md)
