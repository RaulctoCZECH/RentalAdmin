# Audit projektu – 12. 10. 2026

Autor: Claude (Claude Code, Sonnet 5.5). Rozsah: čtení kódu, konfigurace, běžících procesů, veřejné části https://pay.raulcto.dev a existujících důkazů v `docs/`. Aplikační kód, závislosti, databáze ani nasazení nebyly změněny.

Starší reporty ([AUDIT_REPORT.md](AUDIT_REPORT.md) z 2. 10., [LIVE_UI_AUDIT_FIX_REPORT.md](LIVE_UI_AUDIT_FIX_REPORT.md) z 5. 10.) jsou historické; tento audit je neopakuje, jen na ně odkazuje.

## Jak číst stav nálezů

- **Ověřeno** – pozorováno přímo (soubor a řádek, odpověď serveru, výstup příkazu, dotaz jen pro čtení).
- **Hypotéza** – důsledek je odvozený z ověřeného faktu, ale nebyl vyzkoušen.
- Priority: **P0** okamžitě, **P1** brzy, **P2** plánovat, **P3** drobnost.

## Hranice ověření

| Oblast | Stav |
| --- | --- |
| Veřejná přihlašovací stránka (desktop 1440×900) | Ověřeno přes cloudcli-browser (textový snímek DOM). |
| Přihlášené obrazovky | **Neověřeno živě.** Nebyly mi přiděleny přihlašovací údaje; veřejně vypsané demo údaje jsem k přihlášení nepoužil. Vizuální stav vychází z kódu a z historických snímků v `docs/audit-evidence/` (4.–5. 10. 2026). |
| Mobilní zobrazení | **Neověřeno vizuálně.** Nástroje cloudcli-browser neumožňují změnu viewportu (pevně 1440×900). Závěry o mobilu vycházejí jen z kódu. |
| Snímek obrazovky z MCP | Přišel jako obrázek v datové URL; vizuálně jsem ho nevyhodnotil. Použit byl jen textový obsah stránky. |
| Zátěž, penetrační testy | Neprováděno (mimo rozsah, aktivní útoky nejsou povoleny). |

## Provedené kontroly

| Kontrola | Výsledek |
| --- | --- |
| `npx tsc --noEmit` (frontend) | Bez chyb. |
| `npx tsc --noEmit` v `server/` | Bez chyb. |
| `tsx --test` nad 6 testovacími soubory bez DB (`auditMoney`, `billingService`, `gpcParser`, `liveAuditRegression`, `terminationSettlement`, `uiPaymentStatus`) | 36 testů, 36 úspěšných, 0 selhání. |
| Integrační testy (`audit.integration`, `liveAuditApi.integration`) | **Nespouštěny.** Vyžadují `AUDIT_INTEGRATION=1` a izolovanou DB (`npm --prefix server run test:audit`). |
| Produkční build (`npm run build`) | Nespouštěn, protože přepisuje `dist/`. |
| Dotaz jen pro čtení na tabulku migrací | Hash migrace `0026` v DB odpovídal souboru v pracovním stromě, ne tehdejšímu `HEAD` (viz N-08; od `b12e4ad` je ve `HEAD` stejná verze). |

---

## Nálezy

### Bezpečnost

#### N-01 · P0 · Přihlašovací údaje vypsané a předvyplněné na veřejné stránce
- **Důkaz:** Textový snímek `https://pay.raulcto.dev` obsahuje „Přístup: admin@admin.cz / …“ a tlačítko „Vyplnit“. V `src/components/views/LoginView.tsx:11-12` jsou e-mail i heslo výchozí hodnotou formuláře, na řádcích 109–116 jsou vypsané a vložitelné. `server/src/db/seed.ts:60-74` zakládá/aktualizuje účet `admin@admin.cz` se stejným heslem. Hodnotu hesla záměrně nezapisuji.
- **Dopad:** Kdokoli, kdo otevře URL, zná přihlašovací údaje správcovského účtu. Aplikace pracuje s finančními a zákaznickými daty.
- **Oprava:** Odstranit předvyplnění a výpis z UI (nebo je zapnout jen proměnnou prostředí pro izolovanou demo instanci). Seed nespouštět proti provozní DB (`seed.ts:22-34` provádí `TRUNCATE … CASCADE` nad zákazníky, zařízeními, pronájmy, předpisy, platbami a dokumenty). V provozní DB změnit heslo nebo účet odstranit.
- **Stav:** Zobrazení a předvyplnění **ověřeno**. Po povolení vlastníka (demo účet pro testování vývojového webu) **ověřeno i přihlášení**: s předvyplněným účtem se přihlášení na `pay.raulcto.dev` podařilo, účet tedy v této DB funguje. Hodnoty údajů se nezapisují.

