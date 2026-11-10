# Finální nezávislá revize UI — FIX
9. 11. 2026. Interní CRM, app screen, bez hero. Samostatný průchod bez subagentů podle Hallmark references/review-finish.md, AGENTS.md, design.md a DESIGN_RULES.md.

Verdikt **FIX**, nikoli ship: tři reprodukované nálezy. Src ani docs se neměnily; WORKLOG podle výslovného zadání také ne. Build/lint zajišťuje root.

## Prioritní nálezy
1. **P2 — Mobilní detail předpisu ořezává finanční akci.** Zařízení → neuhrazený předpis, 375/390 px, light i dark. „Odpis / Storno pohledávky“ končí na x=450; dialog ořezává na x=363/378, tedy 87/72 px názvu a ovladače chybí. Nejde o datovou tabulku s povoleným scrollováním. Je třeba zalomit skupinu akcí. Zdroj: /home/coder/workspace/src/components/modals/ScheduleDetailModal.tsx:419 a :426. Evidence: [geometry-evidence.json:3](geometry-evidence.json), přesné hranice řádky 7–10; [light 375](targets/light-375-schedule.png), [dark 390](targets/dark-390-schedule.png).
2. **P2 — Správa dokumentů zákazníka ořezává výběr vazby pronájmu.** Detail zákazníka → Správa dokumentů, 375/390 px, obě témata, empty/filled/error. Select vedle labelu drží x=191–474; okraj dialogu x=362/377. Chybí 112/97 px včetně šipky a části zvolené vazby. Potřebuje mobilní zalomení a omezení šířky selectu. Zdroj: /home/coder/workspace/src/components/modals/CustomerDocumentsModal.tsx:317 a :324. Evidence: [geometry-evidence.json:16](geometry-evidence.json), hranice řádky 20–23; [light 375](targets/light-375-documents.png), [dark 390](targets/dark-390-documents.png).
3. **P2 — Párování po zavření ztrácí fokus.** Platby → zaostřit Přiřadit → kliknout nebo Enter → Escape zavře dropdown → druhý Escape modal. Fokus zůstane na BODY. Reprodukováno myší i klávesnicí v obou tématech, i s čekáním na requestAnimationFrame (hlavní harness čekal až 8 s). Zdroj: /home/coder/workspace/src/components/modals/ManualPairingModal.tsx:102 a :344. Pravděpodobná příčina: autoFocus před uložením původního prvku v /home/coder/workspace/src/hooks/useDismiss.ts:113; toto vysvětlení příčiny je inference. Evidence výsledku: [focus-evidence.json:3](focus-evidence.json), čtyři kombinace na řádcích 3–32, plný focus/report.json a dark-short-final/report.json.

## Uzavření baseline podezření
- Assign-stock / assign-customer light: **uzavřeno**. S čekáním na skutečný activeElement návrat fokusu prochází desktop/mobile/short, obě témata. Původní okamžitá assertion byla chybná.
- Pairing Escape: **uzavřeno jako správná vrstvená interakce**. První Escape skryje dropdown a ponechá dialog; druhý zavře dialog. Nález 3 je až následný fokus.
- Překryv hlavičky: **uzavřeno; současný stav nepotřebuje recapture**. Skutečně prohlédnut device-verified-unique.png i nový light-375-844--devices-hallmark-device-1.png: hlavička oddělená. Nové měření headerBottom=113 a headingTop=129. Všech 72 route buněk prošlo geometrií hlavičky a kontrolou bočního ořezu ovladačů. Starý textový rozpor není důkaz současné vady.

