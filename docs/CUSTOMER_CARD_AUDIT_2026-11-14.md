# Audit karty zákazníka – 14. 11. 2026

Rozsah: Pronájmy, Předpisy a odkup, Platby a pokladna, Kreditní kniha, společný detail předpisu/platby a úprava zákazníka. Dvě nezávislé zdrojové kontroly a cílené browser scénáře. Nálezy níže byly potvrzené ve zdrojích; opravené chování se ověřovalo na syntetických datech. Nejde o posouzení celé aplikace pro ostrý finanční provoz.

## Nálezy a opravy

| Priorita | Nález a dopad | Výsledná oprava |
| --- | --- | --- |
| P1 | PPD z přímého hotovostního vkladu do kreditu úplně chyběly: přehled vznikal jen z alokací. | Jedna událost na transakci, včetně kreditního příjmu bez alokací. Částka příjmu pochází z transakce. |
| P2 | Po vyúčtování mohla být úhrada zobrazena jako 0 Kč, přestože PPD má původní kladnou částku; jedna platba mohla být rozdělena do více řádků. | Původní částka transakce, její rozdělení až v detailu. Storno se nezapočítává do souhrnu. |
| P2 | Náhled odmítal starý PPD, jehož skutečné číslo zůstalo jen v alokaci. Ve společném detailu navíc číslo PPD nebylo vidět. | Jeden resolver uloženého čísla: transakce, jinak jediné jednoznačné číslo alokací. Číslo je viditelné u úhrady i v náhledu. Čísla se nevymýšlejí. |
| P2 | Přesměrování z detailu běžné zaplacené platby znepřístupnilo platební akce; prostý odkaz zpět by vytvořil smyčku. | Následná korekce po připomínce vlastníka: společný detail obsahuje přímo storno/odpárování s potvrzením uvnitř. Odkaz „Správa platby“ je odstraněn, běžná zaplacená platba neotevírá druhý podobný detail. |
| P2 | Předpisy zobrazovaly tři částkové sloupce a přirozeně jinak zalamovaly řádky než platby. | Jediný sloupec Částka. Předepsáno/Zaplaceno/Zbývá a částečná úhrada jsou v detailu. Společná základní výška řádku 48 px, stejné řádkování buněk; dlouhý obsah může přirozeně vyžadovat více místa. |
| P3 | Stav „V pronájmu“ opakoval už vybraný filtr aktivních pronájmů. | Stav zařízení z aktivního seznamu odstraněn, stav úhrady zůstává. Informace o důvodu ukončení v historii jsou zachované. |
| P2 | Kreditní kniha při prvním vstupu ukázala prázdnou/starou tabulku před spuštěním loaderu a při návratu se zbytečně znovu načítala. | Data mají vlastníka/verzi zákazníka a zůstatku. První vstup čeká na výsledek, návrat používá cache, změna zůstatku či explicitní retry ji invaliduje. Patička se nevykreslí před připravenými daty. |
| P2 | Editor se nejdřív vykreslil prázdný a po efektu změnil rozměr. Navíc neodpovídal bočním pracovním panelům. | Úprava zákazníka používá stávající drawer s inicializací před paintem. Nový zákazník si ponechal původní modal. |
| P2 | Uložení beze změny volalo aktualizaci a vyvolalo velký success banner s duplicitním přiřazením zařízení. | Porovnání normalizovaných polí a účtů, no-op zavře bez zápisu a bez úspěšné zprávy. Skutečná změna má jen standardní krátký toast. Velký banner i duplicitní akce jsou pryč. |

## Kontrola regresí

- Platba rozdělená mezi zákazníky nesmí navýšit souhrn každému o celou částku: syntetický případ 1 000 Kč → 300/700 Kč ověřuje zákaznické podíly i odpovídající předpis.
- Transakce pro více zařízení/předpisů používá souhrnný popisek; nepřipisuje celou částku prvnímu zařízení.
- Samostatné odpisy zůstávají nepeněžními událostmi, nejsou počítány jako přijaté platby.
- Filtry, přímé detaily, globální volby 5/10/50 s výchozí 5, dirty guard a dostupnost skutečného PPD zůstávají zachované.
- V editoru se porovnává obsah a pořadí účtů, nikoli technická ID; rozepsaný účet je stále chráněn. Odebrání a obnovení stejného účtu na stejném místě může být no-op.

## Ověření a omezení

**Finální výsledky:** frontend lint/build a diff-check úspěšné; 8/8 cílených jednotkových testů; 31/31 společných browser kontrol (1502/1920/390 px, obě témata); navíc editor 5/5 no-op/dirty a 2/2 skutečné syntetické změny. Na desktopu mají předpisy i platby v kontrolované sadě řádky 48 px, na mobilu stejné výšky podle větších dotykových ovládacích prvků. Lokální evidence: `/tmp/customer-card-audit-20261114/complete-ui/report.json`, `/tmp/customer-editor-stable-verified/report.json`, `/tmp/customer-editor-changed-save/report.json` a sousední PNG. Zdrojové jednotkové testy jsou v `server/tests/customerPaymentHistory.test.ts` a `server/tests/paymentPresentation.test.ts`.

Při browser scénářích byly všechny API požadavky zachycené syntetickými fixtures a reálné mutace blokované. Samostatná kontrola změny telefonu použila právě jeden synteticky zachycený PUT, nikoli skutečnou evidenci. Backend, finanční zápisová pravidla ani migrace se neměnily; široká finanční regrese se neopakovala.

Cloudcli-browser není dostupné. T3 preview bylo odhlášené (čekání na tabulku skončilo timeoutem), takže živá karta nebyla ověřena a přihlášení nebylo vyžadováno. Vizuální závěry stojí na lokálním syntetickém Chromiu. První lokální harness měl chybné jméno dialogu, příliš přísnou rovnost rozměrů při animaci a čekal na obecnou patičku před přepnutím panelu; opraveno na správné lokátory a čekání na konkrétní obsah. Jeden další běh prohlížeče byl externě ukončen, proto se finální kontroly spouštěly znovu samostatně.

### Navazující korekce jednotného detailu

Číslo předpisu (`FV-…`) a identifikátor platby (`TX-…`) nejsou stejné údaje a nyní mají odlišné, výslovné popisky. Existující číslo platebního dokladu používá stejný resolver v dialogu i náhledu. Datum úhrady a poslední úhrady vychází z transakce; čas importu/přiřazení alokace se nevydává za datum platby. Oprava nevyžadovala reset DEV databáze.
