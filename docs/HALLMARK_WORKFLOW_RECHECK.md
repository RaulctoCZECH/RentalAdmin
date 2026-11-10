# Cílené dokončení UX: kategorie, platby a QHD

9.–10. 11. 2026, `feat/hallmark-cobalt-dusk-polish`, bez commitu. Navazuje na [předchozí plošný audit](HALLMARK_FINISH_AUDIT.md). Obecné označení připravenosti bylo širší než tehdy doložená kontrola pracovních postupů; tento průchod řeší konkrétní uživatelské výhrady.

## Co se změnilo

- **Kategorie zařízení:** přidání a editace používají sdílený nativní select se všemi volbami. Správa je oddělená od výběru; obsahuje explicitní přidání a viditelné odebrání, potvrzení a ochranu používaných kategorií. Zrušeno skryté odebírání při hoveru ve výběrovém seznamu. Klávesnice používá standardní chování selectu.
- **Opětovné přidání:** opraven skutečný problém v AppContext: dříve zůstával název v hiddenDeviceTypes. Přidání nyní odstraní skrytí a závislost useMemo zahrnuje tento stav. Obnova funguje i po reloadu. Kategorie zůstávají uložené v daném prohlížeči, produkt tuto hranici vysvětluje.
- **Hotovost a párování:** méně dekorativních ikon, vnořených karet a opakovaných odznaků; vybrané předpisy a částky jsou ve společné pracovní oblasti. Souhrn jasně rozlišuje úhradu/kredit; hlavní akce pojmenovává skutečný zápis. Automatické rozdělení již není označeno jako zaplacení ani interním termínem FIFO. Algoritmus, částky, účtování a API beze změny.
- **Krátké okno:** metadata párování odrolují, patička zůstává dostupná. Dva předpisy a částečné úhrady prověřeny při 375×560 v obou tématech.
- **QHD:** odstraněno omezení celého shellu na 1920 px, které odsouvalo i navigaci od kraje. Menu drží levý okraj; pracovní obsah a hlavička mají společný limit 1760 px. Testováno 2560×1440, 1920×1440 a 1440×1440 v obou tématech. Řádky se neprotahují do výšky jen kvůli zaplnění obrazovky.
- **Balast:** odstraněn opakovaný podtitulek hlavičky (zůstává tooltip), dekorativní mince prázdných stavů a jejich zbytečná minimální výška. Významové stavové a akční ikony zůstávají.

## Výsledek nezávislé revize

**SHIP, 0 materiálních otevřených nálezů v pojmenovaných postupech.** Originály snímků byly skutečně prohlédnuty, ne pouze geometricky změřeny.

| Oblast | Skutečný rozsah |
| --- | --- |
| Kategorie | 8 kombinací Add/Edit × 1440/375 × light/dark; výběr, klávesnice, duplicita, použitá kategorie, zrušení/potvrzení odebrání a dirty guard |
| Obnova kategorie | V každém scénáři add→remove→re-add stejného názvu bez resetu storage mezi kroky, ověřena i po reloadu |
| Platby | 4 aktuální scénáře hotovost/párování při 375×560 v obou tématech; dva předpisy, částečné úhrady, správné souhrny a dostupná patička |
| Fokus | 4 kombinace myš/klávesnice × témata, počáteční fokus, dva vrstvené Escape a návrat na spouštěč |
| Desktop | 6 kombinací 1440/1920/2560 × témata, menu u hrany a hlavička/obsah zarovnané |
| Mobil | 2 kombinace témat při 375×560, navigace a globální hledání do detailu |

Tyto počty se nesčítají s historickými maticemi jako nové unikátní pokrytí celé aplikace. První kategorie-agent report ještě evidoval původní AppContext chybu; rozhodující je pozdější nezávislý test obnovení po její opravě.

Po změnách prošly `npm run lint`, `npm run build`, Hallmark celého src (50 souborů, 0 Floor/Reflex/nevyřešených WARN) a aktualizovaná výchozí sada 27/27. Test krátkého portálového menu nyní používá zákaznické hledání; kategorie jsou záměrně nativní select. Nejde o oslabení geometrické kontroly portálů.

## Evidence a hranice

- `.hallmark/workflow-audit/REVIEW.md`, `report.json`, `summary.json`: nezávislá revize a výsledky.
- `.hallmark/workflow-audit/default-regression.json`: 27/27 základních regresí.
- `.hallmark/workflow-audit/qhd-captures.json`: šest desktopových geometrií + kontrola bezpečnosti; vlastní malý capture probe nevytváří globální coverage matrix, proto jeho `coverageComplete:false` není selhání geometrických kontrol ani potvrzení plného auditu.
- `/tmp/hallmark-category-ux/`, `/tmp/hallmark-payment-ux/`, `/tmp/hallmark-qhd/`, `/tmp/hallmark-workflow-review/`: snímky a dílčí běhy včetně historie oprav harnessu.

Pouze lokální Chromium se syntetickými zachycenými API odpověďmi a izolovaným browser contextem. Žádné skutečné zákaznické záznamy ani skutečné API zápisy; zkoušené změny kategorií jsou v testovacím localStorage. `cloudcli-browser` není dostupné, vizuální potvrzení tímto MCP zůstává neověřené. Nepotvrzuje to Safari, fyzický telefon, serverové odesílání/validace, všechny částkové kombinace ani finanční/provozní připravenost. Ta se tímto průchodem nemění.
