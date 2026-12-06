# Opravy z plného auditu DEV

Pořadí je **1 → 2 → 3 → 4 → 5 → 6**. Každý blok pošli do samostatného chatu. Další blok pošli po dokončení kontrol předchozí etapy a dopsání jejího záznamu do `docs/WORKLOG.md` na stejné větvi. Pokud předchozí etapa zaznamenala otevřený problém, který přímo brání dalšímu kroku, vyřeš nejdřív tuto závislost. Ostatní nálezy zůstávají evidované.

## 1. Oprávnění, validace a účty

```text
Pracuj v živém checkoutu aplikace pay.raulcto.dev /home/coder/rental-dev-unified na větvi feat/rental-dev-unified. Změny v src/ se projeví na veřejném DEV a úpravy v server/src/ restartují API. Ověř Git root, větev, HEAD a git status --short. Přečti AGENTS.md, docs/CURRENT_STATE.md a docs/ARCHITECTURE.md. V docs/WORKLOG.md najdi „Sjednocení DEV a auditních oprav“. Zachovej existující práci a aktuální ZIP zálohy, obnovu, XLSX a dávkové nahrávání dokumentů. Výjimkou pro zálohy a dokumenty je jen potvrzená závažná chyba. Opravy a ověření prováděj na této větvi. Při ručním ověření proti živému API prováděj pouze čtecí kontroly, zápisy patří do vlastní syntetické DB audit_*. Neměň aplikované migrace, nespouštěj db:generate ani db:seed. Bez samostatného pokynu neměň provozní konfiguraci, nespouštěj živé migrace ani nepublikuj Git změny.

Potvrď na této větvi a oprav A-01/A-02, B-01/B-04/B-10/B-11 a příslušné P2. Zkontroluj serverovou validaci souborů a oprávnění k metadatům, stažení a vazbám v obou úložištích. Zachovej stávající upload UI i archivní kompatibilitu. Sjednoť pravidla pro vnořené údaje zákazníků, pronájmů, zařízení, předpisů, alokací, plateb a náhledu GPC, včetně odpovědí na neúspěšnou mutaci. Projdi admina, Uživatel a omezenou vlastní roli. Ošetři nevalidní UUID a rozsahy kurzorů, nepovolené mutace archivovaných/prodaných záznamů, citlivé účetní volby pro neadminy, 2FA a povýšení účtů. Prověř retry, citlivá data v idempotenci, náhled GPC a aktuální kompatibilní aktualizace zámků závislostí. Staré závěry k zálohám pouze porovnej se současným ZIP tokem. U závažné reprodukované chyby proveď nejmenší opravu odpovídající příčině. U veřejného DEV neprováděj bezpečnostní pokusy ani živé operace se zálohami.

Ověř serverové TypeScript a test:audit v izolaci, při změnách klienta i lint/build. Zapiš do konce docs/WORKLOG.md „Audit DEV 1/6“ s jednotlivými nálezy, stavem, kontrolami a předáním pro finanční etapu. Číslo případné nové migrace vezmi z aktuálního žurnálu. 0034 je už obsazená přímým prodejem.
```

## 2. Peníze, pronájmy, PPD/VPD a import

```text
Pracuj v živém checkoutu aplikace pay.raulcto.dev /home/coder/rental-dev-unified na větvi feat/rental-dev-unified. Změny v src/ se projeví na veřejném DEV a úpravy v server/src/ restartují API. Ověř Git root, větev, HEAD a git status --short. Přečti AGENTS.md, docs/CURRENT_STATE.md, docs/ARCHITECTURE.md a v docs/WORKLOG.md položky „Sjednocení DEV a auditních oprav“ a „Audit DEV 1/6“. Zachovej ZIP zálohy, obnovu, XLSX a aktuální dávku dokumentů. Při ručním ověření proti živému API prováděj pouze čtecí kontroly. Peněžní a zápisové testy prováděj jen v syntetické DB audit_*. Neměň aplikované migrace, nespouštěj db:generate ani db:seed. Bez samostatného pokynu neměň provozní konfiguraci, nespouštěj živé migrace ani nepublikuj Git změny.

Potvrď a řeš A-03 až A-08, B-02/B-03/B-05 až B-09 a příslušné P2/P3. Přímý prodej už má 0034 a vlastní zdroj předpisu. Ověř skutečný průchod prodejem skladového kusu a odkup pronájmu. Prověř neměnnost položek PPD a původních částek po přejmenování zařízení, zkrácení pronájmu a stornu, číslování dokladů, datum platby a zachování VPD. Oprav duplicitní zpracování skupin v /finance/allocations, účetní období ODKUP podle splatnosti, ukončení krátkého pronájmu v měsíci jeho vzniku, odpárování včetně osiřelé vazby na zákazníka a rozdělení částečné úhrady s kreditem. Pokryj zkrácení i prodloužení pronájmu, zaúčtování aktuálního měsíce, odpis do nuly, zápočty a vrácení kreditu i rozdíl mezi náhledem a uložením. Použij celé koruny v UI a money.ts v účetních výpočtech. Zkontroluj konflikt IČO a uložení jména. U GPC prověř příjmy/storna a ignorované záznamy, kódování, velké výpisy, duplicitu, řešení konfliktů a konzistentní zaokrouhlení. Pro neplatný formát použij jen stručné české vysvětlení „Soubor nemá platný formát bankovního výpisu GPC.“ Bez návodu k exportu z banky.

Ověř serverové TypeScript a test:audit. Prokaž shodu částek, historie, storen a opakovaných požadavků na syntetických scénářích. Přidej „Audit DEV 2/6“ na konec docs/WORKLOG.md a uveď změny kontraktů pro další etapu.
```

