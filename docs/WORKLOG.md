# Pracovní deník

Stručný faktický záznam dokončených úkolů. Nové záznamy se **přidávají na konec souboru**; cizí záznamy se nepřepisují ani nemažou (oprava vlastního záznamu = nový záznam s odkazem). Do záznamu nepatří hesla, tokeny, osobní údaje ani vnitřní úvahy.

**Čtení:** soubor se nečte celý. Pravidla výběru záznamů jsou v `AGENTS.md`, část „Čtení pracovního deníku“. Přidání záznamu na konec nevyžaduje deník číst. Záznam proto pojmenuj konkrétními cestami, funkcemi a tématem, aby šel najít vyhledáváním, a udělej ho srozumitelný samostatně.

## Šablona

```markdown
### RRRR-MM-DD · agent · krátký název úkolu
- **Úkol:** co bylo zadáno (1 věta).
- **Změněné soubory:** seznam cest, nebo „žádné“.
- **Provedeno:** co se udělalo (akce).
- **Ověření:** co bylo skutečně zkontrolováno a s jakým výsledkem (příkaz → výsledek; co se nespouštělo a proč).
- **Zbývá / rizika:** nedokončené věci, neověřené části, předávané informace.
```

Pravidla: „Provedeno“ a „Ověření“ se nesmí slučovat – změna kódu není důkaz, že funguje. Neúspěšná nebo přeskočená kontrola se uvádí.

## Záznamy

### 2026-10-12 · Claude (Claude Code, Sonnet 5.5) · Audit projektu a společné instrukce agentů
- **Úkol:** Audit projektu a příprava společných instrukcí a paměti pro Codex a AGY; pouze dokumentace.
- **Změněné soubory:** `AGENTS.md` (nový), `docs/AUDIT.md`, `docs/ARCHITECTURE.md`, `docs/DESIGN_RULES.md`, `docs/WORKLOG.md`, `docs/CURRENT_STATE.md` (všechny nové). Kód, závislosti, DB ani konfigurace nasazení nezměněny; nic nebylo commitnuto.
- **Provedeno:** Průzkum zdrojů, konfigurace a běžících procesů; čtení historických reportů; prohlídka veřejné přihlašovací stránky; jednorázový dotaz jen pro čtení na tabulku migrací; zjištění, jak Codex a AGY načítají instrukce.
- **Ověření:** `npx tsc --noEmit` (kořen i `server/`) → bez chyb. 6 testovacích souborů bez DB → 36/36 prošlo. Integrační testy a `npm run build` nespuštěny (viz `AUDIT.md`). Načítání `AGENTS.md` ověřeno jen ze řetězců ve vestavěných binárkách `codex` a `agy`, živé spuštění agentů nezkoušeno. Přihlášené obrazovky a mobilní zobrazení vizuálně neověřeny.
- **Zbývá / rizika:** Nálezy N-01 až N-22 v `docs/AUDIT.md` jsou jen zdokumentované, žádný nebyl opraven. Priority viz závěr `AUDIT.md`.

### 2026-10-12 · AGY (Antigravity) · Kontrola interních odkazů v dokumentaci
- **Úkol:** Ověřit existenci souborů odkazovaných z `AGENTS.md` a `docs/*.md` a opravit případné neplatné odkazy.
- **Změněné soubory:** `docs/WORKLOG.md`.
- **Provedeno:** Vyhledání a kontrola všech 36 interních odkazů v souborech `AGENTS.md` a `docs/*.md` (`docs/ARCHITECTURE.md`, `docs/AUDIT.md`, `docs/AUDIT_REPORT.md`, `docs/CURRENT_STATE.md`, `docs/DESIGN_RULES.md`, `docs/LIVE_UI_AUDIT_FIX_REPORT.md`, `docs/WORKLOG.md`).
- **Ověření:** Všech 36 odkazů vede na existující soubory; žádný neplatný interní odkaz nebyl nalezen. Žádná oprava dokumentace nebyla nutná.
- **Zbývá / rizika:** Žádná nová rizika; aplikační kód, databáze ani konfigurace nebyly dotčeny.