#### N-02 · P1 · Veřejný web běží z vývojových procesů, ne z produkčního buildu
- **Důkaz:** `curl https://pay.raulcto.dev/` vrací HTML s `/@vite/client`, `/@react-refresh` a `/src/main.tsx?t=…`. Běžící procesy: `node start-dev.js --port=3000` (Vite) a `tsx watch src/index.ts` (API); u obou je `NODE_ENV=development`. Pouze klíč `NODE_ENV` jsem z prostředí procesů přečetl. `127.0.0.1:3001/` vrací 404 (statické soubory se nepodávají, tedy ne produkční režim). Shoduje se s `docs/audit-evidence/deployment.json` z 5. 10. `Dockerfile` a `docker-compose.yml` se pro živou instanci nepoužívají.
- **Dopad:** (a) Cookie `sessionId` má `secure: process.env.NODE_ENV === 'production'` (`server/src/routes/auth.ts:103,147`), takže na živém webu nemá příznak `Secure` (odvozeno z kódu a z `NODE_ENV`; hlavičku `Set-Cookie` jsem neviděl, protože jsem se nepřihlásil). (b) Do prohlížeče jdou nesbalené zdrojové moduly a HMR klient. (c) Uložení souboru v checkoutu se okamžitě projeví na veřejné URL.
- **Oprava:** Provozovat `npm run build` + `NODE_ENV=production node dist/index.js` (API už umí podávat SPA); nebo přesně zdokumentovat, proč je dev režim záměr. Vite `server.allowedHosts: true` nechat jen pro vývoj.
- **Stav:** **Ověřeno** (procesy, odpověď serveru). Důsledek (a) je **hypotéza** podložená kódem.

#### N-03 · P1 · Žádné omezení počtu pokusů u přihlášení a 2FA
- **Důkaz:** `grep -rniE "rate.?limit|helmet" server/src` nic nenajde a v `server/package.json` není `@fastify/rate-limit` ani jiný limiter; v kódu není ani zámek účtu. `/api/auth/login` a `/api/auth/2fa/verify` (`server/src/routes/auth.ts`) mají neomezené pokusy. `tempToken` pro 2FA platí 5 minut a není jednorázový, v tomto okně lze kód zkoušet opakovaně.
- **Dopad:** Možný brute force hesla i šestimístného kódu.
- **Oprava:** Rate limit podle IP a účtu, krátký zámek po sérii chyb, jednorázový/invalidovaný `tempToken` po N chybách. Případné limity na úrovni Cloudflare nejsou z hostitele viditelné.
- **Stav:** Absence ochrany v kódu **ověřena**; zneužitelnost **netestována**.

#### N-04 · P1 · Tajné klíče pro cookie/JWT vypadají jako zástupné hodnoty
- **Důkaz:** V `server/.env` mají `COOKIE_SECRET` a `JWT_SECRET` po 58 znacích a obě hodnoty obsahují slova „change“ nebo „development“ (hodnoty jsem nevypsal). Fallbacky v kódu jsou kratší (`server/src/index.ts`, `getSecret`), takže nejde o identický fallback. `docker-compose.yml` navíc dává výchozí `prod_*_change_in_production`, slabé výchozí heslo DB (hodnotu zde neuvádím) a publikuje port 5432.
- **Dopad:** Pokud jsou hodnoty uhodnutelné, lze podvrhnout JWT relace.
- **Oprava:** Vygenerovat náhodné hodnoty (≥ 32 B), uložit mimo repozitář, restartovat (zneplatní relace). V `docker-compose.yml` odstranit slabé výchozí hodnoty.
- **Stav:** Obsah slov **ověřen**; uhodnutelnost je **hypotéza**.

