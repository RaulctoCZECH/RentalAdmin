# Návrh ke schválení pro ostré spuštění

Východiskem je [audit z 27. listopadu 2026](/home/coder/workspace/audit/pre-production-2026-11-27/AUDIT.md). Tento návrh potřebuje schválení pro cílové prostředí. Návrh záloh, importu a exportu není součástí implementace tří oprav.

## 1. Zálohy a obnova

**Ověřený stav.** `server/ops/backup.mjs` provádí konzistentní export PostgreSQL a šifruje jej AES‑256‑GCM. Vytváří manifest s SHA‑256, délkou, počty a finančními součty. Obnova kontroluje autentizaci archivu, vyžaduje novou DB, ověřuje shodu součtů a odvolává obnovené relace. Audit nezávisle ověřil SHA‑256 a obnovil listopadovou zálohu DEV. Smyčka `backup-loop.mjs` ověřuje místní kopii jednou za 24 hodin a drží 14 archivů. Kontrola čerstvosti vyžaduje `last-verified.json` mladší než 36 hodin. Při auditu DEV tento ukazatel čerstvosti neprošel. Doručení alertu a obnova z odděleného úložiště dosud doloženy nebyly. [Skript záloh](../server/ops/backup.mjs) · [Smyčka](../server/ops/backup-loop.mjs) · [Provozní postup](OPERATIONS.md)

**Minimální nasazení ke schválení.** Denní automatický export mimo špičku a samostatný ověřený archiv před každou migrací a převodem dat. Odeslat šifrovaný archiv a manifest do privátního objektového úložiště v odděleném účtu, ideálně mimo poskytovatele aplikačního serveru. Držet 14 denních kopií lokálně, 30 denních a 12 měsíčních kopií mimo server. Po schválenou dobu retence zapnout ochranu před smazáním. Aplikační úloha smí jen zapisovat zálohy, čtení pro obnovu patří oddělené provozní identitě. Šifrovací klíč uložení archivu a přístup obnovovacího operátora spravovat odděleně. Denní interval odpovídá navrženému RPO 24 hodin při úspěšných bězích. Cílové RTO ke schválení jsou 4 hodiny, ověří ho měřený nácvik.

**Soubory a přístupy mimo databázi.** Nahrané PDF a obrázky mohou být v `documents.file_url` jako data URI. Kontrola DEV pouze pro čtení našla 9 vložených souborů z 19 záznamů, zbývajících 10 jsou relativní cesty /uploads podle vzoru syntetického seedu. V adresáři public tohoto checkoutu pro ně soubory nejsou. Obsah případných souborů jinde samotný dump nepřenáší. Před spuštěním inventarizovat cílová úložiště, potvrdit existenci dokumentů a zahrnout jejich verze a mapování cest do postupu obnovy. Účty, doklady vygenerované aplikací a jejich uložené snímky jsou v DB. K obnově služby patří také verze obrazu, migrace, konfigurace proxy a přístup k šifrovacímu klíči záloh a klíči TOTP. Uložené PDF mimo aplikaci se obnovují z úložiště, kam byly uloženy. [Dokumenty](../server/src/routes/documents.ts) · [Validace obsahu](../server/src/shared/documentPolicy.ts)

**Sledování a umístění.** Provozní job má denně samostatně potvrdit vytvoření, doručení do vzdáleného úložiště a ověřenou obnovu z doručeného archivu. Oznámit neúspěch kteréhokoli kroku a stáří poslední vzdálené zálohy nad 30 hodin nebo ověřené obnovy nad 36 hodin. Kanál a odpovědnou osobu zvolí provozovatel. Pro Správce navrhuji informační kartu **Nastavení → Zálohy a obnova**. Zobrazí poslední úspěšnou vzdálenou zálohu, poslední ověřenou obnovu, stáří, stav a kontakt na obsluhu. Vlastní obnova zůstane příkazem v provozním návodu s odděleným přístupem.