### 2026-10-12 · Claude (Claude Code, Sonnet 5.5) · Pravidla čtení pracovního deníku
- **Úkol:** Upravit instrukce tak, aby agenti nečetli celý `docs/WORKLOG.md` při každém úkolu; zachovat ostatní pravidla a dosavadní záznamy.
- **Změněné soubory:** `AGENTS.md` (nová část „Čtení pracovního deníku“, upravený řádek tabulky a body v „Po dokončení“), `docs/CURRENT_STATE.md` (jedna věta v úvodu: stručný přehled, historii nekopírovat), `docs/WORKLOG.md` (odstavec „Čtení“ v hlavičce a tento záznam). Aplikační kód, DB ani nasazení nezměněny; nic nebylo commitnuto.
- **Provedeno:** Cíleným vyhledáním (`grep` na „worklog“, „deník“) nalezena existující pravidla: `AGENTS.md` (řádek tabulky „historie → čti WORKLOG.md“ bez omezení, zápis na konec), `docs/CURRENT_STATE.md` a `docs/DESIGN_RULES.md` (jen zmínky). Pravidla čtení zavedena na jednom místě (`AGENTS.md`), ostatní soubory na ně odkazují. Dosavadní záznamy nezměněny; nový záznam připojen na konec bez čtení celého deníku.
- **Ověření:** (1) `grep -nE "WORKLOG|deník"` přes `AGENTS.md` a `docs/*.md` → všechny zmínky v instrukcích jsou buď zákaz automatického čtení, výběrová pravidla, nebo zápis na konec; (2) `grep` na formulace „číst celý deník“ / „WORKLOG vždy“ → jediný nález je negativní věta „není nutné číst celý deník“, žádná instrukce nevyžaduje přečtení celého deníku na začátku úkolu; (3) skript na interní odkazy v `AGENTS.md` a `docs/*.md` (8 souborů) → bez nefunkčních odkazů; (4) počet upravených verzovaných souborů zůstal 40 jako před úkolem, `AGENTS.md`, `docs/CURRENT_STATE.md` a `docs/WORKLOG.md` jsou neverzované; (5) hlavičky předchozích dvou záznamů beze změny. Chování agentů při čtení instrukcí živě nezkoušeno.
- **Zbývá / rizika:** Pravidla jsou textová; dodržování závisí na tom, že agent `AGENTS.md` načte (viz ověření načítání v `docs/ARCHITECTURE.md`). Vyhledávání záznamů stojí na cestách, funkcích a klíčových slovech v těle, proto je potřeba je v nových záznamech psát konkrétně.

### 2026-10-12 · Claude (Claude Code, Sonnet 5.5) · Uspořádání Git pracovního stromu do lokálních commitů
- **Úkol:** Bezpečně rozdělit necommitnuté změny do lokálních commitů; migrace `0026` zachovat beze změny obsahu; nic nepublikovat.
- **Změněné soubory:** Commity `b12e4ad` (`server/drizzle/0026_*.sql`, `server/drizzle/meta/_journal.json`), `7518442` (politika dokumentů: `server/src/shared/documentPolicy.ts`, `contracts.ts`, `routes/documents.ts`, `FileDropzone.tsx` a 7 modálů), `73c3bd3` (`routes/customers.ts`, `api/client.ts`, `EditCustomerModal.tsx`, `useDirtyForm.ts`, `CzechDateInput.tsx`), `f7966b4` (`routes/finance.ts`), `778bdb6` (20 souborů frontendu: `statusPresentation.ts`, `financeUtils.ts`, pohledy, modály, `AppContext.tsx`, `App.tsx`), `9962c8e` (`server/package.json`, nové testy a `runIsolatedAudit.mjs`), poslední commit: `AGENTS.md`, `docs/*.md`. Obsah souborů se commitem nezměnil.
- **Provedeno:** Záloha mimo repozitář (`/home/coder/git-backups/workspace-20261012-184639`, 700: HEAD, větev, status, binární patch, 52 neverzovaných souborů, kopie migrace + SHA-256). Staging jen pojmenovaných cest, kontrola celého staged diffu a hledání tajných údajů před každým commitem. `LoginView.tsx`, `src/index.css`, `docs/audit-evidence/`, čtyři instalační skripty a `test_soubor.txt` ponechány necommitnuté. Dokumentace (N-08, `AGENTS.md`, `CURRENT_STATE.md`) upravena podle skutečného stavu.
- **Ověření:** Hash `0026` v commitu = záloha = hash aplikované verze v DB (dotaz jen pro čtení) → shoda. Po každém commitu v dočasném worktree: `tsc --noEmit` kořen i `server/` → bez chyb; DB-free testy → 28/28 po G3–G5, 36/36 po G6. Integrační testy, `test:audit`, `db:generate`, seed a migrace nespuštěny; chování v prohlížeči neověřeno. `server/.env.example`: `DATABASE_URL` je lokální s kratším heslem, které vypadá jako zástupná hodnota; skutečné údaje nezjištěny, soubor nezměněn.
- **Zbývá / rizika:** Chybí `0026_snapshot.json` a čistá instalace není ověřena (AUDIT N-08). `LoginView.tsx` a `index.css` čekají na samostatné rozhodnutí. Žádný remote, nic nepublikováno.

