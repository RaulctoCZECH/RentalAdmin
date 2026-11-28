# Provoz ověřené verze

Tato verze je určena pro interní práci správců. Role pokladníka není povolená a veřejná registrace je uzavřená. Účty přiděluje provozovatel přes `server/ops/admin.mjs`. Zadávají, účtují a zobrazují se pouze celé koruny. Poměrné nájemné i částky z bankovního výpisu se zaokrouhlují na nejbližší Kč, od poloviny nahoru. Ruční desetinné částky API i databázové kontroly odmítají. Bankovní řádky, které se zaokrouhlí na nulu, se neúčtují; původní zdrojový řádek ostatních plateb zůstává pro audit a detekci duplicit.

## Příprava produkce

Vývojový Vite server není produkční nasazení. Před přepnutím provozu zastavte zápisy, vytvořte ověřenou zálohu a zaznamenejte identifikátor aktuálního obrazu. Neprovádějte tento postup souběžně s běžnou prací uživatelů.

1. Zajistěte dostatek místa pro DB, obnovu její úplné kopie a sestavení obrazu. Obnova je skutečný druhý exemplář DB. Na tomto hostiteli už sestavení jednou vyčerpalo disk; před dalším sestavováním kontrolujte `df -h`.
2. Připravte tajné hodnoty mimo repozitář: `DATABASE_URL`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, samostatné náhodné `COOKIE_SECRET`, `JWT_SECRET`, `TOTP_ENCRYPTION_KEY` a `BACKUP_KEY`. První tři aplikační klíče mají alespoň 43 znaků; `BACKUP_KEY` je 32 náhodných bajtů zakódovaných base64. Hodnoty nevkládejte do argumentů příkazů, dokumentace ani logů. Soubor prostředí má oprávnění 600. Zálohovací klíč uchovávejte odděleně od archivů, jeho ztráta znemožní obnovu. Zachovejte také klíč TOTP pro obnovené účty.
3. Nastavte `CORS_ORIGIN` na přesný HTTPS původ aplikace (bez koncového lomítka). TLS ukončuje reverzní proxy. Databáze nemá v produkčním Compose veřejný port a aplikace se váže pouze na loopback hostitele.
4. Sestavte `docker compose build app`, spusťte `docker compose up -d postgres`. Použijte explicitní soubor prostředí pomocí `docker compose --env-file <soukromý-soubor> ...` nebo předem připravené proměnné procesu; nepoužívejte ukázková hesla.
5. Migrace lze spustit před startem HTTP serveru: `docker compose run --rm --no-deps app node --input-type=module -e "import {runMigrations} from './dist/db/runMigrations.js'; import {closeDatabase} from './dist/db/index.js'; await runMigrations(); await closeDatabase();"`. Aplikované SQL neupravujte. `db:generate` a `db:seed` nepoužívejte.
6. Zřiďte nebo rotujte správce: `node ops/admin.mjs` ve složce `server/` (v obrazu totéž přes `docker compose run`). V prostředí procesu předejte `ADMIN_OPERATION=create` nebo `rotate`, `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD`. Pro Compose jednorázově předejte názvy proměnných pomocí `run -e ADMIN_OPERATION -e ADMIN_EMAIL -e ADMIN_NAME -e ADMIN_PASSWORD ...`, jejich hodnoty zůstávají v prostředí. Rotace zruší staré relace a zachová nastavení 2FA. Účty s neověřeným heslem nebo bez jména blokují produkční start.
7. Spusťte `docker compose up -d app backup`. Zálohovací služba má k DB oprávnění vytvořit a odstranit vlastní databázi obnovy. Aplikace a služba záloh běží jako `node`, s kořenovým filesystémem pouze pro čtení a sdíleným trvalým svazkem `backups`.
8. Doplňte skutečné údaje společnosti. Spusťte `docker compose exec app node ops/readiness.mjs`. **Pro přepnutí provozu musí vrátit `passed:true`**, nikoli pouze HTTP health. Zkontrolujte přihlášení, skutečného vystavitele dokladu a obnovu relace na výsledné HTTPS adrese.

## Zálohy a obnova

`npm --prefix server run backup` vytvoří zašifrovaný konzistentní PostgreSQL archiv. Vyžaduje `BACKUP_KEY`, absolutní `BACKUP_DIR`, `DATABASE_URL` a klientské nástroje PostgreSQL 16. Lokálně lze použít `PG_CLIENT_CONTAINER=rental_postgres`; produkční obraz obsahuje potřebné klienty.

