# Architektura

Stav k 12. 10. 2026. Co je ověřené v kódu nebo příkazem, je uvedeno bez výhrad; ostatní je označeno „neověřeno“. Hodnoty z `.env` se do dokumentace nepíší.

## Co aplikace dělá

Interní česká webová aplikace „Evidence pronájmů a plateb“: zařízení (zboží k pronájmu), zákazníci, pronájmy, platební předpisy, bankovní platby (import GPC a hotovost/PPD), jejich párování a doklady. Jazyk rozhraní je čeština (`<html lang="cs">`), částky jsou v Kč.

## Technologie

| Vrstva | Použito | Zdroj |
| --- | --- | --- |
| Frontend | React 19, React Router 6, Vite 6, Tailwind CSS 4, lucide-react, TypeScript 5.8 | `package.json` |
| Backend | Fastify 5, Drizzle ORM, `postgres`, Zod 4, `@node-rs/argon2`, `otplib`, TypeScript | `server/package.json` |
| Databáze | PostgreSQL 16 | `docker-compose.yml`, běžící proces |
| Nasazení (živé) | Vite dev server `:3000` + `tsx watch` API `:3001` + Cloudflare tunel `cloudflared` | procesy, `docs/audit-evidence/deployment.json` |
| Nasazení (připravené, nepoužívané živě) | `Dockerfile` (3 fáze), `docker-compose.yml` | soubory |

## Mapa repozitáře

```
/                      kořen = frontend (Vite SPA) + konfigurace
├─ src/
│  ├─ App.tsx          routy (lazy views), toasty, AuthWrapper → AppProvider
│  ├─ api/client.ts    HTTP klient: ApiError, Idempotency-Key, převody DTO
│  ├─ context/         AuthContext (přihlášení), AppContext (veškerá doménová data)
│  ├─ components/
│  │  ├─ views/        stránky: Dashboard, Devices, Customers, Payments, BankImport, Settings, Login
│  │  ├─ modals/       dialogy (18) – párování, hotovost, ukončení pronájmu, dokumenty…
│  │  ├─ common/       ConfirmDialog, FloatingDropdown, TablePagination, CzechDateInput, FileDropzone…
│  │  ├─ ui/           Button, Badge, AsyncState (Loading/Error/Empty), Skeleton, TopProgressBar
│  │  └─ layout/       Sidebar, Header
│  ├─ hooks/           useDirtyForm, dirtyRegistry, useDismiss (focus trap), useBlurValidation, useTableSort
│  ├─ utils/           formatters, financeUtils, statusPresentation, pairingEngine, exportUtils…
│  └─ types.ts
├─ server/
│  ├─ src/index.ts     buildApp(): CORS, cookie, JWT, preHandler autentizace, error handler, /api/health
│  ├─ src/plugins/api.ts  obálka odpovědí + obálka zápisů (idempotence, validace, transakce)
│  ├─ src/routes/      auth, customers, equipment (+alias /api/devices), rentals, finance, documents, billing, bank
│  ├─ src/services/    payment, rentalCreate, rentalUpdate, rentalDocuments, billing, scheduleReconcile, terminationSettlement
│  ├─ src/shared/      contracts.ts, money.ts, documentPolicy.ts – sdílené i s frontendem
│  ├─ src/db/          schema.ts, runMigrations.ts, context.ts, seed.ts, migrate.ts
│  ├─ src/utils/       gpcParser, billingHorizon, errors
│  ├─ drizzle/         SQL migrace 0000–0026 + meta/_journal.json
│  └─ tests/           *.test.ts (node:test přes tsx) a browserAudit*.mjs, runIsolatedAudit.mjs
├─ docs/               dokumentace; audit-evidence/ = důkazy starších auditů
├─ Dockerfile, docker-compose.yml, vite.config.ts, start-dev.js
```

Soubory v kořeni `install-*.py`, `fix-agy-daemon-detection.py`, `test_soubor.txt` k aplikaci nepatří (viz `AUDIT.md`, N-22).

## Odpovědnosti

