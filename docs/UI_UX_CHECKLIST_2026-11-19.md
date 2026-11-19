# Audit UI/UX · 19. 11. 2026

Stavy: **Z** = zkontrolováno bez nálezu v uvedeném scénáři, **O** = opraveno a ověřeno, **N** = opraveno, čeká na ověření, **Č** = čeká, **B** = blokováno nebo mimo ověřený rozsah. Jedna řádka může mít více stavů. Prohlížečové zkoušky přihlášené části používají syntetické odpovědi API a blokují přístup k reálným mutacím.

## Sdílené prvky

| Oblast | Scénáře | Stav |
| --- | --- | --- |
| Přihlášení (libovolná URL bez relace) | pomalá kontrola relace, prázdná pole, chyba API se zachováním vstupů, blokování dvojího odeslání, výzva 2FA, chybný kód, návrat na heslo | O |
| Shell, hlavička, sidebar | nabídky období a účtu na 12 šířkách 320–2560 px, Tab/Escape a návrat fokusu v mobilním menu, klávesnicový výběr období a výsledku, hluboký odkaz | O · B: skutečné odhlášení a další role |
| Motiv, typografie, tokeny | světlý, tmavý a systémový režim, systémová změna a preference po obnovení, první zachycený snímek uloženého tmavého režimu, velikost hledání a české popisky | Z/O · Č: průběhy animací a úplný kontrast každého stavu |
| Tabulky a ovladače | fokus a stránkování 35 syntetických záznamů na 320 px (zákazníci, zařízení), vodorovný posun finančních tabulek na tabletu, řazení a filtr ve vybraných seznamech | O · Č: kombinace filtrů v každém platebním stavu |
| Formuláře, menu a překryvy | portály kategorií, klávesnice, Escape, návrat fokusu, potvrzení, ochrana dokumentového návrhu, párování a hotovost při pomalém požadavku, krátký mobil | O · Č: všechny kombinace Tab/Shift+Tab a vnořených překryvů |
| Stav sítě a relace | pomalá kontrola relace a načítání, simulovaný výpadek a opakování, obnovení relace bez změny URL, izolovaný výpadek dokumentů a historie, obnovení po selhání načtení modulu importu | O/Z · Č: chování všech rozepsaných formulářů při vypršení relace |

## Routy a dostupné postupy

| Routa | Scénáře a související komponenty | Stav |
| --- | --- | --- |
| `/`, neznámá URL | přesměrování na přehled, stránka 404 a návrat | Z |
| `/dashboard` | KPI, hledání bez výsledku a reset, přechod do fronty klávesnicí, párování navržené platby a pokladna, viditelné akce a posun tabulky | O/Z · Č: úplná kombinace řazení, filtrů a historie |
| `/customers` | hledání, řazení, archiv a návrat z detailu, stránkování, validační stav vytvoření a ochrana vstupů | O/Z · Č: úspěšné vytvoření a archivace přes API |
| `/customers/:customerId` | aktivní a archivovaný detail, klávesnice ve čtyřech záložkách, souhrny, správa dokumentů, potvrzení dlouhého názvu, ochrana souboru včetně částečně úspěšného nahrání, výpadek dokumentů, přiřazení zařízení, editace z nabídky Další a VPD z kreditní knihy | O/Z · Č: provedení vratky, kompletní historie a uložení všech formulářů |
| `/devices` | kategorie, stránkování, archiv, návrat z detailu, otevření přidání, klávesnice kategorií, vytvoření a odebrání lokální kategorie a ochrana používané kategorie | O/Z · Č: skutečné uložení zařízení |
| `/devices/:deviceId` | dostupné, pronajaté, prodané a neznámé zařízení, souhrny a záložky, otevření editace, archivace a odkupu, vyúčtování ukončení, historie a její výpadek, dokumenty pronájmu, pokladna se zvoleným předpisem | O/Z · Č: potvrzený odkup, ukončení a obnovení zařízení |
| `/payments` | přehled a stav k vyřízení, vstup do párování částečné platby a samostatný detail její alokace, čekající uložení a chyba, sleva v draweru, výpadek 503 a retry, návrat z karty zákazníka se zachovaným URL, obdobím, metodou, dotazem a řazením, stornovaný detail a náhled PPD | O/Z · Č: detail kreditu u platby, další kombinace filtrů, potvrzené finanční zápisy |
| `/import` | prázdný stav, výběr klávesnicí a přetažení, nepodporovaný soubor, opakovaný výběr po chybě, duplicity, detail řádku, zamítnutí a simulovaný výsledek, přechod na Platby či Přehled | O · B: skutečný import |
| `/settings` | firemní a dokladové údaje, chyba e-mailu s fokusem, zamítnutí a simulované uložení, historie záložek a rozepsaný formulář | O · B: zálohování a obnova jsou provozní postupy |
| `/settings?tab=security` | navigace a hluboký odkaz, profil, validace hesel, chyba a simulovaná změna, nastavení 2FA s QR, chybný kód a obnovovací kódy | O · Č: živé účty a další role |

## Nálezy a opakované ověření