Služba `backup` vytvoří po startu první kopii a další o sedm dní později. Šifrovaný provozní archiv a ruční ZIP vycházejí ze stejného snímku databáze. ZIP obsahuje `database.dump` a `manifest.json` s velikostí, SHA‑256, počty a účetními agregáty. Správce jej stáhne v **Nastavení → Zálohy**. Stažení evidují Důležité změny. ZIP obsahuje čitelná citlivá data a patří do soukromého umístění. Server zpřístupní novou kopii až po obnově právě tohoto ZIPu, odstraní předchozí ruční ZIP a uchová až 14 šifrovaných provozních archivů. Chyba před dokončením obnovy ponechá poslední dostupný soubor.

- `BACKUP_VERIFY_DATABASE_URL` určuje ověřovací PostgreSQL s právem vytvořit a odstranit dočasnou DB. Bez hodnoty použije plánovač samostatnou dočasnou DB na serveru zdroje.
- `BACKUP_REMOTE` a `BACKUP_RESTORE_REMOTE` určují zapisovací a čtecí rclone vzdálený kořen ve stejném odděleném úložišti. Složka `weekly` přijímá šifrované archivy a manifesty. Po přenosu se dvojice skutečně stáhne čtecí identitou, zkontroluje se SHA‑256 proti původnímu archivu a obnoví se do nové DB. Konfiguraci předejte v soukromém adresáři `BACKUP_RCLONE_CONFIG_DIR`; retenci vzdálených souborů nastavte politikou úložiště.
- `BACKUP_ALERT_URL` je volitelný HTTPS webhook pro selhání. Volitelný `BACKUP_ALERT_TOKEN` se přenáší jako Bearer. Ověřte doručení ke konkrétně určenému provozovateli. Bez endpointu je selhání patrné v Nastavení a v provozním logu.
- Vložené přílohy jsou v databázovém archivu a jejich otisk se porovnává při obnově. U odkazů mimo DB ověřte konkrétní původní úložiště a jeho vlastní zálohy. Po obnově otevřete vzorek dokumentů a zkontrolujte dostupnost externích odkazů.

Samostatná obnova do nové DB: `node ops/backup.mjs restore <soubor.zip> restore_<novy_nazev>`. Pro starší šifrovanou kopii použijte soubor `.backup`, jeho původní manifest a příslušný `BACKUP_KEY`. ZIP klíč nevyžaduje. Obnovujte pouze vlastní důvěryhodný archiv na izolovaném PostgreSQL. Ověřte shodu počtů, účetních součtů a příloh, potom spusťte odpovídající verzi aplikace. Přepnutí živého připojení je oddělený provozní krok.

## Kontrola a oprava historických vyúčtování

`npm --prefix server run finance:review` je pouze čtení. Nabízí jen záznamy, u nichž rozdíl mezi alokacemi a zaplacenou částkou přesně odpovídá už existujícímu neadresnému kreditu. Vypíše počet a hash konkrétního plánu, bez osobních údajů.

Po výslovném schválení datové opravy, s aktuální ověřenou zálohou a `RECONCILE_PLAN_HASH` odpovídajícím právě zkontrolovanému plánu lze použít `npm --prefix server run finance:review -- --apply`. `BACKUP_DIR` musí ukazovat na ověřenou zálohu. Oprava atomicky sníží čisté alokace, uchová původní hrubé částky dokladů a přiřadí existující kredit původním platbám. **Zůstatek kreditu se nemění.** Auditní události zůstávají v DB. Jiný nebo mezitím změněný plán se odmítne. Nesoulady bez jednoznačné evidence se automaticky neopravují.

Účetní rovnost předpisu je: zaplaceno = aktivní alokace plateb + čisté zápočty kreditu. Zrušené pokladní doklady nejsou aktivní úhradou. Odpuštění či zrušení předpisu vrací dřívější úhrady do kreditu. Ruční vyrovnání spotřebovává skutečný kredit; nevytváří fiktivní bankovní příjem.

## Návrat verze

Migrace 0027/0028 přidávají sloupce a tabulky; 0029 přidává kontroly celých korun; nevracejí ani nemažou historické záznamy. Starou verzi účetních cest po použití nových realokací nespouštějte nad novými daty. Při regresi zastavte zápisy, obnovte poslední ověřený archiv do nové DB, porovnejte součty a přepněte aplikaci společně s odpovídajícím obrazem. Obnova staršího archivu zahodí novější zápisy v přepnutém provozu; vyžaduje jejich evidenci a rozhodnutí provozovatele.
