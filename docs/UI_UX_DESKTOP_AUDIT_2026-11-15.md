# Desktopový audit UI/UX – 15. 11. 2026

Audit aktuálního necommitnutého checkoutu na `pay.raulcto.dev`, provedený jedním agentem v prohlížeči **T3 Code preview** podle výslovného zadání. Referencí byla karta zákazníka, zejména její tabulka předpisů. Žádné opravy aplikačního kódu, commity ani obchodní zápisy.

## Verdikt

Vizuální základ je soudržný a karta zákazníka je vhodná reference pro kompozici, kontext a přímé akce. Desktopové dokončení ale zatím nepotvrzuji: jsou reprodukovatelné posuny sloupců při 5/10/50, příliš drobná typografie na Full HD a rozpor ve sdělování splatnosti stejného pronájmu.

**Pořadí oprav:** sjednotit určování dne a stavu splatnosti → zajistit čitelnost Full HD → stabilizovat sloupce → sjednotit patičky a popisky → doladit přechod měřítek a nadpis importu.

## Rozsah a metoda

- Primární CSS viewporty: **2560×1440** a **1920×1080**. Doplňkově 1920×950 a 2560×1320 pro pracovní plochu zmenšenou o lišty prohlížeče; hranice měřítka 2000/2001 px a výšky 1200/1201 px.
- Prohlížeč hlásil `devicePixelRatio: 2`, `visualViewport.scale: 1`. Velikosti níže jsou skutečné **CSS px**, nikoli odhad ze zmenšeného snímku. Ostrost a fyzická čitelnost na konkrétním 1× monitoru nejsou tímto ověřené.
- Vizuální kontrola snímků, běžné klikání, přepínání témat, měření `getBoundingClientRect` / `getComputedStyle`, cílené vzorkování renderovaných stavů přes `requestAnimationFrame` a dohledání vlastníků v kódu.
- Světlý i tmavý režim byly kontrolovány v reprezentativních stavech; nejde o úplný kartézský součin všech obrazovek, rozlišení, motivů a stavů.
- Pouze navigace, filtry, čtení detailů a otevření/zavření formulářů. Žádné uložení, párování, inkaso, storno, změna hesla ani import souboru. Po ustavení reference byl v této záložce přidán dočasný blokátor mutačních `fetch` požadavků; zaznamenal **0 pokusů**. Nejde o síťový proxy důkaz všech druhů zápisů. Přihlášení proběhlo podle zadání.
- Původní preference počtu řádků a systémového tématu byly na konci obnoveny. Vlastní záložka prohlížeče zavřena. Osobní údaje a přihlašovací údaje nejsou součástí reportu ani uložené evidence.
- Anonymizovaná měření: [measurements.json](../audit/ui-ux-desktop-2026-11-15/measurements.json). Adresář `audit/` je v tomto repozitáři ignorovaný Gitem; evidence je lokální soubor.

| Oblast | Skutečně provedené pokrytí |
| --- | --- |
| Přehled | QHD a FHD, světlý/tmavý vzorek, 5/10/50, obě tabulky, výběr období |
| Zákazníci – seznam | QHD a FHD, světlý/tmavý vzorek, 5/10/50 a geometrie stejných řádků |
| Karta zákazníka | QHD a FHD; pronájmy, předpisy, úhrady, prázdná kreditní kniha, filtry, placený předpis, editor bez uložení |
| Zařízení – seznam | QHD a FHD, světlý/tmavý vzorek, 5/10/50 na QHD, nový formulář bez uložení |
| Karta zařízení | QHD a FHD, převážně tmavý režim; předpisy, souhrny, editor, kategorie a vrstvený Escape |
| Platby | QHD a FHD, světlý/tmavý vzorek; období/všechna období, 5/10/50, fronta k přiřazení a otevření párování |
| Import banky | Vstupní stav FHD světlý, QHD tmavý; bez nahrání souboru |
| Nastavení | Obecná část i zabezpečení na FHD; tmavý QHD vzorek zabezpečení; bez zápisů |

