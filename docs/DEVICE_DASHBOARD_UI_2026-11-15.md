# Karta zařízení a přehled plateb

Hallmark redesign z 15. 11. 2026 podle karty zákazníka. Přehled zůstává zaměřený na platby a dluhy; nepřidává servisní ani provozní metriky.

## Výsledek

- Oba pohledy používají stávající Cobalt × Dusk, typografii, hlavičky seznamů, finanční souhrny a na širokém displeji rozložení 7:3. Karta zákazníka ani společné tokeny se neměnily.
- Zařízení má jednu identitu s akcemi, tři pracovní záložky a interaktivní souhrn. Nájemce/kupující, smluvní údaje, umístění a technická evidence jsou v pravém kontextovém panelu.
- Předpisy zařízení se otevírají přímo ve společném draweru, včetně zaplacených. Seznam ukazuje částku k úhradě stejně jako karta zákazníka; číslo předpisu, VS, předepsaná částka i úhrady zůstávají v detailu. Platba spárovaná s jedním zaplaceným předpisem používá shodný detail. Historická alokace bez dostupné transakce otevře svůj předpis.
- Datum a řazení úhrad používají datum transakce; chybí-li, datum alokace. Technické UUID se nevydává za číslo dokladu. Stávající náhled dokladu, storno a odpárování zůstávají dostupné.
- Prodané zařízení již nenabízí ukončení pronájmu. Skladové, pronajaté a archivované zařízení si ponechává příslušné akce.
- Přehled zobrazuje předpisy a dluhy vlevo, platby k přiřazení ze všech období vpravo. Oba seznamy si ponechávají vlastní stránkování. Na mobilu jsou jméno a celkový dluh vedle sebe, další údaje pod nimi; nevzniká nutnost hledat dluh vodorovným posuvem.

## Ověření a meze

- `npm run lint`, `npm run build` a `git diff --check` prošly.
- **51/51 cílených syntetických browser kontrol**: filtry a navigace, sdílené detaily, doklady, dokumenty nájmů, ochrana rozepsané úpravy, stavy zařízení, stránkování fronty, historická alokace, datum/řazení plateb, dlouhé texty, prázdný stav a chyba historie s opakováním. Geometrie v obou režimech při 320, 390, 768, 1280, 1440, 1920 a 2560 px, včetně krátkého viewportu 390×560.
- Hallmark nad dvěma pohledy a novým stylesheetem, včetně renderu obou rout: **0 FAIL, 0 otevřených REFLEX, 0 WARN**. Gate 39b má dvě výslovně zdůvodněné výjimky pro víceřádkové datové zkratky/frontu; F25 u zařízení je uzavřený s odkazem na přichycený první sloupec s tlačítkem detailu a posuvnou oblast. Kontrola zachování kódu rozpoznala 61/81 původních doslovných handlerů, 20 změněných zápisů je jednotlivě vysvětleno ve stampu CSS a jejich postupy pokrývají cílené kontroly. Nejde o úplný audit ostatních stylesheetů aplikace.
- Nezávislá finální vizuální revize: **SHIP** po opravě mobilního zalamování KPI a dostupnosti dluhu. Mobil ukáže méně zákazníků v první obrazovce než původní tabulka, ale jejich dluh je přímo viditelný.
- Evidence je lokálně v `/tmp/device-dashboard-ui-20261115/summary.json`, s jednotlivými reporty a snímky. Porovnání syntetických snímků je v `.hallmark/compare.html`.
- `cloudcli-browser` není dostupné. Vizuální výsledek je podložen lokálním Chromium a nezávislou kontrolou jeho snímků; požadované MCP ověření zůstává neprovedené. Neověřovaly se skutečné účetní zápisy, tisk na fyzické tiskárně ani jiné prohlížeče.
- Všechny testovací API odpovědi byly syntetické, neznámé GET požadavky selhaly a mutace byly blokované. Žádný test neodeslal finanční zápis; backend, migrace ani reálná obchodní data se neměnily. Serverové testy nebyly spouštěny, protože se měnila pouze prezentační vrstva.

Změněný kód: `src/components/views/DevicesView.tsx`, `src/components/views/DashboardView.tsx`, `src/components/views/overview-workspace.css`.