**Ověření a akceptace.** Stáhnout vybraný archiv a manifest z odděleného úložiště, porovnat SHA‑256 a velikost, ověřit dešifrování a provést obnovu do nového `restore_*` na izolovaném PostgreSQL. Porovnat počty, částky předpisů, aktivní alokace, inkaso, vratky a kredity proti manifestu či agregátům zachyceným v tomtéž snapshotu. Spustit odpovídající verzi aplikace podle uloženého digestu, přihlásit se novou relací, otevřít PPD, VPD a vzorek vložených i externích příloh. Pokud je cílem migrace, ověřit navíc součty po migraci a opakovaný start. Zaznamenat RTO a bod obnovy. Simulovat chybějící oprávnění na vzdáleném úložišti a překročené stáří v izolaci a doložit doručení alertu i jeho uzavření. Přepnutí cíle provést řízeně v odstávce až po schválení provozovatelem a s evidencí případných zápisů po bodu obnovy.

## 2. Prvotní import evidence

**Ověřený stav.** Existuje náhled a zaúčtování GPC bankovního výpisu a jednotlivá API pro evidenci zákazníků, zařízení, pronájmů, předpisů, plateb i příloh. V aktuálních trasách ani provozních skriptech jsem nenašel hromadný prvotní import XLSX/CSV evidence. Vlastní šifrovaný PostgreSQL archiv se obnovuje provozním postupem výše. [GPC](../server/src/routes/bank.ts) · [API předpisů](../server/src/routes/finance.ts)

**Nejmenší rozsah a umístění.** Podmínit prací na konkrétním převodu. Nejprve získat anonymizovaný vzorek a popis skutečného zdroje, stabilní klíče, rozhodný den a kontrolní součty. Pro běžný převod navrhuji jednorázový provozní příkaz s režimy náhled a zaúčtování do cílové kopie. Začít zákazníky, skladovými kusy, aktivními nájmy a příslušnými otevřenými předpisy či počátečními kredity, pokud je zdroj dokládá. Uzavřenou historii a přílohy ponechat v původním archivu, pokud zadání nevyžaduje jejich aktivní převod. Předpis, historickou platbu ani vazbu nevymýšlet z nespecifikovaného souhrnného zůstatku. Při založení nájmů zabránit dvojímu vzniku předpisů z importu i automatického dopočtu.

| Zdroj | Mapování a kontrola |
|---|---|
| Zákazníci | Stabilní externí ID, jméno a příjmení nebo název, IČO, VS jako text, nezbytný kontakt. Konflikty ID, IČO a normalizovaného VS předem eskalovat. |
| Zařízení a nájmy | Externí ID kusu a smlouvy, vazba na zákazníka, stav, data a měsíční cena. Odmítnout překryv aktivních nájmů a neznámé vazby. |
| Otevřené předpisy a kredity | Klíč nájmu a období, splatnost, předepsáno, už uhrazeno a zbývá. Převáděné úhrady a kredit doložit vazbou a původem. Rozdíly mezi předepsáno, uhrazeno, zůstatkem nebo přijatou a alokovanou částkou zablokují dávku. |

**Ověření a akceptace.** Náhled uvede verzi mapování, hash zdroje, co přibude, shodné duplicity a blokující konflikty. Chybový výstup obsahuje list, řádek, pole a důvod. Jeden schválený transakční import musí být opakovatelný bez duplicit podle zdrojového klíče a verze dávky. Na izolované kopii počítat před/po a po opakování, porovnat počty, předpisy, otevřené pohledávky, alokace a kredity proti zdroji a načíst reprezentativní zákazníky ve všech dotčených přehledech. Původní evidence zůstane čitelným archivem. Rozhodný den, skutečný zdroj a vlastník schválení zatím nebyli určeni.

## 3. XLSX export dlužníků

**Ověřený stav.** Obsluha pracuje s dlužníky v **Přehled → Zákazníci**. `DashboardView` používá `calculateCustomerDebt`. Funkce sčítá zůstatky splatných i dosud nesplatných otevřených předpisů a vylučuje budoucí období, uhrazené, předplacené, stornované a nulové předpisy. Po splatnosti znamená splatnost před dnešním pražským dnem. Předpis splatný dnes je ve lhůtě. Celkový dluh je součet obou košů. Volný kredit není úhradou konkrétního předpisu. Přehled nejprve filtruje `displayedCustomers` a až poté stránkuje. Současné horní souhrny sčítají všechny agregované zákazníky bez textového filtru. Existuje pomocná funkce pro CSV bez připojené akce. [Přehled](../src/components/views/DashboardView.tsx) · [Výpočet](../src/utils/financeUtils.ts) · [Pomocný export CSV](../src/utils/exportUtils.ts)