#### N-05 · P2 · Relace nelze odvolat; 2FA tajemství v DB v otevřené podobě
- **Důkaz:** Relace je JWT na 7 dní (`auth.ts:98,143`); `/logout` jen maže cookie (`auth.ts:207-210`), na serveru neexistuje seznam odvolaných relací. `server/src/db/schema.ts:91` ukládá `two_factor_secret` jako `text`. `/2fa/enable` přijímá `secret` z těla požadavku, ne z uloženého stavu (`auth.ts:174-190`; `/2fa/setup` na řádku 159 tajemství na serveru neukládá). Sloupec `two_factor_backup_codes` se v `server/src` nepoužívá nikde kromě schématu.
- **Dopad:** Odcizený token zůstane platný do vypršení; únik DB prozradí TOTP tajemství.
- **Oprava:** Serverová tabulka relací nebo verze tokenu u uživatele; šifrovat 2FA tajemství; generovat a ukládat tajemství na serveru při `/2fa/setup`.
- **Stav:** **Ověřeno** v kódu.

#### N-06 · P2 · Chybí bezpečnostní hlavičky
- **Důkaz:** Odpověď `curl -D - https://pay.raulcto.dev/` obsahuje jen `content-type`, `cache-control`, `vary` a hlavičky Cloudflare. Chybí `Content-Security-Policy`, `X-Frame-Options`/`frame-ancestors`, `X-Content-Type-Options`, `Strict-Transport-Security`, `Referrer-Policy`. V `server/package.json` není `@fastify/helmet`.
- **Dopad:** Možné vložení do cizího rámu (clickjacking nad finančním UI), slabší obrana při XSS.
- **Oprava:** `@fastify/helmet` pro produkci nebo pravidla na Cloudflare; CSP odladit s Vite/Tailwind.
- **Stav:** **Ověřeno** (hlavičky); dopad je obecný.

#### N-07 · P3 · Služby naslouchají na všech rozhraních
- **Důkaz:** `ss -ltn` ukazuje `0.0.0.0:3000`, `0.0.0.0:3001` a `0.0.0.0:5432`.
- **Dopad:** Pokud firewall hostitele port nechrání, je PostgreSQL a API dosažitelné mimo tunel.
- **Oprava:** Vázat DB a API na `127.0.0.1`, případně ověřit firewall.
- **Stav:** Naslouchání **ověřeno**; vnější dosažitelnost **neověřena**.

### Architektura a provoz

#### N-08 · P1 · Neodevzdaná úprava migrace `0026` je pro běh API nosná (část vyřešena 12. 10. 2026)
- **Důkaz:** `git diff` ukazuje změnu `server/drizzle/0026_add_customer_id_to_bank_transactions.sql` (`ADD COLUMN IF NOT EXISTS`) a nový záznam v `_journal.json`, obojí necommitnuté. `server/src/db/runMigrations.ts:22-25` při startu vyhodí `Applied migration changed: <tag>`, pokud se hash souboru liší od hashe v `drizzle.audit_migrations`. Dotaz jen pro čtení: hash v DB odpovídá pracovnímu stromu (`ledgerMatchesWorkingTree: true`, `ledgerMatchesHead: false`).
- **Dopad:** `git checkout`, `git stash`, `git restore` nebo čistý klon nad `server/drizzle/` vrátí starou verzi a API po restartu nenastartuje.
- **Oprava:** Rozhodnutí vlastníka: commitnout tuto verzi spolu s journalem. Do té doby tyto soubory nevracet.
- **Stav:** **Ověřeno.** API běží 7 dní bez restartu, riziko se projeví až při dalším startu.
- **Aktualizace 12. 10. 2026:** Migrace a journal jsou commitnuté (`b12e4ad`) beze změny obsahu; SHA-256 commitnutého souboru odpovídá záloze i hashi aplikované verze v DB (dotaz jen pro čtení). **Vyřešeno:** necommitnutá nosná úprava. **Zůstává otevřené:** (a) chybí `server/drizzle/meta/0026_snapshot.json`, `0025_snapshot.json` neobsahuje `bank_transactions.customer_id`, takže `db:generate` by mohl vyrobit duplicitní migraci (neověřováno, `db:generate` nespuštěno); (b) cesta čisté instalace od `0000` po `0026` nebyla v tomto kroku spuštěna (vyžaduje `test:audit` v izolované DB); (c) soubor nesmí být nikdy znovu upraven, změna patří do nové migrace.