## Urgentní nálezy

### UI-01 · P1 · Stejný pronájem má rozpornou splatnost mezi kartou zákazníka, zařízením a filtrem

**Ověřeno v UI i kódu.** V době auditu bylo v prohlížeči UTC datum 15. 11., ale v Praze již 16. 11. 2026. U zákazníka s jediným aktivním pronájmem:

- karta zákazníka: **po splatnosti 3 000 Kč**, **v termínu 1 500 Kč**;
- karta odpovídajícího zařízení: **po splatnosti 4 500 Kč**, **v termínu 0 Kč**;
- zákaznický filtr **„Po splatnosti (2)“** vrátí **3 řádky**, včetně listopadu se splatností 15. 11.; tento řádek zároveň nese **„Čeká na úhradu“**.

**Dopad:** UI si odporuje v tom, co má obsluha urgovat. Není to doložená chyba uložené částky nebo finančního zápisu; nesouhlasí klasifikace a její prezentace.

**Příčina:** `CustomersView.tsx:779` a `StatusBadge.tsx:18` používají lokální `new Date().toLocaleDateString('en-CA')`. `getScheduleEffectiveStatus` používá `todayInPrague`; zákaznický filtr na `CustomersView.tsx:617` také. `StatusBadge` dokonce znovu přepíše předaný stav `overdue` na `unpaid` podle lokálního dne. Karta zařízení odvozuje souhrn přes `getScheduleEffectiveStatus` (`DevicesView.tsx:293`).

**Oprava:** jeden autoritativní den v Praze pro souhrny, filtry i odznaky; prezentace nemá nezávisle přehodnocovat doménový stav. Ověřit přelom dne v UTC i Europe/Prague, shodu počtu a řádků filtru a oba vstupy do stejného záznamu. Chování na monitoru uživatele s pražským časovým pásmem nebylo samostatně emulované; podmínka v UTC je přímo reprodukovaná.

### UI-02 · P1 · Full HD plošně zmenšuje důležitý text na 9–10,5 px

**Ověřeno měřením a vizuálně.** V `tokens.css:180` se pro desktopové pásmo nastavuje kořenové písmo na 75 %. To zmenší i tabulky, navigaci, formuláře a finanční panely.

| Prvek | QHD | FHD |
| --- | ---: | ---: |
| Data a stavy v předpisech zákazníka | 12 px | **9 px** |
| Základ buněk hlavních seznamů | 13 px | **9,75 px** |
| Jméno v seznamu zákazníků | 14 px | **10,5 px** |
| Hlavní nadpis běžné stránky | 20 px | **15 px** |
| Výška tlačítka 5/10/50 | 30 px | **22,5 px** |

Na FHD měly 9px písmo také popisky a pole v otevřených editorech zákazníka/zařízení, přidání zařízení a část ovladačů párování. Detail předpisu se zúží z 544 na 408 px, větší editor/párování z 768 na 576 px. Layout se vejde, ale dostupné místo se získává i na úkor čtení a zaměření ovladačů.

**Doporučení:** stanovit samostatné minimum pro důležitý text a ovladače na FHD; jako výchozí návrhový cíl 13–14 px pro pracovní data, 12 px pro podpůrné informace, následně ověřit na běžném monitoru při 100 %. Hustotu upravovat šířkami a rozestupy, ne jediným globálním zmenšením celého `rem` systému. Nejde o tvrzení, že browser aktuálně používá CSS zoom nebo že bylo prokázáno rozmazání.

### UI-03 · P1 pro požadovanou konzistenci · 5/10/50 přepočítává šířky sloupců

**Opakovaně reprodukováno na stejných prvních řádcích.** Mění se horizontální geometrie podle obsahu celé právě zobrazené stránky. U sledovaných řádků se současně **neměnily computed font-size ani padding**. Dojem měnícího se odsazení je zde způsobený přerozdělením sloupců.