Vizuální kontrola proběhla v T3 Preview a lokálním Chromium. Projektový MCP `cloudcli-browser` v této relaci k dispozici nebyl.

- **O · Hlavička.** Původní menu období a účtu při 320 px přesahovalo o 18 a 7 px vlevo. Po opravě jsou obě nabídky v dostupné šířce včetně přechodu 359 → 360 px. Hledání využívá dostupnou šířku, dá se znovu otevřít bez ztráty fokusu a období po výběru vrací fokus na ovladač. V T3 prohlédnuté prvky na 320 px, geometrie a klávesnice opakovaně ověřeny v Chromium.
- **O · Přihlášení.** Doplněn oznámený stav kontroly relace, propojení chyby s polem a přesun fokusu na chybějící údaj. Návrat z ověření vrací fokus na heslo. Test použil simulované odpovědi API.
- **O · Stránkování.** Tlačítka vrací standardní obrys fokusu a mohou se na úzké stránce zalomit. Potvrzeno klávesnicí na dvou seznamech se sedmi stránkami při šířce 320 px.
- **O · Nahrání dokumentu.** Sdílený výběr typu má programově propojený viditelný popisek. V dokumentech zákazníka i pronájmu výběr nalezen podle popisku a ověřena změna hodnoty.
- **O · Detaily záznamů.** Mobilní finance dříve skrývaly část záložek. Při 320 px se všechny záložky zákazníka i zařízení vejdou do dvou řad bez vodorovného posunu. V krátkém mobilním okně hlavička odjíždí s obsahem. V T3 Preview ověřena obě rozložení, lokálně vazby a ovládání záložek klávesnicí.
- **O · Dokumenty a detaily.** Přiložený soubor zůstává při odmítnutí zahození. Dlouhý název nepřekrývá akce, dílčí výpadek dokumentů je vidět přímo na kartě a neplatné URL zařízení zobrazí samostatný stav s cestou zpět. Dlouhá interní poznámka se zalamuje. Založení prvního záznamu se nabízí v prázdné evidenci, nulový výsledek filtru nabízí práci s filtrem.
- **O · Finance.** Na FHD se vejde celé tlačítko navrženého párování. Tam, kde finanční tabulku je třeba posunout, to rozhraní signalizuje. Při odesílání párování a hotovosti nelze překryv zavřít ani odeslat podruhé. Po chybě vstupy zůstávají. Přesná shoda v bankovní zprávě funguje i s interpunkcí v názvu.
- **O · Nastavení a import.** Obě záložky nastavují URL, reagují na klávesnici a chrání rozepsanou práci. Chyby a potvrzení jsou u příslušných formulářů. Import umožňuje zopakovat výběr po chybě, náhled má dostupné ovládání a výsledek má vlastní posuvné tělo, viditelné akce a zachycení fokusu.
- **O · Náhled dokladů.** Po návratu z volání tisku se fokus vrátí na „Uložit PDF“. V tmavém režimu při 390 × 560 px prošla viditelnost akcí, zachycení volání tisku a zavření klávesou Escape u PPD i VPD. Skutečný dialog systému a výstup tiskárny zůstávají bez ověření.
- **O · Zotavení po výpadku modulu.** Po simulovaném selhání modulu importu hlavní akce stránku obnoví. Původní lokální pokus o nové vykreslení zachoval chybu i po obnovení dostupnosti souboru. Oprava ověřena po odblokování souboru.

## Výsledky kontrol

- `npm run lint`, `npm run build`, `git diff --check` prošly.
- Závěrečný sestavený frontend v Chromium prošel 40/40 kontrolami rout a rozložení při 320, 768, 1920 a 2560 px. Prošel také první zachycený snímek s uloženým tmavým motivem.
- Samostatné kontroly: 26/26 hlavička, navigace a motivy, 8/8 přihlášení a výpadek, 102/102 kombinací rozlišení, motivu a seznamu/detailu zákazníků a zařízení, 15/15 nastavení, zabezpečení a import.
- Sada `workspace-workflows-check.mjs`: `payment-ux` 3/3, `adjustments` 11/11. Široká sada má 96 unikátních kontrol s posledním výsledkem PASS. V jednom průchodu prošlo 94/96 a zbývající dva případy ověřily FHD a QHD po opravě zastaralého lokátoru filtru období. Dvě přidané dokumentové kontroly z `hallmark-coverage.mjs` prošly cíleným spuštěním. První pokusy o širokou sadu přerušily časové limity prohlížeče a vývojového serveru.
- Průchody používaly simulované záznamy a odpovědi. Na skutečnou perzistenci finančních operací, zápisů do účtů a importu se výsledky nevztahují. Další rozsah k ověření je uveden u jednotlivých rout.

## Otevřená otázka

- **Č · Ruční datum.** Podle kódu `CzechDateInput` po opuštění neplatného vstupu vrátí poslední platné datum. U formulářů s finančním dopadem je potřeba ověřit očekávání, zda místo obnovení data zablokovat odeslání a zobrazit chybu. Tento postup nebyl reprodukován v prohlížeči.
