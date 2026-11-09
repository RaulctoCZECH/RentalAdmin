# Aktuální stav projektu

**9. 11. 2026 – UI Cobalt × Dusk:** redesign na větvi `feat/hallmark-cobalt-dusk` (výchozí HEAD `fd4d6c0`), necommitnuto. Světlý/tmavý/systémový režim, sjednocené obrazovky a dialogy. Frontend lint/build prošly; 33 lokálních Playwright kontrol se syntetickým API a bez skutečných zápisů, Hallmark bez Floor/Reflex nálezů. MCP `cloudcli-browser`, živé obchodní workflow a tisk PPD/VPD v této sadě neověřeny. [Rozsah a evidence](HALLMARK_REDESIGN.md). Níže uvedený finanční/provozní verdikt se tím nemění.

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

- Aktuální větev `feat/hallmark-cobalt-dusk`, výchozí HEAD `fd4d6c0` (9. 11. 2026). Změny UI i předchozí konfigurace skills jsou necommitnuté; commit ani publikace neproběhly. Historické auditní snapshoty níže patří předchozím sadám.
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
