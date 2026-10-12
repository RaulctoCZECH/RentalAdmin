# Opravy po nezávislém auditu živého UI

Dokončeno 5. 10. 2026. Cíl: https://pay.raulcto.dev. Branch: `refactor/autonomous-deep-audit-and-unification`. Opravy jsou v pracovním stromu; tento úkol nevytvořil commit. Původní rozpracované změny v `server/drizzle/0026_add_customer_id_to_bank_transactions.sql` a `server/drizzle/meta/_journal.json` byly zachovány bez úprav. Soubor `.env` není součástí změn ani důkazů.

## Výsledky a hranice ověření

- Implementováno v kódu: opravy všech níže specifikovaných oblastí.
- Ověřeno automaticky: **38/38 testů**, žádný přeskočený; TypeScript frontend, build serveru i produkční build frontendu úspěšné.
- Potvrzeno na DEV webu: **7/7 skupin browser scénářů** v Chromium a následná kontrola 5. 10. 2026 v 09:50 UTC. Bez zachycených JavaScriptových chyb. [Výsledky scénářů](audit-evidence/browser-results.json), [následná kontrola a způsob doručování aplikace](audit-evidence/deployment.json).
- Web doručuje Vite vývojové moduly (`/@vite/client`, `/src/main.tsx`), nikoli verzovaný produkční bundle. Opravené chování bylo pozorováno na této DEV instanci; produkční build byl sestaven lokálně. Samostatné produkční nasazení neproběhlo.

## Problém → příčina → oprava → test → výsledek živého UI