#### N-09 · P2 · Obří soubory a centrální stav
- **Důkaz:** `wc -l`: `CustomersView.tsx` 2329, `DevicesView.tsx` 1840, `AppContext.tsx` 1451, `server/src/routes/finance.ts` 1046, `CashPaymentModal.tsx` 929, `AssignDeviceModal.tsx` 898, `AddDeviceModal.tsx` 884.
- **Dopad:** Pomalé revize, časté konflikty při souběžné práci více agentů, těžké testování.
- **Oprava:** Postupně vyčleňovat podkomponenty a hooky při úpravách daných souborů; nepřepisovat plošně.
- **Stav:** **Ověřeno** (velikost); dopad na konflikty je **hypotéza**.

#### N-10 · P2 · Načítání všech dat při startu a bez serverového stránkování
- **Důkaz:** `src/context/AppContext.tsx:369` volá `Promise.all` nad zákazníky, zařízeními, pronájmy, předpisy, transakcemi, alokacemi a obdobími; po mutacích se seznamy načítají znovu (např. řádky 859, 914, 1061, 1148, 1169). V `server/src/routes/*.ts` se `limit(` používá jen jako `.limit(1)`; stránkuje se jen na klientovi (`TablePagination`). Jedna odmítnutá žádost vede k obecné chybě „Data se nepodařilo načíst…“ (`AppContext.tsx:468`).
- **Dopad:** Doba startu a paměť rostou lineárně s historií plateb; diagnostika chyby je obtížná.
- **Oprava:** Filtrovat a stránkovat na serveru u transakcí, předpisů a alokací; chyby hlásit po jednotlivých zdrojích.
- **Stav:** Chování **ověřeno** v kódu; vliv na rychlost je **hypotéza** (neměřeno).

#### N-11 · P3 · Jeden globální zámek zápisů
- **Důkaz:** `server/src/plugins/api.ts` bere `pg_advisory_xact_lock(73190421)` v každém zápisovém požadavku mimo `/api/auth/`. Komentář v kódu i `AUDIT_REPORT.md` §6 bod 4 to uvádějí jako vědomé omezení.
- **Dopad:** Zápisy jsou sériové; u malého provozu bez vlivu.
- **Oprava:** Až při růstu přejít na zámky podle entit.
- **Stav:** **Ověřeno**; propustnost **neměřena**.

#### N-12 · P3 · Frontend importuje ze serverového stromu
- **Důkaz:** `src/api/client.ts:2`, `src/hooks/useBlurValidation.ts:2`, `AddDeviceModal.tsx:3`, `AssignDeviceModal.tsx:3`, `EditDeviceModal.tsx:3`, `FileDropzone.tsx:1`, `AppContext.tsx:2` importují `server/src/shared/*`. Kořenový `tsconfig.json` přitom `server` vylučuje.
- **Dopad:** Sdílení schémat je záměr (zdroj pravdy je jeden), ale je to křehké při změně `rootDir`/buildu.
- **Oprava:** Zdokumentovat jako konvenci (viz `ARCHITECTURE.md`); soubory v `server/src/shared/` nesmí importovat serverové moduly ani Node API.
- **Stav:** **Ověřeno.**

### UI, konzistence a přístupnost

#### N-13 · P2 · Boční menu není responzivní
- **Důkaz:** `src/components/layout/Sidebar.tsx`: `<aside className="w-56 … shrink-0 h-screen sticky top-0">` bez jediné třídy `sm:/md:/lg:`, bez skrývání a bez výsuvného menu. `MainLayout` v `src/App.tsx` je `flex h-screen`. V `Header.tsx` se podle breakpointu skrývá jen podnadpis a mění šířka vyhledávání.
- **Dopad:** Na šířce ~390 px zabere menu zhruba 224 px a obsahu zbývá asi 166 px.
- **Oprava:** Pod `md` menu skrýt do výsuvného panelu s tlačítkem v hlavičce.
- **Stav:** Kód **ověřen**; vizuální projev na mobilu **neověřen**.

#### N-14 · P2 · Většina dialogů nemá přístupný název
- **Důkaz:** Rozbor otevíracích značek: z 26 prvků `role="dialog"`/`alertdialog` má `aria-label` nebo `aria-labelledby` jen 4 (např. `DeleteDeviceModal.tsx:41`, `ReceiptModal.tsx`, `SettingsView.tsx:196`). Zachycování fokusu a `aria-modal` jsou naopak přítomné (`src/hooks/useDismiss.ts`).
- **Dopad:** Čtečky obrazovky oznámí dialog bez názvu.
- **Oprava:** Přidat `aria-labelledby` na existující nadpis (`<h3>`) v každém dialogu, nejlépe v jedné sdílené komponentě modálu.
- **Stav:** **Ověřeno** parsováním zdroje; spread props by název mohly dodat, nenalezeno.