| QHD, šířka tabulky 1410 px | 5 řádků | 10 řádků | 50 řádků |
| --- | ---: | ---: | ---: |
| Zákazníci: šířka prvního sloupce | 298,54 | 406,41 | 417,45 |
| Zákazníci: začátek kontaktu, souřadnice X | 974,54 | 1082,41 | 1093,45 |
| Přehled: začátek zařízení, X | 905,37 | 948,37 | 994,00 |
| Zařízení: šířka kategorie | 187,86 | 187,86 | 239,06 |
| Platby, všechna období: šířka VS | 84,00 | 100,00 | 100,00 |

Na FHD se první zákaznický sloupec změní z **222,48 na 312,52 px**, kontakt se tedy posune o **90,04 px**. Výška stejných prvních řádků zůstala 47,27 px a padding 9×12 px. Referenční zákaznické předpisy při 10 → 5 držely stejné šířky sloupců i 48px řádek na QHD.

**Místo:** tabulky v `CustomersView.tsx:2033`, `DevicesView.tsx`, `PaymentsView.tsx` a `DashboardView.tsx`; různé kombinace automatického tabulkového layoutu a dílčích šířek. **Doporučení:** stabilní kontrakt sloupců pro daný viewport, typicky přes `colgroup` / explicitní rozdělení s vhodným pevným layoutem. Neaplikovat naslepo `table-layout: fixed` na všechny tabulky; ověřit dlouhé názvy, částky, odznaky a zalamování. Změna počtu řádků smí změnit výšku tabulky, ne umístění stejných hodnot v jejích sloupcích.

## Co zaostává v jednotnosti

### UI-04 · P2 · Jedna aplikace používá dvě odlišné patičky stránkování

Předpisy na kartě zákazníka mají krátké **„1–5 z 9“** a samotné **5/10/50**. Přehled, seznamy zákazníků/zařízení/plateb přidávají **„Zobrazit:“** a **„Zobrazeno … z celkem …“**. Rozpor je i uvnitř karty zákazníka: předpisy používají `compact`, pronájmy a platby výchozí variantu. U karty zařízení jsou účetní záložky kompaktní.

**Místo:** `TablePagination.tsx:64` a `:163`, volající `CustomersView.tsx:1170`, `:1311`, `:1415`, `:2206` a odpovídající hlavní seznamy. **Doporučení:** jako vizuální standard převzít kompaktní předpisy zákazníka, bez viditelného „Zobrazit:“; zachovat programové pojmenování skupiny a tlačítek. Sjednotit také text rozsahu a stejné zarovnání. Tento nález potvrzuje konkrétní připomínku zadavatele; skutečný současný popisek zní „Zobrazit:“, ne „Zobrazení:“.

### UI-05 · P2 · Jediný pixel na hranici media query zvětší celou aplikaci o třetinu

Přehled při **2000×1080**: root 12 px, sidebar 159 px, pracovní kontejner 1095 px. Při **2001×1080**: root 16 px, sidebar 212 px, kontejner 1460 px. Stejný skok nastává mezi **1920×1200** a **1920×1201**. To není zachycené blikání animace; jde o deterministický skok responzivního měřítka (`tokens.css:180`).

**Dopad:** změna okna či výšky dostupné pracovní plochy zásadně překreslí celou aplikaci. **Doporučení:** řešit společně s UI-02, s plynulým nebo obsahově motivovaným rozložením a pevným minimem čitelnosti; neanimovat velikost písma jako maskování problému.

### UI-06 · P2 · „Zobrazeno“ uvádí počet výsledků, nikoli počet skutečně viditelných řádků

Na zařízení při zvolených 5 řádcích hlavička hlásí **„Zobrazeno 22 zařízení“**, patička správně 1–5 z 22. U zákazníků podobně **„Zobrazeno 16“**; platby používají stejný vzor. Na kartě zařízení hlavička předpisů uvádí např. „Zobrazeno 9 z 9“, přestože stránkování zobrazuje jen prvních pět.

**Místo:** `CustomersView.tsx:1943`, `DevicesView.tsx:1009` a `:577`, `PaymentsView.tsx:255`. **Doporučení:** nahoře prostý počet nebo „Celkem / Odpovídá filtrům“, skutečný rozsah ponechat v patičce. Je to nepřesnost textu UI, nikoli prokázaná chyba počtu dat.

