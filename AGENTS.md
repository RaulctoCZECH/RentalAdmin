# Pokyny pro agenty (Codex, AGY)

Interní česká aplikace pro evidenci pronájmů a plateb: React/Vite frontend v `src/`, Fastify + Drizzle + PostgreSQL backend v `server/`. Jazyk rozhraní a komunikace s uživatelem: čeština.

## Na začátku úkolu
1. Přečti tento soubor a [docs/CURRENT_STATE.md](docs/CURRENT_STATE.md). Pracovní deník `docs/WORKLOG.md` automaticky nečti.
2. Spusť `git status --short`. Strom je nečistý a obsahuje cizí rozpracované změny.
3. Další dokumentaci čti jen podle úkolu:

| Úkol se týká | Čti |
| --- | --- |
| struktury, API, DB, příkazů, nasazení | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| vzhledu, formulářů, drawerů, modalů, komponent, přístupnosti | [docs/DESIGN_RULES.md](docs/DESIGN_RULES.md) a [design.md](design.md) |
| známých rizik a nálezů | [docs/AUDIT.md](docs/AUDIT.md) |
| navazuje na dřívější práci nebo potřebuje historii | [docs/WORKLOG.md](docs/WORKLOG.md) jen podle pravidel v části „Čtení pracovního deníku“ |

## Čtení pracovního deníku
Deník je append-only a roste; čti z něj jen to, co úkol potřebuje.
- Úkol navazuje na dřívější práci: nejdřív hledej záznamy podle relevantních cest, názvů funkcí nebo tématu (`grep -n -i "<cesta|funkce|téma>" docs/WORKLOG.md`) a přečti pouze odpovídající celé záznamy. Záznam začíná řádkem `### ` a končí před dalším `### `.
- Obecná otázka, co se dělalo naposledy: čti nejvýše 5 posledních záznamů (`grep -n "^### " docs/WORKLOG.md` ukáže jejich začátky).
- Starší části čti jen tehdy, když `CURRENT_STATE.md` a vybrané záznamy nestačí.
- Celý deník čti jen na výslovný požadavek nebo když úkol vyžaduje kompletní historii.

## Rozsah a cizí změny
- Dělej jen to, co zadání říká. Nálezy mimo zadání zapiš do výsledku, neopravuj je.
- Nevracej, nemaž ani nepřepisuj cizí změny: žádné `git checkout/restore/reset/stash/clean` nad soubory, které jsi nezměnil.
- Nevytvářej commity ani nic nepublikuj, pokud to zadání výslovně nežádá.

## Upozornění specifická pro tento projekt
- Živý web `https://pay.raulcto.dev` běží z tohoto checkoutu ve vývojovém režimu: **uložená úprava v `src/` je okamžitě veřejně vidět**, úprava v `server/src/` restartuje API.
- Aplikovaných migrací v `server/drizzle/` se nedotýkej (kontrola hashe, chyba startu API). Migrace `0026` je commitnutá přesně ve verzi aplikované v DB; nikdy ji neupravuj, změnu udělej novou migrací. Nespouštěj `db:generate` (chybí snapshot `0026`, viz AUDIT N-08).
- `db:seed` maže data (`TRUNCATE`). Zápisové testy patří jen do izolované DB s prefixem `audit_`.
- Bez výslovného zadání nezapisuj do reálných dat přes UI ani API; testy a prohlížečové scénáře dělej na syntetických datech v izolované DB.
- Částky počítej přes `server/src/shared/money.ts` (haléře), mazání nahrazuje storno/archivace.
- Překryvy UI se řídí dvoustupňovým systémem podle [docs/DESIGN_RULES.md](docs/DESIGN_RULES.md): detaily záznamů, editace/vytváření entit a finanční či pronájmové pracovní postupy patří do pravého `.workspace-drawer` (`34rem` nebo `48rem` na čistém `surface` v hlavičce, těle i patičce); centrovaný modal používej pouze pro krátká potvrzení, mini-akce a široké náhledy/tisk dokumentů. Řádky bez detailu (např. platby čekající na spárování) otevírají přímo cílový pracovní drawer (`ManualPairingModal`), ne prázdný detail.

## Ověřování
- Vizuální ověření dělej přes MCP `cloudcli-browser`. Pokud není dostupné, napiš to a vizuální závěry označ jako neověřené.
- Vlastník povolil demo účet zobrazený na přihlašovací stránce pro testování vývojového webu `pay.raulcto.dev` (přihlášení, navigace, běžné interakce; vlastní testovací data označ a po ověření odstraň, cizí záznamy neměň). Povolení neplatí pro jiná prostředí; údaje nezapisuj do dokumentace, WORKLOGu ani commitů.
- Kontroly volí podle dopadu změny (příkazy v ARCHITECTURE.md): dokumentace → žádné; frontend → `npm run lint`; server → `npx tsc --noEmit` v `server/` a dotčené testy; peníze, migrace, API zápisy → `npm --prefix server run test:audit`.
- Úspěšnou kontrolu neopakuj bez důvodu (nová změna v dotčeném kódu je důvod).
- Rozlišuj provedenou akci od ověřeného výsledku: „upravil jsem X“ není „X funguje“. Nespuštěnou nebo selhanou kontrolu uveď.

## Po dokončení
- Přidej stručný faktický záznam na **konec** [docs/WORKLOG.md](docs/WORKLOG.md) podle šablony tamtéž. Kvůli přidání záznamu není nutné číst celý deník.
- [docs/CURRENT_STATE.md](docs/CURRENT_STATE.md) aktualizuj jen při významné změně (nasazení, commit rozpracovaných změn, nová překážka, změna výsledků kontrol). Udržuj ho stručný a nekopíruj do něj historii deníku.
- Při souběžné práci cizí záznamy nepřepisuj; opravu vlastního záznamu zapiš jako nový.

## Bezpečnost záznamů
Do kódu, dokumentace, WORKLOGu ani výstupů nezapisuj hesla, přístupové tokeny, obsah `.env`, osobní údaje zákazníků ani interní uvažování. Nečti ani nevypisuj hodnoty z `.env`.

## Agent skills

### Issue tracker

Úkoly a specifikace evidujeme v GitHub Issues. Před prací s issues čti `docs/agents/issue-tracker.md`.

### Triage labels

Používáme pět výchozích triage štítků. Před triage čti `docs/agents/triage-labels.md`.

### Domain docs

Projekt používá single-context: společný slovník a ADR. Před průzkumem domény čti `docs/agents/domain.md`.
