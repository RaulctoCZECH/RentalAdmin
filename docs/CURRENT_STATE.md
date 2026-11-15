# Aktuální stav projektu

**15. 11. 2026 – VS patří zákazníkovi:** nový pronájem i nový předpis přebírají symbol zákazníka, změna symbolu srovná jeho aktivní pronájmy. Vystavené předpisy zůstávají. Formuláře zařízení už samostatný VS nezadávají. Existující řádky pronájmů se hromadně nepřepisovaly. Lint, server TypeScript a izolované testy 66/66 prošly. Prohlížečové ověření neproběhlo, cloudcli-browser není dostupné.

**14. 11. 2026 – korekce skutečně jednotného detailu:** odstraněna Správa platby otevírající druhý podobný dialog. Storno/odpárování je přímo u úhrady s potvrzením uvnitř společného detailu. Číslo předpisu a platby jsou jasně popsané; datum úhrady pochází z transakce, nikoli importu alokace. Lint/build, izolované testy 64/64 a 6 UI kontrol prošly. Žádný reset databáze ani změna reálných dat.

**14. 11. 2026 – audit a opravy karty zákazníka:** přehled předpisů má jedinou částku, tabulky společnou hustotu; PPD jsou dostupné i u kreditních příjmů a historických alokací. Kreditní kniha používá stabilní stavy/cache; editace je drawer s no-op uložením bez API zápisu a bez velkého success banneru. Lint/build, 8 jednotkových a 31 společných UI kontrol prošlo, editor navíc 5+2. [Nálezy, opravy a omezení](CUSTOMER_CARD_AUDIT_2026-11-14.md). Backend ani reálná data se neměnily.

**14. 11. 2026 – společný detail zaplaceného předpisu a úhrad:** plně přiřazená platba k jednomu zaplacenému předpisu otevírá stejný dialog z obou záložek. Poznámky, příjemce hotovosti a existující náhled dokladu jsou přímo u úhrad; rozdělené platby, kredit a storno si ponechávají vlastní detail. Frontend lint/build, 4 cílené jednotkové testy a 5 syntetických browser kontrol prošly. Backend ani finanční zápisy se neměnily.

**10. 11. 2026 – přímé detaily předpisů a plateb:** přehled předpisů bez rozbalovacího mezikroku, FV a VS nahrazeného způsobem úhrady. Detail předpisu je kompaktní; poslední úhrada se odvozuje z platných alokací. Platební řádek otevírá detail se souvisejícími předpisy, plnou poznámkou a náhledem existujícího dokladu. Jména příjemce/stornujícího se dohledávají v auditu a účtech, jinak „Neznámý uživatel“; UUID se v těchto postupech nezobrazují. Lint/build/server TypeScript, izolované testy **59/59** a syntetické UI **13/13 + 9/9** prošly.

**10. 11. 2026 – historie plateb zákazníka:** storna jsou tlumeně odlišena; ruční odpisy se zobrazují jako samostatné nepeněžní události s částkou a důvodem z neměnného auditu. Automatické zrušení po ukončení se nevydává za ruční odpis. Finanční zápisy se neměnily; lint/build/server TypeScript a izolovaná sada **55/55**, syntetické UI **13/13** prošly.

**10. 11. 2026 – účtování pouze do aktuálního měsíce:** na žádost vlastníka zrušena volba budoucích předpisů a horizont „aktuální + 1“. UI i API dovolují nové úhrady/předpisy nejvýše za aktuální měsíc (Praha); přeplatek zůstává kreditem. Zpracování měsíce automaticky použije dostupný kredit i na dříve existující předpis tohoto měsíce, zachovává prioritu starších dluhů a neopakuje odpočet. Historická data a migrace zachovány. Frontend lint/build, server TypeScript a izolované `test:audit` **53/53** prošly; syntetické UI **2/2** a T3 kontrola odstranění budoucích voleb. Tento cílený výsledek nemění širší finanční/provozní verdikt níže.

**10. 11. 2026 – pracovní redesign:** necommitnuté změny na `feat/cobalt-dusk-workbench`: zákazník 7:3, interaktivní KPI, combobox kategorií, přiřazení a pokladna jako boční panely, bilanční patičky. Build a TypeScript prošly; cílené lokální syntetické UI 8/8. MCP vizuální ověření ani úplná regrese nejsou potvrzené. [Rozsah a omezení](HALLMARK_WORKBENCH.md). Finanční verdikt níže se nemění.

