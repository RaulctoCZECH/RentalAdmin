# Hallmark: závěrečné sjednocení UI/UX

Navazuje na rozpracovaný Cobalt × Dusk polish. Předchozí změny zůstávají zachované; tato sada není commit ani samostatné nasazení.

## Výchozí nálezy

- `src/index.css`: responzivní pravidla mimo CSS vrstvy přebíjejí komponentové recepty. Kompaktní stránka se pod 1024 px znovu rozšiřuje a mobilní sekce/filtry dostávají jiné odsazení. Samotný počet Tailwind tříd tedy nedokládá skutečné rozměry.
- `src/index.css`: globální padding prvního potomka dialogu s h3 a globální velikost h3 soutěží s explicitním záhlavím v každém modalu. To vytváří rozdíl mezi deklarovaným a vykresleným odsazením.
- Ovladače mají několik souběžných výšek; tabulky, souhrny a detaily kombinují lokální a sdílené recepty. Je nutná kontrola skutečných sousedních prvků, nikoli pouze kontrola tokenů.
- `scripts/hallmark-ui-check.mjs`: před touto sadou chyběly samostatné větve některých režimů uváděných v předchozím předání (`modals`, `dropdown`, `dark`, `audit`). Neznámá hodnota mohla spustit výchozí sadu. Opakovaných 27 PASS proto samo o sobě nedokládá další pokrytí dialogů.

## Kritérium dokončení

Jednotné kompaktní recepty v rámci zachovaného Cobalt × Dusk systému; ověřené pracovní obrazovky, detaily a dosažitelné dialogy ve světlém/tmavém režimu; žádné známé otevřené chyby v pokrytém rozsahu. U každého nedosaženého stavu bude uveden důvod. Vizuální posouzení a funkční interakce jsou odděleny od lint/build a od integračního ověření backendu.

Skutečná zákaznická data ani mutace produkčního API nejsou součástí testování. Absolutní tvrzení o všech myslitelných stavech nelze odvodit z konečné testovací sady.

## Provedené sjednocení

- Responzivní rozložení je ve stejné komponentové vrstvě jako jeho základ; unlayered zůstává cílená ochrana fokusu a chybového stavu.
- Dialogy používají explicitní `dialog-heading`, `dialog-body`, `dialog-actions`; nastavení `form-panel`, `form-grid`, `form-control`. Odstraněn globální zásah do libovolného prvního potomka s h3.
- Sjednoceny formuláře nastavení, kompaktní import, disabled stavy a mobilní záložky. Hlavička se při malém viewportu nesmí smrštit pod vlastní obsah; scrollovací oblast má explicitní minimální velikost.
- Testovací harness odmítá neznámé režimy namísto tichého spuštění výchozí sady; vznikla explicitní coverage matice a samostatné ověření blokování API mutací.

## Technické kontroly

- `npm run lint` implementačního průchodu prošel.
- `npm run build` po implementaci prošel; výstup `/tmp/hallmark-final-pass/build.txt`.
- Celý `sloplint src --scope app --genre modern-minimal --kept`: 49 souborů, 0 Floor, 0 Reflex, 0 nevyřešených WARN; 19 podezření odmítnutých na základě sdílených pravidel. Sledované odkazy8/8, pole7/7, handlery400/400. Výstup `/tmp/hallmark-final-pass/full-source-sloplint.txt`.
- `node --test scripts/hallmark-harness.test.mjs`:5/5 ověření odmítnutí neznámých režimů. Tyto testy nejsou prohlížečová evidence.
- Implementační matice32 kombinací rout/režimů/viewportů + kontrola bezpečnosti:33/33; interakční sada27/27. Nejde o součet unikátních UI případů. Rozhodující rozšířená finální matice a nezávislý review následují samostatně.


## Nezávislá závěrečná revize a opravy

