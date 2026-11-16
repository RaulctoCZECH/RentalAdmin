# Dokončení UX a jednorázové slevy — 16. 11. 2026

Implementace navazuje na `FINAL_UX_AUDIT_2026-11-16.md` a upřesnění vlastníka: při ukončení požadovat celou částku za pronájem, starší nedoplatky dál evidovat jako dluh. Přidaná sleva se vztahuje na jediný předpis. Bez subagentů a bez reálných obchodních zápisů při testování.

## Výsledné chování

- **Odpis / sleva:** z detailu neuhrazeného předpisu se otevírá pravý drawer šířky 34rem. Nabízí dohodnutou částečnou slevu / odpis a odpis celého nedoplatku. Povinný důvod, celé Kč, částka nejvýše do výše nedoplatku, náhled částky po úpravě a zbývajícího dluhu. Ochrana rozepsané práce a návrat fokusu do detailu.
- **Sleva platí pouze pro tento předpis.** Snižuje předepsanou částku a nedoplatek; přijaté platby, alokace a běžná měsíční cena zůstávají zachované. Další změna běžného nájemného individuálně upravený předpis nepřepíše. Ukončení zohledňuje jeho slevy / odpisy a nemůže individuálně sníženou částku znovu zvýšit.
- **Historie:** jednotlivé úpravy jsou vidět v detailu předpisu i historii zákazníka. Jsou oddělené od příjmů. Nová migrace `0031_schedule_adjustments` přidává neměnnou evidenci s částkou, důvodem, původní a výslednou cenou, časem a aktérem; původní aplikované migrace se neupravovaly. Starší záznamy odpisů zůstávají dostupné.
- **Ukončení / UX-01:** souhrn odděluje nové vyúčtování, starší dluh a celkovou částku k úhradě za daný pronájem. Výslovně požaduje úhradu celé částky a vysvětluje, že potvrzení ukončení starší dluh neuhradí ani neodpustí. Zvolený způsob úhrady se týká nového vyúčtování. Přeplatky nadále řeší existující kreditní postup.
- **Platby / UX-02:** hledání, způsob úhrady, záložka, rozsah období, řazení a číslo stránky jsou v URL. Návrat z propojeného zákazníka je zachová. Také zkratka do plateb k vyřízení se převede do URL.
- **Pronájem / UX-03 a UX-04:** Enter vybírá zákazníka nezávisle na nájemném. Cenu kontroluje až skutečné odeslání. Cesta od zákazníka už před výběrem zařízení nenabízí nepodložených 5 000 Kč; vybrané zařízení doplní svoji cenu.
- **Hledání / UX-05:** šipky vybírají výsledky, Enter otevírá výsledek, aktivní položka má viditelné zvýraznění a odpovídající combobox/listbox sémantiku.

Příklad na syntetických částkách: předpis 1 500 Kč, zaplaceno 300 Kč, sleva 500 Kč → předpis 1 000 Kč, zaplaceno 300 Kč, zbývá 700 Kč. Následný odpis zbývajících 700 Kč ponechá přijatých 300 Kč a nulový dluh. Nevytváří další příjem ani vratku. Tato akce pracuje s dosud neuhrazenou částí předpisu.

## Ověření

| Kontrola | Finální výsledek |
| --- | --- |
| `npm run lint` | PASS |
| `npm run build` | PASS |
| `npx tsc --noEmit` v `server/` | PASS |
| `PG_CLIENT_CONTAINER=rental_postgres npm --prefix server run test:audit` | 68/68, 0 přeskočených, exit 0 |
| Syntetický UI režim `adjustments` | 11/11 PASS; neznámé GET, pokusy o zápis a chyby prohlížeče: 0 |
| `git diff --check` | PASS |

Nový finanční integrační scénář ověřuje slevu 500 Kč, neplatné částky a důvod, neměnnost historie, opakované a souběžné odeslání, konflikt zastaralého zůstatku, zachování přijaté hotovosti, částečnou i úplnou úpravu, následné storno hotovosti, nulový předpis bez fiktivní platby, změnu běžné ceny a poměrné i celoměsíční ukončení. Běží pouze v nově vytvořené a poté odstraněné `audit_` databázi.

UI scénáře: drawer při 1920×1080, 2560×1440, 1920×950 a 390×844; částkový náhled, blokace neplatného vstupu, obě volby, ochrana rozepsané práce, návrat fokusu, hledání šipkami a Enterem, filtry po návratu, výběr zákazníka při prázdném nájemném, součet vyúčtování a staršího dluhu, prázdná cena před výběrem zařízení a návrat do fronty k vyřízení. Všechny API mutace blokují syntetické fixtures; uložení a přetrvání finanční změny ověřuje integrační API scénář.

T3 preview: vizuálně kontrolován drawer ve FHD/QHD, geometrie pravého okraje, šířka 544 px, dostupná patička a absence vodorovného přetékání. Ručně ověřeno hledání šipkou / Enterem, návrat z plateb přes zákazníka a srozumitelnost souhrnu ukončení. Reálný finanční formulář nebyl odeslán. `cloudcli-browser` nebyl použit; podle výslovného zadání se použil browser T3. Vlastní tab po dokončení zavřen.

První běhy zachytily chybnou testovací kontrolu zabalené databázové výjimky, nepravidelný návrat fokusu a chyby přípravy UI scénářů při opuštění vlastní rozepsané práce; kontrola, fokus i úklid scénářů byly opraveny a opakovaně ověřeny. Jeden meziběh s úplným TAP výsledkem skončil signálem; rozhodující finální finanční běh skončil korektně s exit 0.

Reprodukce UI: `HALLMARK_CHECK_MODE=adjustments HALLMARK_OUTPUT=/tmp/ux-adjustments-check PLAYWRIGHT_MODULE=/home/coder/node_modules/playwright/index.mjs node scripts/workspace-workflows-check.mjs`. Evidence tohoto běhu: `/tmp/ux-adjustments-20261116/audit-final.log`, `ui-verified/report.json` a snímky v témže UI adresáři.

## Hranice výsledku

Původní **UI-01 o splatnosti** z prvního desktopového auditu zůstává podle rozhodnutí vlastníka beze změny; nejde o výše opravené **UX-01 souhrnu ukončení**. Tato sada potvrzuje konkrétní popsané postupy, nikoli úplnou bezchybnost všech funkcí aplikace nebo připravenost produkční infrastruktury. Uložení slevy přes živé UI se záměrně netestovalo na cizích datech. Změny nejsou commitnuté ani publikované samostatným deployem; živý DEV používá tento checkout.