**10. 11. 2026 – cílené dokončení UX kategorií, plateb a QHD:** na `feat/hallmark-cobalt-dusk-polish`, necommitnuto. Výběr kategorií oddělen od správy, opraveno opětovné přidání odebraného názvu; zjednodušeny platební formuláře, QHD shell drží navigaci u kraje a obsah/hlavičku s limitem 1760 px. Nezávislá revize **SHIP**, 0 materiálních nálezů v těchto postupech: 8 kategorií, 4 krátké platební scénáře, 4 fokusové kombinace, 6 desktopových rozměrů/témat a mobilní navigace. Lint/build/Hallmark prošly, základní regrese 27/27. Lokální Chromium a syntetická data; cloudcli-browser a živé finanční zápisy neověřeny. [Aktuální UX evidence](HALLMARK_WORKFLOW_RECHECK.md), [předchozí široká matice 72 route/78 modal kombinací a opravy](HALLMARK_FINISH_AUDIT.md). Původní finanční/provozní verdikt se nemění.

**9. 11. 2026 – UI Cobalt × Dusk + Second Pass Polish:** základní redesign commitnut na větvi `feat/hallmark-cobalt-dusk` (`6a5371e`), navazující 1. a 2. průchod UI/UX polishe je na větvi `feat/hallmark-cobalt-dusk-polish` (necommitnuto, běží v dev prostředí). Sjednocený systém všech modálních dialogů, přepracovaná kompozice detailu zákazníka i detailu zařízení ve stylu Stripe Dashboard, vyčištěná správa dokumentů, hotovostní platby, přiřazení/odkup/ukončení pronájmu, sjednocené stavové odznaky a prázdné stavy. Frontend `tsc --noEmit` (`npm run lint`), statický Hallmark (`0 FAIL, 0 REFLEX, 0 WARN`, `kept: 8/8, 7/7, 400/400`) a 27 lokálních Playwright kontrol v 5 režimech (`density`, `modals`, `dropdown`, `dark`, `audit`) proti Vite dev serveru prošly bez zápisů do API. [Rozsah a evidence](HALLMARK_REDESIGN.md). Níže uvedený finanční/provozní verdikt se tím nemění.

Nový nezávislý recheck **15. 10. 2026: NO-GO** pro finanční, funkční, UI/UX i ostrou provozní připravenost testovaného DEV. Rozhodující nález **RC-01/P0**: bankovní příjem 823 Kč po ukončení s odpuštěním vytvoří kredit 1 646 Kč; reprodukováno přes UI i API pouze v izolaci. Současná živá DB má 1 nesoulad alokací na syntetickém importu. Původní technické GO tím není znovu potvrzeno. [Nový report a podmínky](../audit/pre-production-recheck-2026-10-15/AUDIT_REPORT.md), [matice všech 48 PP](../audit/pre-production-recheck-2026-10-15/REGRESSION_MATRIX.md).

- Nově prošly frontend/server TypeScript, 49/49 izolovaných testů a skutečná obnova původní zálohy; existující sada nekryje RC-01. Aplikační kód se při rechecku neměnil.
- **Po opravách RC1015 (15. 10. 2026, 20:50 UTC):** lint a server `tsc` úspěšné, izolovaný `test:audit` **52/52** (nutné `PG_CLIENT_CONTAINER=rental_postgres`, jinak selže jediný test zálohy kvůli chybějícímu `pg_dump`), UI regrese v izolaci **12/12** ([skript](../audit/pre-production-recheck-2026-10-15/EVIDENCE/scripts/50_ui_regression_isolated.mjs)). Verdikt GO ještě nebyl vyhlášen: v prohlížeči zbývají předplacené měsíce/přeplatek při ukončení, storno po vyúčtování, vratky a tisk PPD/VPD. Disk 90 % (4,0 GB volných).
- Úklid živých testovacích dat je částečný: C/D archivovány, CUST-020/021 mají aktivní nájmy a finanční vazby. Přesun 850 Kč provedl podle svého následného upřesnění vlastník; je mimo rozsah oprav a nesmí se vracet. Opravy RC nálezů jsou nově zadány, průběžný stav: [PROGRESS.md](../audit/pre-production-repairs-2026-10-15/PROGRESS.md).
- Nasazení zůstává DEV, disk 96 %. Dřívější provozní sada a její omezení: [RELEASE_READINESS.md](../audit/pre-production/RELEASE_READINESS.md); postup nasazení: [OPERATIONS.md](OPERATIONS.md). Níže jsou zachované informace předchozí sady; aktuální verdikt určuje nový recheck.

## Závazná pravidla a schválené zásahy

- Vlastník výslovně požaduje **pouze celé koruny**: bez desetinných míst v zadávání a zobrazení; poměrné nájemné i bankovní zdroj se zaokrouhlují na nejbližší Kč, od poloviny nahoru. Ruční desetinné částky odmítá formulář, API i DB. Toto rozhodnutí nahrazuje předchozí doporučení přijímat haléře.
- Po souhlasu vlastníka opraveny vazby **2 historických vyúčtování**, bez změny kreditních zůstatků. Heslo správce změněno, staré relace odvolány a nové přihlášení ověřeno. Údaje jsou pouze v soukromém souboru mimo repo, nikoli v dokumentaci či výstupech.
- Před migrací omezení na celé Kč zkontrolovány všechny provozní sloupce typu numeric: 0 nenulových desetinných částí; částky nebylo nutné přepisovat.

