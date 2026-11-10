# Redesign CRM: Cobalt × Dusk

Nejnovější cílené dokončení kategorií, plateb a QHD: [HALLMARK_WORKFLOW_RECHECK.md](HALLMARK_WORKFLOW_RECHECK.md), nezávislý verdikt SHIP pro uvedené postupy.


Aktuální dokončení: [HALLMARK_FINISH_AUDIT.md](HALLMARK_FINISH_AUDIT.md). Tento audit nahrazuje starší zobecněná tvrzení o pokrytí: odděluje reálnou matici, cílené opravy, testy harnessu a MCP/live omezení. Viz aktuální `.hallmark/final-audit/`.


9. 11. 2026: výchozí redesign commitnut na větvi `feat/hallmark-cobalt-dusk` (`6a5371e`), navazující finální UI/UX polish probíhá na větvi `feat/hallmark-cobalt-dusk-polish`. Předchozí konfigurace skills v `AGENTS.md`, `docs/agents/` a deníku byla zachována; výchozí patch a neversionované soubory jsou soukromě v `/tmp/rental-hallmark-baseline-cwd4s4jp`.

## Finální UI/UX polish (`feat/hallmark-cobalt-dusk-polish` — 1. a 2. průchod)

- **Sjednocený systém Cobalt × Dusk:** jemnější elevace tmavých povrchů (`--color-canvas`, `--color-surface`, `--color-rule`, `--shadow-card`) a sjednocené rozestupy na 4px mřížce (`--space-*`) při zachování identické geometrie mezi světlým a tmavým režimem.
- **Sjednocený systém modálních dialogů (`src/components/modals/*`):** sjednocené rozměry (`max-w-md`, `max-w-lg`, `max-w-2xl`, `max-w-3xl`, `max-w-4xl`), neutrální záhlaví (`px-5 py-3.5 bg-surface-subtle border-b border-rule`) s kontextovou ikonou (`p-1.5 rounded-md bg-primary-soft text-primary-ink border border-primary/20`), čistá struktura formulářových sekcí v těle dialogu (`p-5`) a ukotvené zápatí (`px-5 py-3 bg-surface-subtle border-t border-rule`). Odstraněna výrazně barevná záhlaví dialogů a nadbytečně zanořené modré/zelené/oranžové kontejnery.
- **Detail zákazníka (`CustomersView.tsx`):** přeskupen do dvou čistých `.panel` bloků ve stylu Stripe Dashboard — (1) kompaktní identita zákazníka s rychlými kontakty a akcemi + horizontální 5sloupcový finanční KPI pruh (`divide-x divide-rule`), (2) vyvážený 3sloupcový panel (`divide-x divide-rule`) pro *Kontaktní a fakturační údaje*, *Dokumenty* (kompaktní řádky s neutrálními štítky bez křiklavých modrých odznaků) a *Bankovní účty pro párování*. Sjednocen stavový filtr předpisů a odstraněno růžové podbarvení řádků po splatnosti.
- **Detail zařízení (`DevicesView.tsx`):** sjednocen s detailem zákazníka — kompaktní identita zařízení + 3sloupcový finanční souhrn (`divide-x divide-rule`) v prvním panelu, následovaný 3sloupcovým panelem (`divide-x divide-rule`) pro *Nájemce / Kupující*, *Smlouva a parametry plateb* a *Umístění / instalace*.
- **Správa dokumentů (`CustomerDocumentsModal.tsx`, `RentalDocumentsModal.tsx`):** seznam existujících dokumentů povýšen na primární sekci, nahrávací zóna odsunuta do kompaktní sekundární sekce pod seznamem, křiklavé modré štítky nahrazeny neutrálními (`bg-surface-raised border border-rule text-ink-secondary`) a akce stažení/smazání jsou trvale viditelné.
- **Klíčové finanční a nájemní dialogy (`CashPaymentModal.tsx`, `AssignDeviceModal.tsx`, `AssignDeviceToCustomerModal.tsx`, `EditCustomerModal.tsx`, `PurchaseDeviceModal.tsx`, `TerminateLeaseModal.tsx`):** sjednocené výběrové karty (`border-primary bg-primary-soft/50 shadow-2xs`), kompaktní přehledy a souhrnné panely těsně nad zápatím, opravená mřížka polí v `EditCustomerModal.tsx` a klidná struktura sekcí A–G v `TerminateLeaseModal.tsx`.
- **Sdílené komponenty (`StatusBadge.tsx`, `AsyncState.tsx`):** sjednocené rozměry stavových štítků (`rounded-md font-semibold whitespace-nowrap`) a vylepšené `EmptyState` se středovou ikonou, titulkem a volitelným popisem.
- **Přehled zákazníků (`CustomersView.tsx`), Přehled plateb (`DashboardView.tsx`), Transakce (`PaymentsView.tsx`) a Zařízení (`DevicesView.tsx`):** kompaktní KPI pruhy, sjednocené filtrační lišty v záhlaví panelů tabulek a vylepšená typografie částek (`tabular-nums`, zarovnání doprava).

## Implementováno (základ `feat/hallmark-cobalt-dusk`)