Revize skutečně pozorovala 72 kombinací rout/témat/viewportů a 78 kombinací 13 dialogů s tématy a desktop/mobile/short viewporty. Stav `seen` znamená dosažené a zachycené UI, nikoli automaticky bezvadný návrh. Byly prohlédnuty i dokumentové stavy empty/filled/error, stránky proscrollované po výškách viewportu, nastavení zabezpečení a organizace, vynucené otevření dropdownu nahoru a náhledy PPD/VPD.

Potvrzené nálezy a výsledek cílených oprav:

1. Mobilní detail předpisu ořezával finanční akci o 72–87 px. Skupina akcí nyní přechází na mobilu do plné šířky a sloupce; desktop zůstává v řádku. Geometrie i snímky po opravě potvrzují nulový ořez.
2. Select vazby dokumentu na pronájem přesahoval o 97–112 px. Label a select se na mobilu skládají pod sebe, select má `w-full min-w-0` a programově svázaný label. Ověřeno v obou tématech.
3. Po zavření párování se fokus ztrácel na body. React autoFocus předbíhal zachycení spouštěče. Počáteční zaměření nyní provádí focus trap přes explicitní `data-initial-focus` až po zachycení původního prvku. Zachováno automatické zaměření hledání, první Escape zavírá dropdown, druhý dialog. Stejný reprodukční scénář před opravou selhal ve čtyřech kombinacích myši/klávesnice a témat; po opravě všechny prošly.

Cílený finální běh: 23 kontrol prošlo, 0 selhalo. Obsahuje 18 kombinací tří dotčených dialogů, vyhledávání, záložky, dirty guard, krátké portálové menu a kontrolu nulových skutečných API zápisů. Samostatná geometrická kontrola 12 případů zaznamenala 0 ořezaných ovladačů; samostatný focus recheck 4/4. Tyto počty se nepřičítají jako nové unikátní pokrytí k celé matici.

Po úpravách znovu prošly lint, build i Hallmark celého `src` (0 Floor, 0 Reflex, 0 nevyřešených WARN). Zachovány sledované handlery 400/400. Trvalá kontrola geometrie nyní skutečně selže při ořezu ovladače. Její opravený výpočet respektuje, že viewport-fixed overlay uniká clippingu scrollovacího workspace; původní naivní výpočet vytvořil falešný desktopový nález. Historie zůstává oddělená od aplikačních vad.

## Výsledná evidence

- `.hallmark/final-audit/summary.json`: rozsah a vyřešené nálezy.
- `.hallmark/final-audit/matrix.json`: deduplikovaná matice s historií včetně původních selhání a cílených rechecků; 0 zbývajících pozorovaných selhání.
- `.hallmark/final-audit/affected-regression.json`, `geometry.json`, `focus.json`: opravy doložené konkrétními kontrolami.
- `.hallmark/final-audit/showcase.html`: přenosná ukázka aktuálního rozhraní se syntetickými daty.
- `/tmp/hallmark-final-review/REVIEW.md`: původní nezávislý verdikt FIX a reprodukce, bez zpětného přepisování výsledků.
- `/tmp/hallmark-final-review/print-media/`: PPD/VPD snímky a A4 PDF v obou režimech. Reálný tiskový handler byl vyvolán s print spy; iframe byl vykreslen v print media a exportován. Fyzický tisk ani OS dialog nebyly ověřeny.

Původní podezření na přiřazení/fokus, vrstvený Escape a překryv mobilní hlavičky byla revizí uzavřena jako nesprávná assertion, správná vrstvená interakce či starý snímek. Na současném snímku i geometrii je hlavička oddělená.

## Hranice předání

V pokrytém rozsahu nejsou známé otevřené vizuální/interakční vady. `cloudcli-browser` nebylo dostupné, takže vizuální potvrzení tímto MCP zůstává neověřené; uvedená evidence pochází z lokálního Chromium a syntetických zachycených API odpovědí. Žádná skutečná zákaznická data ani skutečné API zápisy se nepoužily. Neověřeny živý backend, skutečné ukládání/import/upload, všechny validační kombinace, objemná data a všechny větve vnořených storen/archivací/vratek. Safari/Firefox, fyzický mobil ani tiskárna nebyly použity. Nejde o nový provozní/finanční verdikt CRM.
