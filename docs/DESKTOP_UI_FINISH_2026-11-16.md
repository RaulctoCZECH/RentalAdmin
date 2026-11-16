# Dokončení desktopového UI – 16. 11. 2026

Zadání: opravit UI-02 a UI-03 z [auditu](UI_UX_DESKTOP_AUDIT_2026-11-15.md) a jeho nálezy jednotnosti UI-04 až UI-07. UI-01 (určování splatnosti) zůstává podle zadání beze změny. Bez subagentů, commitu a změn obchodních dat.

## Výsledek

**Hotovo v dohodnutém rozsahu.** Full HD zachovává nativní čitelné měřítko, hlavní tabulky mají stabilní sloupce a patičky používají stejný kompaktní vzor jako zákaznické předpisy. Při ověření níže nebyl nalezen další materiální problém v tomto rozsahu. Nejde o záruku bezchybnosti všech funkcí aplikace.

| Nález | Provedená oprava | Ověřený výsledek |
| --- | --- | --- |
| UI-02 | Odstraněno plošné 75% kořenové měřítko pro FHD | Na FHD root 16 px při výchozí velikosti písma; hlavní buňky 13 px, zákaznické předpisy a formulářové popisky 12 px. Kompaktní detail má 544 px, větší editor 768 px. |
| UI-03 | Explicitní `colgroup` a pevný tabulkový layout u zákazníků, zařízení, plateb a obou tabulek přehledu; také u předpisů a úhrad zařízení | Cyklus 5 → 10 → 50 → 5 mění počet řádků, nikoli šířky sloupců, font ani padding stejných buněk. |
| UI-04 | Výchozí `TablePagination` používá `compact`; tlačítka mají shodnou minimální šířku a tabulkové číslice, fokus zůstává viditelný | Jednotný rozsah `1–5 z …`, bez viditelného „Zobrazit:“, u seznamů i zákaznických záložek. Přístupná jména ovladačů zachována. |
| UI-05 | Odstraněna media query měnící celé měřítko | 2000/2001 px i výška 1200/1201 px zachovávají stejné root a navigaci. Kontejner se řídí dostupnou šířkou. |
| UI-06 | Sjednocený celkový počet „Celkem …“ v hlavičkách seznamů; u zařízení odlišeno „Odpovídá filtrům“ | Celkový počet výsledků se nevydává za počet řádků aktuální stránky. Skutečný rozsah zůstává v patičce. |
| UI-07 | Import nepoužívá zmenšující obal `page-toolbar` | Hlavní nadpis má 20 px jako ostatní desktopové stránky. |

Doménové výpočty, data, API handlery, párování a splatnost se neměnily. Úpravy `src/` se zobrazují v běžícím vývojovém webu.

## Ověření

- Finální `npm run lint`, `npm run build` a `git diff --check` prošly.
- Syntetická UI regrese: **96 unikátních kontrol s posledním výsledkem PASS**, 0 neznámých GET, 0 pokusů o API mutaci a 0 zaznamenaných chyb stránky. Je to sjednocení několika běhů, nikoli jediný nepřerušený průchod. Původní sada ověřuje také modální workflow, mobil 320/390 px, desktop 1280/1440/1920/2560 px a oba motivy.
- Dlouhý běh se přerušil hlášením `Target page, context or browser has been closed`. Následné opakování rovněž zasáhlo uzavření browseru; přerušené kontroly byly dokončeny po menších skupinách. Příčina uzavření nebyla doložena jako chyba aplikace. První pomocný tail skript byl opraven kvůli čtení localStorage na about:blank; nešlo o změnu aplikace.
- Nový režim `HALLMARK_CHECK_MODE=desktop` ve `scripts/workspace-workflows-check.mjs` přidává dlouhé syntetické názvy a rozdílný obsah za pátým řádkem. Ověřuje všechna čtyři hlavní stránkování při FHD/QHD v cyklu 5/10/50/5, shodu sloupců/fontů/paddingu, skutečnou změnu počtu řádků a absenci skoku měřítka. **10/10** včetně bezpečnostního souhrnu prošlo. Staré kontroly očekávající zmenšení na 75 % byly změněny na zachování nativní čitelnosti.
- V **T3 Code preview** proběhlo měření před opravou a po ní, snímky FHD/QHD a světlých/tmavých vzorků: přehled, zákazníci, zařízení, platby, karta zákazníka, import a nastavení. U hotovosti i nového zařízení byly dosažitelné patičky; nabídka kategorií na FHD držela souřadnice pole a nepřekryla patičku.
- Počáteční T3 snapshot/evaluate timeouty byly vyřešeny zavřením a novým otevřením vlastní záložky. Závěrečné T3 snímkování fungovalo. Izolované lokální Chromium bylo doplňková vrstva vizuální a automatické evidence.
- Na reálných seznamech v T3: zákaznický kontakt již při 5/10/50 nemění umístění; zařízení, zákazníci a platby mají shodné šířky sloupců ve všech měřených stavech, bez horizontálního přetečení dokumentu. [Anonymizovaná měření](../audit/ui-ux-desktop-2026-11-16/t3-measurements.json).
- V reálných datech nebyl odeslán žádný obchodní formulář. Dočasný mutační fetch blokátor nezaznamenal pokus. Preference tématu a počtu řádků obnoveny, vlastní záložka zavřena.

## Evidence a opakování

Lokální soubory jsou v `/tmp/desktop-polish-20261116/`: `before/` zachovává výchozí obsah dotčených souborů, `combined-report.json` sjednocuje poslední výsledky, jednotlivé běhy mají vlastní `report.json` a syntetické snímky. `audit/` je v repozitáři ignorovaný; T3 měření jsou lokální příloha.

```bash
PLAYWRIGHT_MODULE=/home/coder/node_modules/playwright/index.mjs \
HALLMARK_CHECK_MODE=desktop \
HALLMARK_OUTPUT=/tmp/desktop-consistency \
node scripts/workspace-workflows-check.mjs
```

## Záměrně neověřené / ponechané

- UI-01 se neopravovalo; na hranici místního a pražského dne může zůstat nesoulad původně popsaný v auditu.
- Žádné skutečné inkaso, párování, import, storno ani změna dat. Backendové testy nebyly potřebné pro tento prezentační zásah.
- Fyzický 1× monitor, všechny zákaznické záznamy, všechny kombinace chyb a dlouhodobá zátěž nejsou ověřené. Velká tabulka při 50 řádcích přirozeně vyžaduje svislé posouvání; čitelnost se kvůli vejití všech řádků nezmenšuje.