- Společné sémantické tokeny pro světlé plochy Cobaltu a tmavé břidlicové plochy Dusku, čitelné tabulkové částky a jednotné ovladače.
- Světlý / tmavý / systémový režim. Volba je dostupná v menu, přihlášení a nastavení, přetrvá reload i další záložky. Inicializační skript čte preferenci před prvním vykreslením; systémový režim reaguje přímo přes CSS.
- Upraveny shell, navigace, hlavička, přihlášení, přehled, zařízení a zákazníci včetně detailů, platby, import a nastavení. Dialogy a sdílené komponenty používají stejné tokeny.
- Přehled staví do popředí skutečné předpisy, dluhy a nepřiřazené platby. Mobilní souhrn neopakuje počet předpisů z hlavičky; zobrazuje čtyři peněžní metriky. Filtry využívají dostupnou šířku, tabulky mají přichycený první sloupec.
- Lokálně dodané písmo IBM Plex Sans včetně českých znaků a licence OFL. Nevyžaduje externí font službu při používání aplikace.
- Zachovány routy, handlery, identifikátory polí, API, finanční výpočty, dirty guard, focus trap a portálové výběry. Backend ani migrace nebyly upraveny.
- Pravidla pro další práci: [design.md](../design.md), [DESIGN_RULES.md](DESIGN_RULES.md).

## Evidence a její hranice

| Vrstva | Výsledek |
| --- | --- |
| Frontend TypeScript | `npm run lint` prošel |
| Produkční sestavení frontendu | `npm run build` prošel |
| Statický Hallmark a kontrola zachování | 0 Floor / 0 Reflex; sledované odkazy 8/8, pole 7/7, handlery 400/400 |
| Hallmark render | Přihlašovací obrazovka v pěti desktopových/mobilních snímcích; po opravě kontrastu bez Floor nálezů |
| Lokální Playwright | 33 unikátních kontrol včetně cílené kontroly finální mobilní hustoty; syntetické zachycené API odpovědi, skutečné API mutace blokovány |
| Vizuální revize | Samostatný reviewer posoudil skutečně načtené snímky před/po; upravena hustota přehledu, šířka filtrů a čitelnost validace |
| MCP a živý provoz | `cloudcli-browser` není dostupné; není potvrzeno ověření tímto MCP ani integrační ověření živého backendu |

Prohlížečové kontroly pokrývají osm desktopových rout/detailů a odpovídající mobilní navigaci, hledání, filtr zařízení, dirty guard, portálový dropdown v 1280×560, režimy/persistenci/prepaint, systémové přepnutí, klávesnicový fokus a šířky 320–390 px. Ověřeno deset kontrastních párů v obou režimech; skutečná tmavá validační hláška dosáhla 9,06:1. Finální mobilní přehled má dva řádky filtrů po 44 px; první zákazník začíná na y=760 při šířce 375 px (celý řádek se vejde do výšky 844 px), při šířce 320 px na y=826 (částečně viditelný). Jeden historický navigační timeout zůstal v reportu; cílený focus recheck prošel.

Tiskové styly zachovávají světlý doklad v obou režimech, ale tisk PPD/VPD nebyl v prohlížeči znovu ověřen. Neověřeny všechny jednotlivé finanční operace, všechny varianty všech dialogů, fyzický telefon, tiskárna, čtečka obrazovky ani jiné prohlížeče. Serverové/DB testy se nespouštěly, protože doménové výpočty, API a zápisy zůstaly beze změny. Předchozí finanční/provozní verdikt v `CURRENT_STATE.md` tento UI redesign nemění.

Snímky obsahují pouze syntetická data. Celostránkové snímky dočasně rozbalují interní scrollovací kontejner a poté přesně obnoví původní styly; viewportové snímky zachycují skutečné rozložení.

## Reprodukce

`node scripts/hallmark-ui-check.mjs` používá Playwright dostupný přes Node resolution; alternativně nastav `PLAYWRIGHT_MODULE` na jeho modul. Aplikace musí běžet na loopback Vite serveru, standardně `http://127.0.0.1:3000`. Harness zachytí všechny `/api` požadavky a zablokuje každou mutaci.

Další režimy skriptu volí `HALLMARK_CHECK_MODE`: `theme-prepaint`, `focus`, `density`, `full-capture`. Výstupy standardně míří do `/tmp/rental-hallmark-ui`, změnit je lze přes `HALLMARK_OUTPUT`.

- Trvalý souhrn evidence: `.hallmark/verification.json`.
- Lokální vizuální srovnání: `.hallmark/compare.html`.
- Dočasný původní dashboard: `/tmp/rental-hallmark-before-full-ui/dashboard-full.png`.
- Finální snímky a cílené reporty: `/tmp/rental-hallmark-full-ui/`.

## Úpravy textů

Fakta, částky, formátování peněz, podmínky, souhlasy a význam akcí zůstaly zachovány. Změny prezentace textů:

| Před | Po / důvod |
| --- | --- |
| `Transakce & Pokladna` | `Transakce a pokladna` |
| `PŘEVOD`, velká jména měsíců a prostrkané verzálkové štítky | Běžná větná podoba a neprostrkané štítky |
| `Vytvořit chybějící předpisy · <období>` | `Vytvořit chybějící předpisy`; období je ve společné hlavičce |
| `Nezaplaceno (v termínu)` ve filtru | `Nezaplaceno`; význam zůstává v dostupném názvu a vysvětlujícím titulku |
| Opakovaný popis zákazníků pod titulkem tabulky | Vypuštěna duplicitní věta; stejná informace je v titulku a zúčtovacím období |
| Dekorativní tečky, šipka za akcí, spojování metadat tečkami | Významové ikony, oddělená pole nebo běžná interpunkce |
| Samostatná pomlčka jako statický fallback | `Neuvedeno`; interní hodnoty a výpočty nezměněny |
| `STORNOVÁNO — neplatný doklad o úhradě` | `STORNOVÁNO: neplatný doklad o úhradě` |
| `...` ve stavových textech | Typografická výpustka `…` |

Přidány věcné názvy/popis obrazovek a přístupné názvy ovladačů. Přihlášení používá stávající názvy oblastí zařízení, zákazníci a platby; žádné nové metriky, reference, zákaznická loga nebo fotografie nevznikly.
