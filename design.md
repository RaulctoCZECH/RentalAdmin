# Design: Správa pronájmů

Společný systém všech obrazovek interního CRM. Změny systému prováděj záměrně zde a v tokenech.

## Systém
- Genre: modern-minimal. Scope: app screen, plný redesign se zachováním funkcí.
- Theme: Cobalt × Dusk podle zadání. Cobalt přináší přesnost tabulek a modrou akci, Dusk klidné břidlicové povrchy a měkčí panely.
- Režimy: světlý, tmavý a podle systému; stejný význam barev a ovládání.
- Navigace: existující levé menu s mobilním výsuvným panelem, společná hlavička s hledáním a obdobím.
- Signature: přehled zákazníků s předpisy a dluhy, částky čitelné ve sloupcích.

## Tokeny
`src/tokens.css` je jediný zdroj barev, písem a měřítek.
- canvas: pozadí aplikace; surface: obsah; surface-subtle/raised/hover: kroky povrchu.
- ink, ink-secondary, muted: hierarchie textu; rule/rule-strong: dělicí linky; field-border: rozpoznatelný okraj pole.
- primary/primary-hover: modrá hlavní akce; primary-soft/primary-ink: výběr a odkazy.
- success: zaplaceno/aktivní; warning: čeká/částečně; danger: dluh/storno/chyba; info: informace.
- Každý stav má soft, border a solid variantu. Barvu doprovází text a případně významová ikona.
- Písmo: IBM Plex Sans, self-hosted s českými znaky, systémová záloha. Částky mají tabulkové číslice.
- Pole a tlačítka: radius 8 px, panely 14 px. Bez dekorativních gradientů a teček.

## Komponenty
- workspace-page: jednotný odsazený a vycentrovaný obsah s limitem 1760 px. Hlavička používá shodný `app-header-inner`; shell a navigace drží hrany viewportu i na QHD.
- page-heading: název obrazovky, krátký popis a existující primární akce.
- panel/section-heading/filter-bar: obsah, hlavička sekce a filtry.
- Tabulky: klidné vodorovné linky, čitelné řádky, částky vpravo, první sloupec na mobilu přichycený.
- Primární tlačítka modrá, ostatní neutrální. Pole a ovladače 36–40 px, dotykové 44 px.
- Dialogy zachovávají focus trap, Escape, dirty guard a portálové dropdowny.
- Formuláře, handlery, routy, test hooky, formátovače a finanční pravidla zůstávají zachovány.

## Pohyb a přístupnost
- Jen krátká změna barvy nebo stavu; žádné animace dekorace, velikosti či pozice.
- Okamžitý focus-visible, reduced-motion fallback, loading/empty/error podle existující logiky.
- Tisk dokladů zůstává světlý v obou režimech.

## Exporty
`src/tokens.css`, `src/base.css`, `src/index.css`. Tailwind 4 používá sémantické názvy tokenů.

## Výběr kategorií

`DeviceTypeSelect` sdílí přidání i úprava zařízení. Nativní výběr nabízí všechny možnosti; správa je samostatně rozbalitelná. Ve výběru nejsou mazací akce. Používanou kategorii nelze odebrat, ostatní odebrání vyžaduje potvrzení. Změny se ukládají ihned v daném prohlížeči a jsou nezávislé na uložení zařízení. Opětovné přidání názvu obnoví i dříve skrytou možnost.
