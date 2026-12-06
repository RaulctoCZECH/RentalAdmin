# Design: Správa pronájmů

Společný systém všech obrazovek interního CRM. Změny systému prováděj záměrně zde a v tokenech.

## Systém
- Genre: modern-minimal. Scope: app screen, plný redesign se zachováním funkcí.
- Theme: Cobalt × Dusk podle zadání. Cobalt přináší přesnost tabulek a modrou akci, Dusk klidné břidlicové povrchy a měkčí panely.
- Režimy: světlý, tmavý a podle systému; stejný význam barev a ovládání.
- Navigace: existující levé menu s mobilním výsuvným panelem, společná hlavička s hledáním, místní filtr období u předpisů a plateb.
- Signature: přehled zákazníků s předpisy a dluhy, částky čitelné ve sloupcích.

## Tokeny
`src/tokens.css` je jediný zdroj barev, písem a měřítek.
- canvas: pozadí aplikace; surface: obsah; surface-subtle/raised/hover: kroky povrchu.
- ink, ink-secondary, muted: hierarchie textu; rule/rule-strong: dělicí linky; field-border: rozpoznatelný okraj pole.
- primary/primary-hover: modrá hlavní akce; primary-soft/primary-ink: výběr a odkazy.
- success: zaplaceno/aktivní; warning: čeká/částečně; danger: dluh/storno/chyba; info: informace.
- Každý stav má soft, border a solid variantu. Barvu doprovází text a případně významová ikona.
- Písmo: IBM Plex Sans, self-hosted s českými znaky, systémová záloha. Částky mají tabulkové číslice.
- Desktopové měřítko: nativní `rem` na Full HD i QHD, bez plošného zmenšování kořenového písma nebo CSS zoomu. Rozvržení reaguje na dostupnou šířku, důležité údaje ani formuláře se pro Full HD nezmenšují na 9px text. Sloupce pracovních tabulek mají explicitní rozdělení nezávislé na počtu aktuálně zobrazených řádků.
- Pole a tlačítka: radius 6 px, panely 10 px. Bez dekorativních gradientů a teček.

## Komponenty
- workspace-page: jednotný odsazený a vycentrovaný obsah s limitem `--workspace-width: 102rem` (1 632 px). Hlavička používá shodný `app-header-inner`; shell a navigace drží hrany viewportu i na QHD.
- page-heading: název obrazovky, krátký popis a existující primární akce.
- panel/section-heading/filter-bar: obsah, hlavička sekce a filtry.
- Tabulky: klidné vodorovné linky, čitelné řádky, částky na střed s `tabular-nums`, na tiskových dokladech vpravo, první sloupec na mobilu přichycený.
- Primární tlačítka modrá, ostatní neutrální. Pole a ovladače 36–40 px, dotykové 44 px.
- Dialogy a drawery zachovávají focus trap, Escape, dirty guard a portálové dropdowny.
- Formuláře, handlery, routy, test hooky, formátovače a finanční pravidla zůstávají zachovány.

## Pohyb a přístupnost
- Krátké animace vstupu a stavu respektují omezení pohybu. Rozměry ovladačů se při nich nemění.
- Okamžitý focus-visible, reduced-motion fallback, loading/empty/error podle existující logiky.
- Tisk dokladů zůstává světlý v obou režimech.

## Exporty
`src/tokens.css`, `src/base.css`, `src/index.css`. Tailwind 4 používá sémantické názvy tokenů.

## Výběr kategorií

`DeviceTypeSelect` sdílí přidání i úprava zařízení. Combobox nabídne všechny možnosti při otevření, filtruje při psaní a nabídne explicitní vytvoření chybějící kategorie. Výběr podporuje šipky, Enter a Escape. Přidání zařízení neobsahuje rozbalenou správu; úprava zachovává samostatnou správu s potvrzením odebrání a ochranou používaných kategorií. Kategorie se ukládají ihned v prohlížeči, nezávisle na uložení zařízení.

## Pracovní rozložení

- Detail zákazníka má na širokém displeji poměr 7:3. Hlavní sloupec obsahuje finanční souhrny (včetně zeleného *Volného kreditu*) a pracovní záložky; kontextový panel kontakty, dokumenty a bankovní účty. Na mobilu se sloupce skládají.
- KPI zákazníků a zařízení přímo filtrují tabulky. Rychlé akce jsou dostupné na hover, při fokusu a trvale na dotykových rozměrech.
- Překryvy používají dvoustupňový systém: pravý `.workspace-drawer` (`34rem` pro detail předpisu/platby a pokladnu, `48rem` pro párování, pronájmy a formuláře entit) má jednotně čistou hlavičku, posuvné tělo i pevnou patičku na `surface` (`.payment-balance-strip` přímo nad patičkou); centrovaný modal je vyhrazen pro krátká potvrzení, mini-akce a široké náhledy/tisk dokumentů.
- Záložka *Platby* u stavů čekajících na spárování (`requires_confirmation`, `unassigned`) otevírá rovnou párovací drawer místo prázdného detailu platby; plně spárovaná platba k jednomu předpisu bez kreditu otevírá přímo detail předpisu.