### 2026-10-12 · Claude (Claude Code, Sonnet 5.5) · Oprava globálního přebití barev textu v src/index.css (AUDIT N-15)
- **Úkol:** Vyřešit necommitnutou změnu `src/index.css` a nález N-15 (kontrast), bez zásahu do `LoginView.tsx`, DB, závislostí a nasazení; ověřit i přihlášené obrazovky s povoleným demo účtem.
- **Změněné soubory:** `src/index.css` (omezení pravidla), `docs/AUDIT.md` (N-15, N-01, priorita 5), `docs/DESIGN_RULES.md` (A9, B1), `docs/CURRENT_STATE.md`, `AGENTS.md` (povolení demo účtu pro testování vývojového webu), `docs/WORKLOG.md`. `LoginView.tsx` beze změny a necommitnutý.
- **Provedeno:** Zjištěno, že pravidlo vzniklo jako rychlá „WCAG AA“ úprava v auditu živého UI. Naměřen stav bez pravidla / s původním pravidlem / s novým. Původní nevrstvené pravidlo nahrazeno omezeným: neplatí na tmavých plochách (`bg-slate-700/50`, `800`, `800/40`, `900`, `900/95`), při hoveru prvku s `hover:text-*` a u polí s vlastním `placeholder-*`; barva je token `--color-slate-600` s fallbackem.
- **Ověření:** Playwright (Chromium, mimo repozitář), vypočtené barvy a efektivní pozadí 966 prvků na 10 obrazovkách, desktop 1440 px a mobil 390 px: bez pravidla 80 selhání, původní pravidlo 34, nové 32; selhání způsobená přebitím (přihlašovací karta 1,93:1 a 1,62:1) odstraněna, placeholdery přihlášení 4,64:1, hover odezva naměřena (`slate-500 → slate-700/800`). `npx tsc --noEmit` → bez chyb. `vite build` do dočasného adresáře → prošlo, pravidlo v CSS zachováno. cloudcli-browser: přihlášení a načtení `/dashboard` bez chyby; snímky obrazovek jsem vizuálně nevyhodnocoval, závěry stojí na naměřených hodnotách. Přihlášení proběhlo s předvyplněným demo účtem; žádná data nebyla vytvořena ani změněna.
- **Zbývá / rizika:** Nevyřešené kontrasty nesouvisející s N-15 (rose-500/600, bílý text na `#009966`, oddělovače `slate-300`, tlačítko `text-slate-600` v `LoginView.tsx`). Nerenderované stavy: toasty, 2FA, ostatní dialogy. Nová tmavá plocha s textem `slate-400/500` vyžaduje doplnění výjimky v `index.css`. Nezměřeno v jiných prohlížečích než Chromium; `:not()` se složenými selektory vyžaduje moderní prohlížeč, ve starším se pravidlo prostě nepoužije.
