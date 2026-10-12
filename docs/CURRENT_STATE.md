# Aktuální stav projektu

Ověřeno: **2026-10-12**, po uspořádání Gitu (agent Claude, viz `WORKLOG.md`). Stručný přehled aktuálního stavu; historie patří do `WORKLOG.md` a nekopíruje se sem. Aktualizovat jen při významné změně (nové nasazení, commit rozpracovaných změn, nová překážka, změna výsledků kontrol). Detailní nálezy jsou v [AUDIT.md](AUDIT.md), architektura v [ARCHITECTURE.md](ARCHITECTURE.md).

## Repozitář

- Větev `refactor/autonomous-deep-audit-and-unification`, bez remotu a bez upstreamu (nic nebylo publikováno). Lokální commity z 12. 10. 2026 nad `b824bf6`: `b12e4ad` migrace `0026`, `7518442` politika dokumentů, `73c3bd3` zákazník a formulář, `f7966b4` finance/storno backend, `778bdb6` stavy plateb a routing UI, `9962c8e` testy a nástroje; po nich následuje commit dokumentace.
- Záloha stavu před commity: `/home/coder/git-backups/workspace-20261012-184639` (HEAD, patch vůči HEAD, kopie neverzovaných souborů, kopie migrace `0026` s SHA-256). Mimo repozitář, oprávnění 700.
- Necommitnuté **záměrně** (samostatné úkoly): `src/components/views/LoginView.tsx` (banner „DEMO VERZE“, demo přístup, AUDIT N-01) a `src/index.css` (globální přebití barev textu, AUDIT N-15); neverzované `docs/audit-evidence/`, čtyři `install-*.py`/`fix-agy-daemon-detection.py` (nástroje CloudCLI/AGY mimo projekt) a `test_soubor.txt`. Nevracet je a nemazat.
- Migrace `0026` je commitnutá ve verzi aplikované v DB (hash shodný, AUDIT N-08). Otevřené: chybí `0026_snapshot.json` (nevytvářet naslepo, `db:generate` nespouštět) a čistá instalace nebyla ověřena v izolované DB.

## Ověřené kontroly (12. 10. 2026)

| Kontrola | Výsledek |
| --- | --- |
| `npx tsc --noEmit` v kořeni | bez chyb |
| `npx tsc --noEmit` v `server/` | bez chyb |
| 6 testovacích souborů bez DB | 36 testů, 36 úspěšných |
| Po každém z commitů `b12e4ad`–`9962c8e` v dočasném `git worktree` | `tsc --noEmit` kořen i `server/` bez chyb; DB-free testy (po posledním commitu 36/36) bez selhání |
| Integrační testy, `npm run build`, `test:audit` | v tomto běhu **nespuštěno** |

Poslední známý úplný běh (z `LIVE_UI_AUDIT_FIX_REPORT.md`, 5. 10. 2026, před dalšími změnami): 38/38 testů včetně integračních v izolované DB, build frontendu i serveru úspěšný.

## Živá instance `https://pay.raulcto.dev`

- Dostupná; `GET /api/health` → `success: true`, `db: "connected"`; neautentizované API volání vrací 401.
- Běží z tohoto checkoutu ve vývojovém režimu (Vite dev server + `tsx watch`, `NODE_ENV=development`) za Cloudflare tunelem. Uložená změna v `src/` je okamžitě veřejně vidět.
- Přihlašovací stránka veřejně vypisuje a předvyplňuje demo přístup (AUDIT N-01). Zda účet v živé DB funguje, nebylo ověřeno.
- DB obsahuje provozní data a také zanechaná syntetická testovací data (zákazníci `CUST-013` až `CUST-018`, stornované testovací PPD; inventář v `docs/audit-evidence/test-data.json`).

## Rozpracované

- Opravy po auditu živého UI (B01–B13, U01, U07 aj., `LIVE_UI_AUDIT_FIX_REPORT.md`) jsou lokálně commitnuté mimo `LoginView.tsx` a `index.css`. Nespecifikované body U02, U03, U06, U08–U11 z tohoto reportu nebyly řešeny.
- Starý stornovaný říjnový předpis uchovává v DB zůstatek 3 100 Kč; platební cesty jej vylučují podle stavu (`LIVE_UI_AUDIT_FIX_REPORT.md`).
- Nálezy N-01 až N-22 z `AUDIT.md` čekají na rozhodnutí vlastníka; žádný nebyl opraven.

## Překážky a omezení

- cloudcli-browser nemá nastavitelný viewport (pevně 1440×900), takže **mobilní zobrazení nelze tímto nástrojem vizuálně ověřit**.
- Pro ověření přihlášených obrazovek jsou potřeba přihlašovací údaje přidělené uživatelem; údaje zobrazené na přihlašovací stránce se nepoužívají.
- Integrační testy vyžadují `AUDIT_INTEGRATION=1` a roli s právem `CREATE DATABASE` (`npm --prefix server run test:audit`).
- Žádná CI; kontroly se spouštějí ručně.
- `npm --prefix server run db:seed` maže provozní tabulky; nespouštět.

## Instrukce agentů

- Vstupní soubor je `/home/coder/workspace/AGENTS.md`; ten odkazuje na dokumenty v `docs/`.
- Načítání je pro Codex i AGY ověřeno jen z vestavěných řetězců nainstalovaných binárek, nikoli živým během. Postup ověření je na konci `ARCHITECTURE.md`.