### UI-07 · P3 · Nadpis importu má jinou hierarchii než ostatní stránky

Import má hlavní nadpis **16 px na QHD / 12 px na FHD**, zatímco hlavní seznamy a nastavení **20 / 15 px**. Stejný `page-title` se kvůli obalu `page-toolbar` přepíše na nižší velikost.

**Místo:** `BankImportView.tsx:175`, `index.css:75`. **Doporučení:** sjednotit hlavní nadpis importu se zbytkem aplikace. Výběr souboru a tříkrokový postup jsou jinak v úvodním stavu srozumitelné.

## Co je dobré a zachovat

- **Kompozice zákaznické karty:** identita a přímé akce nahoře, pracovní záložky, finanční souhrn a oddělený kontaktní kontext. Přehledná vizuální hierarchie bez nutnosti otevírat mezikartu pro běžnou orientaci.
- **Referenční tabulka předpisů:** v měřeném přepnutí 10 → 5 drží stejné sloupce, písmo a padding. Rozsah i jednoduchý přepínač jsou klidnější než dlouhá varianta patičky.
- **Základ témat a stavů:** stejná skladba ve světlém i tmavém vzorku, textové odlišení stavů a čitelné oddělení částek. Nejde o úplný audit kontrastu všech kombinací.
- **Pracovní drawery:** vytvoření/úprava zařízení, editace zákazníka, párování a detail uhrazeného předpisu se otevírají vpravo. U párování i detailu zůstává souhrn/patička dosažitelný na testovaném FHD; bez horizontálního přetečení panelu.
- **Čekající platba:** „Přiřadit“ otevřelo přímo párování. Detail zaplaceného předpisu ukázal úhrady a jejich akce přímo v jednom draweru.
- **Základní klávesnice:** na stránkování zařízení byl po Tab viditelný 2px fokus. U editoru zařízení první Escape zavřel nabídku kategorie, druhý drawer; po asynchronním návratu byl fokus na „Upravit“.
- **Žádné horizontální přetečení celé stránky** v uložených měřeních testovaných desktopových stavů; velký počet řádků přirozeně vyžaduje svislý posun.

## Animace, načítání a omezení závěru

Blikání prázdného obsahu nebo rozbité dokončení animace se v cíleně sledovaných přechodech **nepodařilo potvrdit**. Jednosekundová vzorkování plateb → kreditní knihy → předpisů, změny filtru a změny zákaznického stránkování zachytila změnu starého obsahu na nový bez mezilehlého prázdného/skeleton stavu. Přechod nového obsahu byl zachycen přibližně po 88–223 ms; jde o časy tohoto browser běhu, ne výkonnostní benchmark.

Pozorovatelné posuny sloupců (UI-03) a skoky měřítka (UI-05) jsou potvrzené samostatně. Z přítomnosti běžící animace v DOM nelze tvrdit viditelné blikání: např. vnitřní `TopProgressBar` animuje i pod obalem s nulovou opacitou.

Nebyly simulovány pomalá síť, ztráta spojení, chyby lazy chunků, reduced-motion, všechny stavy dokumentů, vyplněné formuláře s dirty guardem, všechny zákaznické záznamy ani finanční zápisy. Úspěch ukládání, importu, storna či plateb tento audit nehodnotí. Výsledek není celkový produkční ani finanční GO/NO-GO.

Frontend/server testy a build se nespouštěly: aplikační kód se neměnil, vznikla pouze dokumentace a lokální auditní evidence. Opravy nálezů nebyly provedeny.

## Navazující opravy – 16. 11. 2026

UI-02 až UI-07 byly opraveny a ověřeny v navazujícím úkolu. UI-01 zůstává podle zadání beze změny. Historické nálezy výše popisují stav při auditu, nikoli stav po opravě. [Výsledky a přesný rozsah ověření](DESKTOP_UI_FINISH_2026-11-16.md).