- **Views** drží prezentaci a lokální stav stránky; doménová data a mutace jdou přes `useApp()` (`AppContext`).
- **AppContext** (`src/context/AppContext.tsx`) při startu načte všechna data, drží je v paměti, volá `apiClient` a po mutacích data znovu načítá. Je největší koncentrací logiky na frontendu.
- **api/client.ts** je jediné místo, kde frontend mluví s API. Převádí řetězcové částky z DB na čísla, přidává `Idempotency-Key` k zápisům (klíč drží v `sessionStorage` pro opakování) a vyhazuje `ApiError`.
- **Routes** přijímají a validují vstup, **services** obsahují doménová pravidla (párování plateb, vytvoření a úprava pronájmu, generování předpisů, vyúčtování při ukončení).
- **shared/** je jediný zdroj Zod schémat, peněžní aritmetiky a politiky dokumentů. Frontend je importuje přímo ze `server/src/shared/…` (kořenový `tsconfig.json` `server` vylučuje, ale importy fungují). Soubory v `shared/` proto nesmí importovat serverové moduly ani Node API.

## Datové toky

**Čtení:** prohlížeč → `GET /api/...` (Vite proxy `:3000` → Fastify `:3001`) → `preHandler` ověří cookie `sessionId` (JWT typu `session`) → route → Drizzle → odpověď `{ success, data, error }`.

**Zápis:** `POST/PUT/PATCH/DELETE` (mimo `/api/auth/*`) projdou obálkou v `plugins/api.ts`:
1. povinná hlavička `Idempotency-Key` (16–128 znaků `A-Za-z0-9_-`), jinak 400;
2. kontrola polí částek a dat (`moneySchema`, `dateOnlySchema`);
3. transakce s `pg_advisory_xact_lock(73190421)` (všechny zápisy jsou sériové) a `app.actor` pro auditní triggery;
4. odpověď se pro stejný klíč a stejný otisk (metoda, URL, tělo) znovu přehraje z `api_idempotency`; jiný otisk dá 409;
5. odpověď se odešle až po `COMMIT`.

**Párování plateb:** import GPC (`bank.ts` → `parse`, `commit`) vytvoří `bank_transactions`; `finance.ts` + `payment.service.ts` je alokuje na `payment_schedules` přes `payment_allocations`. Přeplatek jde do `customer_credit_ledger`. Frontendová heuristika návrhů je v `src/utils/pairingEngine.ts`.

**Migrace:** `buildApp()` při každém startu volá `runMigrations()`. Migrace se evidují po jedné v `drizzle.audit_migrations` s hashem; změněný již aplikovaný soubor způsobí chybu startu. Startování API proti databázi tedy může migrovat.

## Datový model (tabulky)

`users`, `customers`, `customer_bank_accounts`, `equipment`, `rentals`, `documents`, `payment_schedules`, `bank_transactions`, `payment_allocations`, `customer_credit_ledger`, `app_users`, `app_settings`, `api_idempotency`, `audit_events` (`server/src/db/schema.ts`). Pravidla, která z toho plynou:

- Částky: `numeric(12,2)` v DB, haléřová aritmetika přes `bigint` v `shared/money.ts`; na frontendu se zobrazují přes `formatCurrency`.
- Fyzické mazání transakcí a zařízení je zakázané; místo toho se **stornuje** nebo archivuje (FK `ON DELETE RESTRICT`).
- Změny klíčových tabulek zapisují DB triggery do `audit_events`.
- Dokumenty mají v tabulce `documents` sloupec `file_url` (text); způsob uložení obsahu souboru nebyl v tomto auditu ověřen. Limit 10 MB (`documentPolicy.ts`), povolené PDF a obrázky.

## Autentizace

Přihlášení e-mailem/uživatelem + heslo (argon2), volitelně TOTP 2FA. Relace = JWT 7 dní v `httpOnly` cookie `sessionId` (`secure` jen při `NODE_ENV=production`). První registrace je povolena jen dokud neexistuje žádný uživatel. Veřejné cesty: `/api/auth/login`, `/api/auth/register`, `/api/auth/2fa/verify`, `/api/health`. Známá slabá místa viz `AUDIT.md` (N-01 až N-05).

## Příkazy (všechny ověřeny v `package.json`)

Z kořene `/home/coder/workspace`:

| Příkaz | Co dělá | Poznámka |
| --- | --- | --- |
| `npm run dev` | Vite dev server `:3000` (`node start-dev.js`) | `/api` proxuje na `localhost:3001` |
| `npm run lint` | `tsc --noEmit` frontendu | není ESLint |
| `npm run build` | `vite build` do `dist/` | přepisuje `dist/` |
| `npm test` | `npm --prefix server test` | integrační testy se přeskočí |
| `npm --prefix server run dev` | API s `tsx watch` na `:3001` | při startu migruje |
| `npm --prefix server run build` | `tsc` do `server/dist` | |
| `npx tsc --noEmit` v `server/` | typová kontrola serveru bez zápisu | není samostatný skript |
| `npm --prefix server test` | `tsx --test tests/*.test.ts` | integrační přeskočeny bez `AUDIT_INTEGRATION=1` |
| `npm --prefix server run test:gpc` | jen test parseru GPC | nevyžaduje DB |
| `npm --prefix server run test:audit` | vytvoří dočasnou DB `audit_recheck_*`, spustí všechny testy včetně integračních, DB odstraní | potřebuje roli s `CREATE DATABASE`; nesahá do provozních tabulek. Bez `pg_dump` na hostiteli spouštět s `PG_CLIENT_CONTAINER=rental_postgres`, jinak selže test šifrované zálohy |
| `npm --prefix server run db:generate` | `drizzle-kit generate` | nová migrace, kontrolovat diff |
| `npm --prefix server run db:migrate` | ruční migrace | mění DB |
| `npm --prefix server run db:seed` | **`TRUNCATE … CASCADE`** nad zákazníky, zařízeními, pronájmy, předpisy, platbami, alokacemi, dokumenty, účty a `app_settings`, pak naplní demo data a účet `admin@admin.cz` | **Smaže data. Nikdy neposouštět proti provozní DB** (`server/src/db/seed.ts:22-34`) |

Testy bez DB (rychlá kontrola logiky), spuštěné při auditu: `cd server && NODE_ENV=test npx tsx --test tests/auditMoney.test.ts tests/billingService.test.ts tests/gpcParser.test.ts tests/liveAuditRegression.test.ts tests/terminationSettlement.test.ts tests/uiPaymentStatus.test.ts` (36 testů).

Prohlížečové skripty `server/tests/browserAudit.mjs` (zapisuje syntetická data, vyžaduje `AUDIT_ALLOW_DEV_WRITES=1`) a `browserAuditReadOnly.mjs` vyžadují Playwright mimo repozitář a cestu v `PLAYWRIGHT_MODULE`; viz `LIVE_UI_AUDIT_FIX_REPORT.md`.

## Provoz živé instance (ověřeno 12. 10. 2026)

- `https://pay.raulcto.dev` → Cloudflare tunel (`cloudflared`, token mimo repozitář; mapování hostname → port nelze z hostitele přečíst) → Vite dev server `:3000` → `/api` na `:3001`.
- Obě aplikační části běží z tohoto checkoutu s `NODE_ENV=development` a sledují soubory: **uložená úprava v `src/` je okamžitě na veřejné URL**, úprava v `server/src/` restartuje API.
- Soubor `server/.env` obsahuje `DATABASE_URL`, `COOKIE_SECRET`, `JWT_SECRET`, `CORS_ORIGIN`, `COOKIE_DOMAIN`, `PORT`, `NODE_ENV`; je ignorovaný gitem.
- DB PostgreSQL běží lokálně na `:5432` a obsahuje skutečná provozní data (podle `docs/AUDIT_REPORT.md`); testy s zápisy patří do izolovaných DB s prefixem `audit_`.

## Instrukce agentů a jejich načítání

| Nástroj | Co načítá | Důkaz | Stav |
| --- | --- | --- | --- |
| Codex CLI 0.162.1 | `AGENTS.md` (globální `~/.codex/AGENTS.md`, pak projektový od kořene repozitáře), pořadí `AGENTS.override.md`, `AGENTS.md`, konfigurované záložní názvy; velikost je omezena rozpočtem | Texty ve vestavěné binárce `codex` (`core/src/agents_md.rs`, „project doc exceeds remaining budget; truncating“, `project_root_markers`); `~/.codex/config.toml` označuje `/home/coder/workspace` jako `trusted` | Podpora ověřena z řetězců ve vestavěné binárce; **živý běh nezkoušen** |
| AGY (`~/.gemini/bin/agy`) | `GEMINI.md` i `AGENTS.md` a `.agents/rules/*.md`; hledá od pracovního adresáře ke kořeni repozitáře (adresář s `.git`); „vždy aktivní“, bez frontmatteru; globální konfigurace v `~/.gemini/config/` | Dokumentace vložená do binárky `agy` (sekce „Rule Locations“, „Directory & Project Rules“) | Podpora ověřena z řetězců ve vestavěné binárce; **živý běh nezkoušen** |

Důsledky:
- Stačí jeden soubor `AGENTS.md` v kořeni; `GEMINI.md` se **nezakládá**, aby pravidla nebyla na dvou místech. Pokud jej AGY v budoucí verzi vyžadovalo, bude to jednořádkový odkaz na `AGENTS.md`.
- `~/.codex/AGENTS.md` je prázdný (0 B) a nebyl měněn; pravidla projektu jsou jen v repozitáři.
- Co musí uživatel udělat: nic nastavovat není nutné. Doporučené je jednorázově ověřit v nové relaci každého agenta otázkou „Cituj první pravidlo z AGENTS.md tohoto repozitáře“. Pokud odpověď selže, spouštět agenta z `/home/coder/workspace` (kořen s `.git`) a zkontrolovat důvěru složky (Codex: `trust_level`; AGY: `trustedWorkspaces`/`~/.gemini/trustedFolders.json`).
- Důvěra složky v AGY: `~/.gemini/trustedFolders.json` obsahuje `/home/coder` s hodnotou `TRUST_PARENT`, což pokrývá i `/home/coder/workspace`. `~/.gemini/antigravity-cli/settings.json` má seznam `trustedWorkspaces` jen s `/home/coder/cloudcli-agy-dev`; zda ten seznam načítání `AGENTS.md` ovlivňuje, jsem neověřil.
