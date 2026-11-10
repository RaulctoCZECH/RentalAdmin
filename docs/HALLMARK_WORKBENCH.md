# Cobalt × Dusk: pracovní rozhraní

10. 11. 2026, větev `feat/cobalt-dusk-workbench`, bez commitu.

## Změny

- Zákazník: poměr 7:3, tři finanční souhrny, pronájmy/předpisy/platby/kredit ve společném pracovním prostoru, kontakty a dokumenty vpravo.
- Zařízení a zákazníci: KPI filtrují tabulku, duplicitní přepínače odstraněny, rychlé akce dostupné myší, fokusem i na mobilu.
- Nové zařízení: segment sklad/zákazník a vyhledávatelná kategorie s explicitním vytvořením. Správa kategorií zůstává samostatně v úpravě zařízení.
- Přiřazení a pokladna: pravé panely, jeden posun obsahu, pevná patička. Párování: bankovní zdroj oddělený od návrhu, živá bilance.
- Sdílené portálové menu je součástí vlastnického dialogu i pro outside-dismiss. Finanční handlery a API zachovány.

## Ověření

- `npm run build`: úspěch.
- `npm run lint`: úspěch po opravě nepoužívaného importu; závěrečný běh po poslední interakční opravě zaznamenán v WORKLOGu.
- Hallmark nad `src`: 0 FAIL, 8 WARN, 11 DISMISSED. Varování dlouhých českých akcí ponechána pro responzivní zalamování. Přesná vyžádaná paleta zaznamenána v tokenech.
- Lokální syntetická sada: 8/8. Kategorie/vytvoření/dirty guard, zákazník 1440 a 390 px v obou tématech, přiřazení i hotovost při 1280×560, žádné API zápisy ani runtime chyby. Evidence `/tmp/cobalt-verified-final/report.json`, dočasný harness `/tmp/cobalt-drawer-check.mjs` využívá fixture interception existujícího skriptu.
- Nezávislá revize kódu odhalila opětovné otevření stále fokusovaného comboboxu kliknutím; opraveno.
- První širší browser sada selhala timeouty navigace během souběžného buildu. Cílený harness vyžadoval opravu přepnutí tématu mimo mobilní sidebar a čekání na dokončení vstupní animace před měřením. Tyto původní běhy nejsou vydávány za úspěch.

## Omezení

MCP cloudcli-browser není dostupné. Hallmark render se nespustil kvůli chybějícímu puppeteer-core; lokální Playwright je samostatná vrstva evidence. Vizuální připravenost ani produkční finanční připravenost nejsou potvrzené. Živá data nebyla zapisována, backend ani migrace upraveny. Úplná regresní matice párování a všech existujících dialogů nebyla zopakována.