## Skutečný rozsah
- 72 jedinečných route/theme/viewport buněk: 9 rout × 2 témata × 1440×900, 375×844, 390×844, 390×560. Dashboard, zařízení, zákazníci, platby, import, nastavení, pronajaté/skladové zařízení, zákaznický detail.
- 78 jedinečných modal buněk: 13 scénářů × 2 témata × desktop/mobile/short. Všechny otevřeny a zachyceny. 72 prošlo assertion zavření/fokusu; 6 pairing buněk selhalo návratem fokusu. Seen znamená pozorováno, nikoli bezvadný design; další dvě vady dokládá geometrická matice targets/report.json.
- Filled/error dokumenty zákazníka i pronájmu: obě témata × desktop/mobile/short. Empty v modal matici. Upload/mazání neodesílány. Termination buyout toggle přepnut bez potvrzení v obou tématech při 375/390×560.
- Krátký portálový dropdown: bounds a hit test. Nucené otevření nahoru při 390×400: menu.bottom <= trigger.top, print-media/report.json a forced-upward.png.
- PPD i VPD dosažitelné bez zápisu z existující syntetické cash transakce / vratky v kreditní knize. Oba náhledy v obou tématech. Skutečný handler Uložit PDF vytvořil iframe a zavolal print (nahrazen spy). Jeho DOM samostatně vykreslen v print media a exportován do A4 PDF; papír ověřen rgb(255,255,255), včetně dark. Čtyři PDF a snímky v print-media/, výsledky print-media/report.json. OS dialog ani fyzická tiskárna se tím neověřují.
- Hlavní stránky proscrollovány po výškách viewportu v 1440/375, navíc nastavení organizace/uživatelů a zabezpečení obou témat. Evidence scroll/report.json + dokončený scroll-final/report.json.
- Snímky skutečně prohlédnuty view_image: light/dark desktop/mobile, kontaktní indexy sheet-0..13 a extra-sheet-0..5 i jednotlivé originály prioritních nálezů. Indexy nenahrazují originály.
- Unknown CHECK_MODE odmítnut před Playwright importem: 5/5 negativních testů, unknown-mode-tests.txt. Safety: 12 pokusů o mutaci zachyceno a chybějící GET odmítnut, safety/report.json. Finální dokončené běhy mimo úmyslný safety test: žádný zápis, neznámý GET ani runtime error. Opakované default testy se nepočítají jako nová coverage.

## Hallmark závěr
Hierarchie částek, zákazníků a stavů je jasná; hustota desktopových tabulek odpovídá internímu CRM. Cobalt × Dusk se propisuje napříč obrazovkami. Největší mezera je mobilní provedení modálních ovladačů; hero ani marketingové kompozice nejsou předmětem revize. V porovnaných before/after snímcích nebyla doložena funkce, kterou by starší návrh zpřístupňoval lépe. Before capture běžely i během změn, nejde tedy o úplný historický regresní důkaz. Tři nálezy jsou současné vady, nikoli automaticky regrese.

Při opravách zachovat tabulkovou hierarchii, sémantické stavy a správné vrstvení Escape.

## Omezení a historie
Cloudcli-browser není dostupný. Evidence je **lokální Chromium, odděleně od MCP**. Sdílený preview byl pouze otevřen a zavřen; syntetická autentizace i blokování API patřily existujícímu lokálnímu harnessu. Bez .env, credentials, skutečných API dat a skutečných zápisů.

První doplňkové pokusy měly chybné URL/obálku dokumentové fixture (chybělo error:null), zastaralou roli button místo tab, jiný text transakce po cash fixture a duplicitní PPD tlačítko. Opravené pokusy jsou samostatně zachované; tato selhání nejsou nálezy aplikace. Původní interactions proces skončil 143; jeho checkpoint doplnily dokončené missing-final a dark-short-final. Žádné sčítání opakovaných buněk.

Matrix.json drží jednu pojmenovanou buňku s historií pozorování; screenshot-paths.json a extra-screenshot-paths.json obsahují cesty. V targets/report.json pass měřicí kontroly znamená úspěšný sběr geometrie; matrix buňka je fail při clippingu. Není to zamlčený úspěch UX.

Nekryté stavy: backend, autentizace, upload, import commit a ukládání finančních operací jsou vyloučené zákazem zápisů. Import po výběru/validaci výpisu, všechny větve vnořených storen/archivací/vratek, všechny validační kombinace a objemná data nejsou touto maticí potvrzeny. Nelze je odvodit z otevření hlavních dialogů. Safari/Firefox, fyzický mobil ani tiskárna nebyly použity. Proto nejde o potvrzení celkové provozní připravenosti CRM.