#### N-15 · P2 · Globální přebití barev textu rozbíjí kontrast na tmavém pozadí (opraveno 12. 10. 2026, s výhradami)
- **Důkaz:** `src/index.css` (poslední pravidla) nastavuje `.text-slate-400, .text-gray-400, .text-slate-500, .text-gray-500 { color: #475569; }` mimo vrstvy, tedy s přednostní platností před utilitami Tailwindu. Na světlém pozadí to měření v `docs/audit-evidence/contrast.json` potvrzuje (~7,2:1). Na tmavých plochách (`LoginView.tsx:75-76` `bg-slate-900`/`bg-slate-800`, tmavé toasty `App.tsx`) použití `text-slate-400` (`LoginView.tsx:89,108`, zavírací tlačítko toastu) dává #475569 na ~#1e293b, tedy podle výpočtu asi 1,9:1. V souboru je 343 použití `text-(slate|gray)-(400|500)`. Dále 42× `text-[9px]`.
- **Dopad:** Nečitelný pomocný text na přihlašovací stránce a v tmavých toastech; třída `text-slate-400` již neznamená to, co říká.
- **Oprava:** Odstranit globální přebití a opravit konkrétní texty tokeny (`text-slate-600` na světlém, `text-slate-300` na tmavém).
- **Stav:** CSS **ověřeno**; poměr je **vypočtený**, v prohlížeči neměřený.
- **Aktualizace 12. 10. 2026 (oprava, měřeno v Chromiu přes Playwright, vypočtené styly 966 prvků na 10 obrazovkách, desktop 1440 px a mobil 390 px):**
  - **Příčina:** pravidlo vzniklo v auditu živého UI jako rychlá oprava „WCAG AA“ pro světlý pomocný text a placeholdery. Na světlém pozadí je nutné: bez něj má `text-slate-400` barvu `#90a1b9` s kontrastem 2,56–2,63:1 (přibližně 40 prvků na vzorku) a výchozí placeholder `#8b929d` na `#f8fafc` 3,01:1. `text-slate-500` (`#62748e`) sám prochází.
  - **Skutečné škody (ověřeno měřením):** (1) přihlašovací karta: `text-slate-400` se přebilo na `#475569` na `#1d293d` = 1,93:1 (odstavec) a na `#28364b` = 1,62:1 (štítek); (2) ~40 prvků s `text-slate-400/500` a `hover:text-*` ztratilo hover odezvu (neověřeno vizuálně, plyne z pořadí kaskády; po opravě změna barvy při najetí naměřena: `slate-500 → slate-700/800`). Hypotéza z auditu o tmavých toastech: po opravě výpočtem 5,9–6,8:1, toast se při měření nezobrazil.
  - **Oprava:** `src/index.css` – pravidlo zůstává nevrstvené, ale je omezené: neplatí uvnitř ani na tmavých plochách (`bg-slate-700/50`, `800`, `800/40`, `900`, `900/95`), neplatí na prvku s `hover:text-*` při najetí a placeholder přebíjí jen tam, kde pole nemá vlastní `placeholder-*`/`placeholder:*`. Barva je token `var(--color-slate-600, #45556c)` místo pevné `#475569`.
  - **Výsledek po opravě:** přihlašovací stránka 13 prvků, 1 selhání (viz níže); placeholdery v přihlašovacím formuláři `placeholder-slate-400` na `bg-slate-700/50` 4,64:1; světlé plochy bez selhání způsobených pravidlem. Rozbor před/po: vzorek s pravidlem vypnutým 80 selhání, s původním pravidlem 34, po opravě 32 (zbylá nesouvisí s N-15).
  - **Nevyřešeno, nesouvisí s přebitím (naměřeno):** `LoginView.tsx` – tlačítko `text-xs text-slate-600` na tmavé kartě 1,93:1 (soubor ponechán beze změny dle zadání); `text-rose-600` `#ec003f` na téměř bílé 4,3–4,4:1 (14×); `text-rose-500` 3,75:1 (3×); bílý text na `#009966` 3,65:1 a `text-emerald-600` na bílé 3,65:1 (3×); dekorativní oddělovače `text-slate-300` 1,47:1 (10×, `aria-hidden` nezjištěno); `#007a55` na `#e2e8f0` 4,35:1; jedna položka s průhledností označená „uncertain“.
  - **Hranice ověření:** jeden stav dat, 10 obrazovek (včetně jednoho dialogu); toasty, 2FA, další dialogy a chybové stavy nebyly vykresleny; nehodnoceny nepísmové prvky; nejde o WCAG certifikaci. Při přidání nové tmavé plochy s textem `slate-400/500` je nutné její třídu doplnit do výjimek v `index.css`, jinak bude text opět ztmaven.