## 3. Stav frontendu, exporty, sdílené překryvy a kritické formuláře

```text
Pracuj v živém checkoutu aplikace pay.raulcto.dev /home/coder/rental-dev-unified na větvi feat/rental-dev-unified. Změny v src/ se projeví na veřejném DEV a úpravy v server/src/ restartují API. Ověř Git root, větev, HEAD a git status --short. Přečti AGENTS.md, docs/CURRENT_STATE.md, docs/DESIGN_RULES.md, design.md a v docs/WORKLOG.md „Sjednocení DEV a auditních oprav“ a „Audit DEV 2/6“. Zachovej dosavadní práci, ZIP zálohy, obnovu, XLSX a současný vzhled a chování dávky dokumentů. Při ručním ověření proti živému API prováděj pouze čtecí kontroly. API zápisy testuj na syntetických datech. Bez samostatného pokynu neměň provozní konfiguraci, nespouštěj živé migrace ani nepublikuj Git změny.

Potvrď a řeš A-09/A-10/A-11, C-01 až C-05, D-07 a související P2/P3. Ověř pády a validaci kupní ceny, zachování adresy při editaci zákazníka, volbu role v aktivaci účtu a blokování reautentizace překryvem. Stav pronajatého zařízení musí být správný i bez práva číst zákazníky. Prověř klientské DTO, obnovu stavu po změně pronájmu/prodeji/odkupu, skládání alokací, souběh požadavků, klíče pro bezpečné opakování a návrat do správného detailu. Pokryj úhrady kreditem a jejich datum/metodu, české skloňování, telefon a hrany párovacích návrhů. Zachovej aktuální XLSX dlužníků, zařízení a plateb. Porovnej rozsah exportu s filtry, storna se součty a zakázané údaje s oprávněními. Ověř, že interní IČO fyzických osob nevychází na PPD/VPD. U souběžných drawerů, tisku a potvrzení ověř klik mimo, Escape a návrat fokusu. Zachovej styl překryvů podle DESIGN_RULES.

Spusť lint/build a relevantní syntetické scénáře včetně klávesnice, dvojího odeslání, výpadku relace a tisku. Přidej „Audit DEV 3/6“ s ověřenými scénáři a výsledky na konec docs/WORKLOG.md.
```

## 4. Drawery a každodenní práce na hlavních obrazovkách

```text
Pracuj v živém checkoutu aplikace pay.raulcto.dev /home/coder/rental-dev-unified na větvi feat/rental-dev-unified. Změny v src/ se projeví na veřejném DEV a úpravy v server/src/ restartují API. Ověř Git root, větev, HEAD a git status --short. Přečti AGENTS.md, docs/CURRENT_STATE.md, docs/DESIGN_RULES.md, design.md a záznamy „Audit DEV 2/6“ a „Audit DEV 3/6“ v docs/WORKLOG.md. Zachovej ZIP zálohy, obnovu, XLSX a nejnovější dávku dokumentů včetně výběru kategorie, pronájmu a stahování. Do dokumentů zasáhni jen při potvrzené závažné chybě. Syntetické scénáře s uložením prováděj v izolaci. Bez samostatného pokynu neměň provozní konfiguraci, nespouštěj živé migrace ani nepublikuj Git změny.

Projdi D-01 až D-06, E-01 až E-05, odpovídající P2/P3 a původní PDF-1 až PDF-8. Přehled, Zákazníci, Zařízení, Předpisy, Platby a Import ověř od seznamu přes detail a akci až po úspěch a chybu. U zákazníků ověř výchozí Aktivní, Neaktivní, Archivovaní, Všechny stavy a soulad dlaždic, hledání, filtru, tabulky a XLSX. Při opakovaných pronájmech přiřaď dluh konkrétnímu nájmu. Ověř odpuštěné předpisy, stornovaný kredit, nealokovanou platbu bez falešného potvrzení, částečné párování, předvýběr zákazníka, zámky odeslání a obnovu stavu po 409. U importu zahrň rozpracovaný náhled, konflikt a roli pouze pro náhled. Neplatný GPC jen vysvětli, bez návodu k bance. Porovnej výběr zákazníka/zařízení s tím, co se skutečně uloží, a validuj nahrazení vybraného záznamu textem. Ověř první předpis a přeplatek, editaci a archivaci zařízení, ukončení/odkup, vazbu nápovědy a chyb na pole. Ověř klávesnici, spodní okraj nabídky, krátký mobil, klik mimo a ochranu rozepsaných hodnot.

Spusť lint a dotčené syntetické prohlížečové scénáře. Ověř oddělený filtr období předpisů a přijatých plateb a zahrnutí starších dluhů do aktuálních pohledávek. Přidej „Audit DEV 4/6“ na konec docs/WORKLOG.md.
```