## Repozitář a migrace

- Aktuální větev `feat/hallmark-cobalt-dusk-polish` (vychází z commitu `6a5371e` na `feat/hallmark-cobalt-dusk`, 9. 11. 2026). Změny finálního UI/UX polishe jsou necommitnuté. Historické auditní snapshoty níže patří předchozím sadám.
- Zachovat cizí rozpracované změny a nástroje mimo aplikaci. Výchozí snapshot sady je soukromě v `/tmp/release-readiness-2w6b8iqm`, dřívější v `/tmp/audit-handoff-kh80g0q9`.
- Starší aplikované SQL včetně 0026 se neměnilo. 0027/0028 přidávají struktury pro účetní historii, doklady a přístup; 0029 kontroly celých Kč. Živý DEV má **30/30 položek journalu**. Tyto aplikované soubory dále neupravovat. Stále chybí snapshot 0026; `db:generate` nespouštět.

## Co je připravené

- Konzistentní vyúčtování, storna, kredit a zápočty; původní částky položek dokladů, serverové řady PPD/VPD a uchování údajů vystavitele/plátce/pokladníka. Funkční vratka a přístup k VPD z kreditní knihy.
- Skutečná šifrovaná záloha a obnova do nové DB s kontrolou součtů, připravená služba pro denní zálohu a ověření obnovy.
- Odvolatelné relace, limity pokusů, šifrované TOTP a jednorázové obnovovací kódy, změna hesla a profilu. Veřejný demo přístup odstraněn. Podporovaná interní verze povoluje správce; pokladnické role a veřejná registrace jsou uzavřené.
- Mobilní navigace, hledání bez diakritiky, přístupné názvy dialogů, klávesnicové otevření záznamů, ochrana rozepsaných formulářů a řešení zániku relace.

| Kontrola předchozí provozní sady (před novým recheckem) | Výsledek |
| --- | --- |
| `npm run lint` | úspěch |
| Emitovaný `npm --prefix server run build` | úspěch |
| Izolované `test:audit`, PostgreSQL 16 | **49/49, 0 přeskočených** |
| `npm audit`, kořen i server včetně dev | **0 známých zranitelností** |
| Docker produkční obraz + Vite build | úspěch, lokální `rental-release:review` |
| Produkční obraz za izolovaným HTTPS | migrace, zřízení správce, konfigurace, relace, CSRF, SPA/API, non-root/read-only a export VPD do A4 PDF ověřeny |
| MCP a funkční UI scénář | desktop i 390 px; celé Kč, odmítnutí desetinného vstupu, kredit, VPD, navigace, dirty form a zánik relace |
| Provozní účetní kontrola | **passed:true**, 0 nesouladů; společnost i účet správce připravené |
| Šifrovaná záloha skutečné DB po schválených změnách + obnova | součty i počty shodné, ověřovací DB odstraněna |

## Provoz a omezení

- `https://pay.raulcto.dev` stále běží z checkoutu přes Vite a `tsx watch`; zdrojové změny jsou viditelné okamžitě. Produkční přepnutí nebylo provedeno, ověřený obraz je lokální. Před ostrým provozem nasadit podle `OPERATIONS.md`, aktivovat zálohovací službu a určit oddělené úložiště zašifrovaných archivů. Cíl ani oprávnění k přenosu nebyly zadány.
- Soukromé archivy `/home/coder/rental-backups`, oddělený klíč `/home/coder/.local/share/rental-ops/backup.key`. Samotná lokální kopie nechrání před ztrátou hostitele. Na běžící DEV nebyl instalován nový plánovač.
- První Docker build vyčerpal disk a zastavil PostgreSQL. Cache a vlastní build artefakty byly uvolněny, DB restartována, API ověřeno a kontroly zopakovány. Před sestavováním kontrolovat volné místo.
- Zápisové testy běžely jen na syntetických `audit_` DB. Vlastní dočasné DB, harness a kontejnery jsou po ověření odstraněné; starší cizí DB a testovací provozní záznamy zůstaly zachované. V reálných obchodních datech se měnily jen výslovně schválené vazby vyúčtování.
- MCP má pevný viewport 1440×900; 390 px bylo vizuálně ověřeno v úzkém testovacím iframe. Neověřeny fyzický telefon/tiskárna, čtečka obrazovky, Firefox/Safari, dlouhodobá zátěž a velmi velké GPC výpisy.
- `db:seed` maže data. Zápisové testy pouze v izolované DB; aplikované migrace neupravovat. Pravidla: [AGENTS.md](../AGENTS.md).