**Minimální rozsah a umístění.** Do lišty tabulky Zákazníci přidat **Exportovat do Excelu**. Jeden řádek na dlužníka odpovídá každodennímu přehledu a zabraňuje dvojímu počítání. Použít všechny dlužníky z aktuálního výsledku filtru před stránkováním. Pro stav Zaplacené nebo prázdný výsledek zobrazit nedostupnou akci s vysvětlením. Po aktivaci filtru „Po splatnosti“ zahrnout dlužníky s nenulovým dluhem po termínu a ponechat oddělené obě částky tak, jak je počítá jejich řádek v UI. Částky uložit jako číselné buňky, VS jako text, uživatelské názvy a poznámky jako textové buňky. Kontakty vynechat v první verzi. Přehled po předpisech dává smysl jako pozdější druhý list až po potvrzení potřeby obsluhy.

| Zákazník | VS | Po splatnosti Kč | Ve lhůtě Kč | Dlužno celkem Kč |
|---|---|---:|---:|---:|
| Jana Nová | 001234 | 600 | 300 | 900 |

Výstup ponese datum a čas sestavy v pásmu Europe/Prague a popis filtru. Navrhuji samostatné oprávnění `debtors.export` s předpoklady `overview`, `customers.read` a `schedules.read`. Výchozí oprávnění má Správce; Uživatel a vlastní role je získají po schválení podle náplně práce. Pokud vznikne serverový export, stejné oprávnění vynutit na API.

**Ověření a akceptace.** Doplnit viditelný součet filtrovaných řádků v liště či patičce tabulky a porovnat jej s XLSX po otevření. Testovat více stránek, hledání, dlužníka s částkou po splatnosti i ve lhůtě, splatnost dnes, částečnou úhradu, jednorázový odkup, storno a budoucí předpis. Shoda po jednotlivých zákaznících i v součtech v celých Kč. Ověřit počáteční nuly VS, čitelnost v Excelu a odmítnutí nepovolené role.

## 4. Zbývající podmínky pro ostré spuštění

| Kdy | Podmínka | Důkaz k uzavření |
|---|---|---|
| Před spuštěním | Přímý prodej nového kusu | V cílovém kandidátovi: stav prodáno, hotovost vytvoří jediný uhrazený předpis, alokaci a PPD. Převod vytvoří jediný otevřený předpis. Neplatná vazba ponechá původní stav. Stejný požadavek se přehraje bez duplikace. |
| Před spuštěním | Historický PPD | Shodné položky původního a opakovaného tisku po přejmenování zařízení, nový PPD používá nový stav. Starý doklad bez uložených položek výslovně označí chybějící původní údaje. |
| Před spuštěním | Identita zákazníka | Částečná rozporná změna vrátí čitelnou 400. Platná změna se shoduje v seznamu, detailu, hledání a novém PPD. Již vydaný doklad zachová původní identitu. |
| Před spuštěním | Přesný obraz, migrace a zálohy | Verze obrazu s otiskem, úspěšná migrace kopie cílové DB a HTTPS kontrola. Z odděleného úložiště prokazatelná obnova, shoda součtů, doručené upozornění a provedený nácvik návratu. |
| Před spuštěním | Runtime závislosti | Audit lockfilů cílového obrazu a oprava vysokého nálezu či doložené posouzení a schválení konkrétního zbytkového rizika. |
| Před používáním bankovní rutiny | Reprezentativní výpis | Anonymizovaný výpis cílové banky se srovnanými počty, částkami a duplicitami. |
| Jen při převodu existujících dat | Prvotní import | Schválené mapování ze skutečného vzorku, bez blokujících odchylek, úplná rekonciliace po zkušebním importu a opakování bez duplicit. |
| Může počkat | XLSX export a karta záloh v Nastavení | Pokud první směna zvládne práci přes Přehled a provoz má dohled nad zálohami mimo aplikaci. Po schválení platí akceptační zkoušky z oddílů výše. |

Oprava a lokální ověření v izolaci uzavírají reprodukce v pracovním kandidátovi. Test prodeje v prohlížeči používá existujícího zákazníka. Současná obsluha založení nového kupujícího a nahrání příloh volá jako samostatné kroky, takže atomické ověření se vztahuje na prodej zařízení a jeho finanční zápisy. Důkaz release zůstává podmíněn nasazením stejné verze do cílového prostředí a splněním provozních bodů.