#### N-16 · P2 · Nekonzistentní tlačítka a názvy akcí
- **Důkaz:** Sdílená `src/components/ui/Button.tsx` se používá v 2 souborech (5 výskytů `<Button`), zatímco v `src/` je 275 holých `<button`. Stejná akce se jmenuje „Přijmout hotovost“ (`CustomersView.tsx:871`, `bg-emerald-600`) a „Příjem hotovosti“ (`PaymentsView.tsx:173`, `bg-slate-900`). Primární barva je `bg-primary` (52×), vedle toho `bg-blue-*` a `bg-indigo-*`. Modální okna mají 8 různých `max-w-*` a z-indexy `z-50`, `z-60`, `z-[70]`, `z-[80]`, `z-[100]`, `z-9999`.
- **Dopad:** Vizuální nejednotnost a obtížná změna stylu.
- **Oprava:** Viz `DESIGN_RULES.md` – pro nové a upravované části používat sdílené komponenty; sjednotit název a barvu akce.
- **Stav:** **Ověřeno** počty a řádky; historické snímky `docs/audit-evidence/` stav potvrzují.

#### N-17 · P3 · Chybové hlášky přihlášení a 2FA se ztrácejí
- **Důkaz:** `server/src/plugins/api.ts` propustí text chyby jen pokud obsahuje českou diakritiku (`/[áčďéěíňóřšťúůýž]/i`), jinak nahradí obecnou větou podle stavu. Hlášky v `auth.ts` jako `'Invalid 2FA code'`, `'Invalid code'`, `'Invalid input'` diakritiku nemají, uživatel tedy při špatném kódu uvidí „Přihlaste se prosím znovu.“ (401).
- **Dopad:** Matoucí zpráva; křehké pravidlo.
- **Oprava:** Posílat v těle `code` a mapovat texty z kódu, nebo české hlášky přímo v `auth.ts`.
- **Stav:** Mapování **ověřeno** v kódu; zobrazení v UI nevyzkoušeno.

#### N-18 · P3 · Zavírací tlačítko toastu bez názvu
- **Důkaz:** `src/App.tsx` (`ToastContainer`): `<button onClick={() => removeToast(toast.id)}>` s ikonou `X` bez `aria-label`; kontejner má `aria-live="polite"` (správně).
- **Oprava:** Doplnit `aria-label="Zavřít oznámení"`.
- **Stav:** **Ověřeno.**

### Testování a kvalita

#### N-19 · P2 · Žádná CI, žádný linter, žádné frontendové testy
- **Důkaz:** V repozitáři není `.github/`, ESLint ani Prettier konfigurace; `npm run lint` je `tsc --noEmit`. Pod `src/` nejsou žádné `*.test.*`. Test UI logiky (`server/tests/uiPaymentStatus.test.ts`) se spouští serverovým runnerem a importuje `src/utils/financeUtils.ts`. Prohlížečové skripty `server/tests/browserAudit*.mjs` vyžadují Playwright z `/tmp` a nejsou v `package.json`.
- **Dopad:** Regrese ve vzhledu a v UI tocích se nezachytí automaticky.
- **Oprava:** Začít jednou GitHub Actions úlohou (`tsc`, build, unit testy) a jedním Playwright smoke testem na izolované DB.
- **Stav:** **Ověřeno.**

#### N-20 · P3 · Zelené `npm test` nepokrývá DB
- **Důkaz:** `server/tests/audit.integration.test.ts` a `liveAuditApi.integration.test.ts` se bez `AUDIT_INTEGRATION=1` přeskočí. Doporučený postup je `npm --prefix server run test:audit`, který potřebuje roli s právem `CREATE DATABASE`.
- **Oprava:** Do `CURRENT_STATE.md` vždy uvádět, zda běžely i integrační testy. Pro ověření finančních změn je nutné `test:audit`.
- **Stav:** **Ověřeno.**

