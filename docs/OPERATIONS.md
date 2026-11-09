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

Služba `backup` po startu a každých 24 hodin vytvoří archiv, obnoví ho do nové `audit_restore_*` databáze, porovná počty a finanční součty, zruší obnovené relace a odstraní ověřovací DB. Uchovává 14 archivů. Výsledkem úspěšného ověření je soubor `last-verified.json`; kontrola odmítne stáří nad 36 hodin. Neúspěch nahradí pouze provozní hlášení, poslední ověřený stav nepřepisuje. Sledujte zdraví zálohovací služby a volné místo.

Samostatná obnova: ve složce `server/` spusťte `node ops/backup.mjs restore <soubor.backup> restore_<novy_nazev>`. Archiv musí mít vedle sebe manifest `.json`. Cílová databáze musí být nová; existující databáze se nikdy nepřepíše. Ověření autentizace archivu proběhne ještě před vytvořením DB. Obnovené relace jsou odvolané, uživatelé se znovu přihlašují. Po kontrole obnovených dat přepněte připojení v odstávce; automatický přepis provozní DB není podporován.

Lokální archiv na stejném hostiteli nechrání před ztrátou celého hostitele. Provozovatel musí před ostrým provozem zajistit kopírování zašifrovaných archivů a manifestů do schváleného odděleného úložiště a ověřit obnovu odtud. Cíl ani oprávnění k přenosu nebyly zadány. Externí dokumentové odkazy vyžadují vlastní zálohování zdrojového úložiště; dokumenty uložené přímo v DB jsou součástí archivu.

## Kontrola a oprava historických vyúčtování

`npm --prefix server run finance:review` je pouze čtení. Nabízí jen záznamy, u nichž rozdíl mezi alokacemi a zaplacenou částkou přesně odpovídá už existujícímu neadresnému kreditu. Vypíše počet a hash konkrétního plánu, bez osobních údajů.

Po výslovném schválení datové opravy, s aktuální ověřenou zálohou a `RECONCILE_PLAN_HASH` odpovídajícím právě zkontrolovanému plánu lze použít `npm --prefix server run finance:review -- --apply`. `BACKUP_DIR` musí ukazovat na ověřenou zálohu. Oprava atomicky sníží čisté alokace, uchová původní hrubé částky dokladů a přiřadí existující kredit původním platbám. **Zůstatek kreditu se nemění.** Auditní události zůstávají v DB. Jiný nebo mezitím změněný plán se odmítne. Nesoulady bez jednoznačné evidence se automaticky neopravují.

Účetní rovnost předpisu je: zaplaceno = aktivní alokace plateb + čisté zápočty kreditu. Zrušené pokladní doklady nejsou aktivní úhradou. Odpuštění či zrušení předpisu vrací dřívější úhrady do kreditu. Ruční vyrovnání spotřebovává skutečný kredit; nevytváří fiktivní bankovní příjem.

## Návrat verze

Migrace 0027/0028 přidávají sloupce a tabulky; 0029 přidává kontroly celých korun; nevracejí ani nemažou historické záznamy. Starou verzi účetních cest po použití nových realokací nespouštějte nad novými daty. Při regresi zastavte zápisy, obnovte poslední ověřený archiv do nové DB, porovnejte součty a přepněte aplikaci společně s odpovídajícím obrazem. Obnova staršího archivu zahodí novější zápisy v přepnutém provozu; vyžaduje jejich evidenci a rozhodnutí provozovatele.