| Problém | Příčina | Implementovaná oprava | Regresní test | Výsledek živého UI |
|---|---|---|---|---|
| B04: vracející se účet | Relační seznam účtů a legacy `bankAccount` nebyly synchronizované; fallback znovu zobrazil smazaný účet. | Transakční synchronizace při editaci/mazání, obsluha samostatného legacy účtu, autoritativní reload zákazníka. Uložení prázdného seznamu vyčistí také primary účet. | API: legacy i relační účet, zachování jiného účtu. Unit: párování bez smazaného účtu. Browser: přidání, editace, smazání, F5. | CUST-012 bez testovacího účtu i po F5. Druhý účet zůstal během testu zachován. [Důkaz](audit-evidence/bank-removed-other-preserved.png). |
| B06: falešné dirty potvrzení | Baseline se pořizovala časovačem, lišila se od dokončené inicializace polí; navigace po uložení předcházela resetu. Čekající callback mohl dirty stav obnovit. | Sdílený hook s konzistentní baseline a zneplatněním callbacků, synchronní `markClean` před úspěšným callbackem. Opraveno odvozené jméno majitele účtu. | Browser: nezměněný formulář, změna a návrat, skutečné změny, simulované HTTP 500, vytvoření zákazníka a PPD. | Úspěch zavře formulář bez potvrzení; chyba zachová hodnoty; neuložené změny jsou chráněné. [Úspěch](audit-evidence/customer-saved-no-dirty.png), [chyba](audit-evidence/customer-failed-save.png). |
| Stornované předpisy v inkasu a dluhu | Výběry používaly kladný zůstatek bez jednotného vyloučení storna; starý stornovaný řádek stále obsahuje 3 100 Kč. | Sdílené predikáty platebnosti a aktuálního dluhu; aplikované na hotovost, ruční/automatické párování, přehledy a exporty. Backend vylučuje storno z návrhů a zachovává odmítnutí úhrady. | Unit: 620 + stornovaných 3 100 = 620; API a browser: zastaralý výběr storna server odmítá. | Modal nabízí pouze aktivních 620 Kč. [Důkaz](audit-evidence/cash-only-active-620.png). |
| B01: varování při ukončení | Varování započítávalo budoucí předpisy, které ukončení vzápětí stornuje. | Varování odvozené od předpisů, které zůstanou k úhradě; aktuální poměrné vyúčtování je samostatné. | Unit výpočtu a browser/API ukončení 15.–20. září při sazbě 3 100 Kč. | Náhled i uložený předpis 620 Kč, 6/30; bez zavádějícího říjnového dluhu. [Náhled](audit-evidence/termination-preview-620.png), [výsledek](audit-evidence/termination-result-stock.png). |
| B11: počty záložek | Badge a tabulka používaly jiné sady filtrů. Nulový odpuštěný předpis se považoval za skutečně zaplacený. | Společná filtrovaná množina před stránkováním; oddělený predikát skutečné úhrady; storno mimo neuhrazené. | Browser CUST-004 a unit odpuštěných/stornovaných stavů. | Při skrytých budoucích předpisech Neuhrazené (9), odpovídající tabulka. [Důkaz](audit-evidence/filtered-count-nine.png). |
| Routing zařízení | Vybrané zařízení existovalo pouze v paměťovém stavu, URL zůstávala `/devices`. | Detail `/devices/:deviceId`, výběr odvozený z URL, odstranění duplicitních navigací. | Browser: přímá URL, F5, zákazník → zařízení → Back, otevření/zavření modalu. | Detail přežije F5; Back vrací původního zákazníka bez prázdných kroků historie. [Důkaz](audit-evidence/device-stable-url.png). |
| U01: labely zákazníka | Zkopírované `htmlFor` bez existujících unikátních cílových ID. | Unikátní ID a labely, samostatně účet/banka/majitel, chybové vazby pouze na vadné pole. Zachován název dialogu. | `getByLabel`/role a accessibility snapshot; následná kontrola `aria-describedby` a `aria-invalid`. | Pole přístupná názvem; chyba jména není připojena k příjmení. [Snapshot](audit-evidence/customer-accessibility.txt), [obraz](audit-evidence/customer-accessible-labels.png). |
| Storno PPD: součty, historie, tisk | Součet ignoroval stav transakce; storno mazalo alokace; tisk neodvozoval zrušení z dokladu. | Aktivní součty bez storna, zachování historických položek při reverzi; starší položky obnovené pro zobrazení z auditních událostí původní storno transakce. Tisk má výrazné STORNOVÁNO, původní částky a údaje storna. | API: reverze, zachování vazeb, blokace změn storna; browser: vystavení, storno, F5, historie, skutečná tisková cesta. | Aktivní součet 0, dluh obnoven 620; zařízení/období zachovány. I původní QA-VERIFY doklad má položku. [Historie](audit-evidence/cancelled-ppd-history.png), [původní doklad](audit-evidence/original-cancelled-receipt-recovered.png), [PDF](audit-evidence/cancelled-receipt.pdf). |
| Design a lokalizace | Rozptýlené mapování stavů, duplicitní badge, zelená částka nezávislá na stornu, nativní validace dle jazyka prohlížeče. | Společné mapování: zelená aktivní/uhrazeno, červená storno/po splatnosti, amber čekající/částečné, šedá sklad/odpuštěno/neúčtováno. Česká formulářová validace. Ztmavené sekundární texty/placeholdery. | Unit badge; browser v anglickém locale; měření 13 vzorků textů a placeholderů. | Jeden červený storno badge i částka; šedý sklad; česká chyba účtu. Kontrast měřených vzorků 7,24–7,58:1. [Storno](audit-evidence/global-payment-single-red-storno.png), [validace](audit-evidence/bank-czech-validation.png), [měření](audit-evidence/contrast.json). |
| U07: DOC/DOCX a 10 MB | Texty, `accept` a validační cesty používaly různé politiky. | Společná politika PDF a podporovaných obrázků do 10 MiB (UI uvádí 10 MB); odstranění DOC/DOCX z nových uploadů. Server kontroluje příponu, MIME, deklarovanou i skutečnou velikost base64. Historické dokumenty zůstávají čitelné. | Unit přesné hranice a podvržené velikosti, API i browser odmítnutí DOCX a nadlimitního souboru. | UI i API odmítají DOCX a >10 MB. [Důkaz](audit-evidence/upload-policy-10mb.png). |
| Další UX konzistence | Různé definice dluhu, měsíční formát intervalů, chybný text generátoru VS a různé pořadí jmen. | Aktuální dluh bez budoucích/stornovaných předpisů; popis v modalu. Přesné dny nájmů, neutrální text generátoru číselného VS, jednotné jméno–příjmení a zachovaná samostatná editační pole. | Browser porovnání zákazník/zařízení/platba, opakované samostatné nájmy, generátor VS a editace. | CUST-012 i EQ-0023 ukazují dluh 620 Kč; generátor netvrdí první nájem. [Dluh a sklad](audit-evidence/device-debt-620-gray-stock.png). |

## Opakování testů

```sh
npm run lint
npm --prefix server run build
npm run build
npm --prefix server run test:audit
```