### Výkon

#### N-21 · P3 · Frontend se na živém webu doručuje nesbalený
- **Důkaz:** viz N-02. Poslední lokální build (`dist/`, 7. 10.) má vstupní balík 433 kB (nekomprimovaně), `DevicesView` 141 kB a `CustomersView` 124 kB; pohledy jsou rozdělené pomocí `lazy`. Velikosti `dist/` neodpovídají tomu, co dostane prohlížeč z dev serveru.
- **Dopad:** Pomalejší první načtení přes tunel (neměřeno).
- **Oprava:** Vyřeší se přechodem na produkční build (N-02). Měření doby načtení pro tento audit chybí.
- **Stav:** Velikosti **ověřeny**; dopad na rychlost je **hypotéza**.

### Hygiena repozitáře

#### N-22 · P3 · Cizí soubory v kořeni a zastaralé metadata
- **Důkaz:** Neverzované `install-orchestrator.py`, `install-workspace-upgrade.py`, `install-agy-account-swap.py`, `fix-agy-daemon-detection.py` (instalátory pro CloudCLI/AGY, ne pro tuto aplikaci), `test_soubor.txt`. Verzované `fix-a11y.cjs` (jednorázový skript), `metadata.json` a `README.md` z AI Studio (zmiňuje `GEMINI_API_KEY`, který aplikace nepoužívá). První řádek `.gitignore` je `npnode_modules` (překlep). `package.json` má `"name": "react-example"`, `@types/react-router-dom@^5` při `react-router-dom@^6`, `vite` jak v `dependencies`, tak v `devDependencies`, a skript `clean` maže `server.js`. `docs/audit-evidence/` (3,9 MB) je neverzované.
- **Dopad:** Riziko, že se nesouvisející soubory omylem commitnou nebo publikují; zavádějící README.
- **Oprava:** Rozhodnutí vlastníka, co verzovat; přepsat README podle `ARCHITECTURE.md`. Nic jsem nemazal.
- **Stav:** **Ověřeno.** Obsah `audit-evidence` na osobní údaje jsem neprošel celý (JSON obsahuje pole `name`; podle reportu jde o syntetická data).

---

## Co je v pořádku (ověřeno)

- Sdílené `LoadingState`/`ErrorState`/`EmptyState` s `role="status"`/`role="alert"` a možností opakování (`src/components/ui/AsyncState.tsx`).
- Zachycování fokusu a `aria-modal` v dialozích, `:focus-visible` a `prefers-reduced-motion` v `src/index.css`.
- Jednotná obálka API odpovědí, povinný `Idempotency-Key` pro zápisy a transakční zpracování (`server/src/plugins/api.ts`).
- Peněžní výpočty v haléřích (`server/src/shared/money.ts`) a testy kolem nich.
- Migrace se evidují po jedné s kontrolou hashe a advisory zámkem (`server/src/db/runMigrations.ts`).
- Neautentizovaný přístup k API vrací 401 (`GET /api/customers` → 401).
- `.env` není verzovaný (`.gitignore` pravidlo `.env*`).

## Priority (nejvýše 5)

1. **N-01 + N-04** – odstranit výpis a předvyplnění přihlašovacích údajů, ověřit a změnit účet, rotovat tajné klíče.
2. **N-02 + N-06** – provozovat produkční build s `NODE_ENV=production` a bezpečnostními hlavičkami; tím se zároveň oddělí vývoj od živého webu.
3. **N-03 (+ N-05)** – omezení pokusů u přihlášení a 2FA, jednorázový `tempToken`, odvolatelné relace.
4. **N-08** – migrace `0026` je commitnutá; zbývá rozhodnout o snapshotu `0026` a ověřit čistou instalaci v izolované DB.
5. **N-13 + N-14 (+ zbytek N-15)** – základ responzivity a přístupnosti: výsuvné menu, názvy dialogů; N-15 je opraveno, zbývají samostatné kontrasty barev (rose, emerald) a tmavý panel v `LoginView`.

Mimo prvních pět zůstávají nejdůležitější N-19 (CI a frontendové testy) a N-10 (serverové stránkování).