## 5. Nastavení, navigace, přístupnost a responzivita

```text
Pracuj v živém checkoutu aplikace pay.raulcto.dev /home/coder/rental-dev-unified na větvi feat/rental-dev-unified. Změny v src/ se projeví na veřejném DEV a úpravy v server/src/ restartují API. Ověř Git root, větev, HEAD a git status --short. Přečti AGENTS.md, docs/CURRENT_STATE.md, docs/DESIGN_RULES.md, design.md a záznamy „Audit DEV 3/6“ a „Audit DEV 4/6“ v docs/WORKLOG.md. Zachovej ZIP zálohy, obnovu, XLSX a současnou dávku dokumentů. Při ručním ověření proti živému API prováděj pouze čtecí kontroly. Syntetické zápisy prováděj v izolaci. Bez samostatného pokynu neměň provozní konfiguraci, nespouštěj živé migrace ani nepublikuj Git změny.

Potvrď a řeš F-01 až F-03 a příslušné P2/P3. /login už existuje. Ověř navigaci po přihlášení i odhlášení, návrat z detailu, fokus po zavření mobilního menu, expiraci relace z Mého účtu a krátký viewport reautentizace. Prověř jednorázové heslo při selhání refresh, obnovení účtu, odebrání role, rozpracovaný editor rolí, provozní pravidla po uložení a Důležité změny při souběhu filtrů a načítání starších položek. V auditu ověř hranice stránek přes celou událost, starší události a oprávněný proklik. Zkontroluj překryvy CSS, kontrast, názvy ovladačů, pořadí fokusu, toast, prázdné a chybové stavy, tisk a dotykové cíle. Zálohy a dokumenty otestuj regresně bez změny vzhledu. Projdi krátký mobil, 390 px, 1280–1363 px, FHD a QHD, světlý a tmavý režim.

Spusť lint/build a dotčené scénáře. Uveď skutečně použité ověřovací nástroje a výslovně uveď případnou nedostupnost cloudcli-browser. Přidej „Audit DEV 5/6“ na konec docs/WORKLOG.md.
```

## 6. Integrovaná regrese a uzavření plánu

```text
Pracuj v živém checkoutu aplikace pay.raulcto.dev /home/coder/rental-dev-unified na větvi feat/rental-dev-unified. Změny v src/ se projeví na veřejném DEV a úpravy v server/src/ restartují API. Ověř Git root, větev, HEAD a git status --short. Přečti AGENTS.md, docs/CURRENT_STATE.md, docs/ARCHITECTURE.md, docs/DESIGN_RULES.md, design.md a záznamy „Audit DEV 1/6“ až „Audit DEV 5/6“ v docs/WORKLOG.md. Zachovej ZIP zálohy, obnovu, XLSX a aktuální dávku dokumentů. Živé API používej ke čtecím kontrolám a ověř, že web obsluhuje tento checkout. Zápisy včetně obnovy ZIPu zkoušej výhradně v oddělené syntetické instanci. Bez samostatného pokynu neměň provozní konfiguraci, nespouštěj živé migrace ani nepublikuj Git změny.

Projdi otevřené potvrzené P2/P3 z předchozích etap a oprav regrese v rámci plánu. Spusť lint/build, serverové TypeScript, test:audit a syntetické UI sady podle aktuálních skriptů a endpointů. Ověř celou cestu nájem → předpis → hotovost nebo GPC → párování → kredit/přeplatek → doklad → storno nebo ukončení → historie včetně chyby, opakování, rolí, mobilu a tisku. Ověř také samostatný prodej, tři stavy zákazníků, XLSX, přístup k dokumentům s vazbou na každý soubor a izolovanou obnovu ZIPu. Požadavek na GPC stále znamená stručné vysvětlení neplatného formátu, bez návodu k bance. V dokladech ověř historická data a tisk, v auditu stopu operací a funkční prokliky bez údajů nad rámec oprávnění.

Na konec docs/WORKLOG.md přidej „Audit DEV 6/6“. Uveď pokrytí PDF-1 až PDF-8 a A–F, stav každého významného nálezu, výsledky kontrol, přeskočené scénáře a zbývající blokátory. Uveď skutečný HEAD prověřeného checkoutu a stav veřejného DEV zvlášť. Provozní verdikt opři o ověřené chování.
```