`test:audit` vytvoří unikátní izolovanou PostgreSQL databázi, spustí celý testovací soubor včetně integračních testů a následně tuto databázi odstraní. Vyžaduje přístupovou roli s právem vytvořit databázi; existující DEV tabulky nemaže. Konfiguraci čte z prostředí nebo `server/.env`.

Výstupy: [typecheck](audit-evidence/typecheck.txt), [server build](audit-evidence/server-build.txt), [frontend build](audit-evidence/frontend-build.txt), [38 testů](audit-evidence/integration-tests.txt).

Browser testy jsou samostatné skripty `server/tests/browserAudit.mjs` a `server/tests/browserAuditReadOnly.mjs`. Použitý Playwright byl dostupný v `/tmp/audit-browser/node_modules/playwright/index.mjs`; autentizovaný storage state je mimo repozitář. Pro opakování je potřeba vlastní přihlášený state a instalace Playwright/Chromium:

```sh
PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs AUDIT_STORAGE_STATE=/path/to/state.json AUDIT_ALLOW_DEV_WRITES=1 node server/tests/browserAudit.mjs
PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs AUDIT_STORAGE_STATE=/path/to/state.json node server/tests/browserAuditReadOnly.mjs
```

První skript vytváří označená syntetická data a vyžaduje výslovný přepínač zápisu. Druhý zachycuje stav a provádí kontrolu bez ukládání změn. Finální kompletní browser běh předcházel poslední drobné úpravě badge odpuštěných předpisů a vyloučení storna z rozbaleného seznamu aktivních úhrad; po těchto úpravách následovala read-only browser kontrola, typecheck, oba buildy a celý izolovaný testovací běh.

Zachované ochrany ověřují také odmítnutí přeplatku, skladovou dostupnost, číselné VS, adresu dokladu bez `undefined`, oddělení opakovaných nájmů a odpárování/opětovné párování. Bankovní odpárování bylo testováno v izolované databázi, nikoli převodem peněz na živém webu.

## Zanechaná testovací data

Úplný inventář včetně UUID a stavů je v [test-data.json](audit-evidence/test-data.json); zahrnuje také přípravné běhy, nikoli pouze poslední úspěšný běh.

- CUST-013, CUST-014, CUST-016 a CUST-017: označení syntetičtí zákazníci, archivováni.
- CUST-015 / EQ-0024 a CUST-018 / EQ-0025: syntetické ukončené zářijové nájmy s předpisem 620 Kč; samostatné opakované říjnové nájmy s odpuštěnou úhradou. Obě zařízení jsou skladem. Každému z těchto zákazníků zůstává testovací dluh 620 Kč.
- Čtyři nové PPD po 620 Kč na CUST-012: `QA-RECHECK-20261004200828-PPD`, `QA-RECHECK-20261004201054-PPD`, `QA-RECHECK-20261004201338-PPD`, `QA-RECHECK-20261004201835-PPD`. **Všechny stornovány**, původní položky zachovány.
- Původní `QA-VERIFY-20261004-PPD` zůstává stornovaný; jeho položka je opět dohledatelná z auditu. CUST-012 má výsledný aktuální dluh 620 Kč a nemá testovací bankovní účty. Původní EQ-0023 je skladem.
- Dočasně přidané bankovní účty byly odstraněny; odmítnuté soubory nebyly uloženy. Reálné peníze nebyly přesouvány.

## Otevřená omezení

- Obnova položek starších stornovaných dokladů závisí na zachovaných auditních událostech původní transakce. U dodaného QA-VERIFY dokladu byla potvrzena; chybějící historická data bez auditního zdroje nelze rekonstruovat.
- Legacy stornovaný říjnový předpis stále uchovává původní databázový zůstatek 3 100 Kč. Platební cesty a součty jej vylučují podle stavu; tento audit nepřepisoval historickou částku na nulu.
- Měření kontrastu je doloženo pro kontrolované vzorky. Jde o ověření scénářů v Chromium, nikoli kompletní WCAG certifikaci ani test všech prohlížečů a mobilních zařízení.
- U02, U03, U06, U08, U09, U10 a U11 nebyly specifikovány, proto nejsou označeny za vyřešené ani ověřené.
- Snímky neúspěšných průběžných pokusů jsou odděleny v `audit-evidence/iterations/`; nejsou dokladem výsledku finálního běhu.
