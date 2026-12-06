# Pravidla návrhu UI

Platí pro `src/`. Aktualizováno 9. 11. 2026 při uživatelem schváleném redesignu Cobalt × Dusk. Společný vizuální systém je v [design.md](../design.md); autoritativní hodnoty barev, písma a měřítek jsou v [src/tokens.css](../src/tokens.css). Starší popis přímých Tailwind barev a velmi drobného písma byl tímto redesignem nahrazen.

## Vizuální systém

- Používej sémantické tokeny, nikoli pevné barvy nebo Tailwind palety `slate`, `blue`, `emerald` apod. Povrchy, text, akce a stavy mají vlastní role v `tokens.css`.
- Stejná obrazovka musí fungovat ve světlém i tmavém režimu. `ThemeProvider` a `ThemeSwitcher` podporují také systémovou volbu, synchronizaci mezi záložkami a uložení preference. Inicializace v `index.html` čte volbu před prvním vykreslením.
- Stav není sdělen jen barvou: používej český text a významovou ikonu přes `StatusBadge`/`statusPresentation`. Zelená znamená uhrazeno/aktivní, červená dluh/storno/chybu, jantarová čekání/částečné plnění, neutrální sklad/archivaci/odpuštění.
- Písmo IBM Plex Sans je lokálně v `public/fonts/` včetně licence a českých znaků. Částky v tabulkách jsou na střed s `tabular-nums`, na tiskových dokladech vpravo. Identifikátory také používají tabulkové číslice; pro štítky nepoužívej monospace, verzálky ani prostrkání.
- Stránky skládají `workspace-page`, `page-heading`, `page-title`, `page-description`, `panel`, `section-heading`, `filter-bar`, `data-table` a souhrny `kpi-strip`. Jejich pravidla jsou v `src/index.css`.
- Akce a pole mají společné velikosti, rozeznatelné okraje a okamžitý `focus-visible`. Nepoužívej `transition-all` nebo animace rozměrů; vstupní/přechodové mikro-animace (`page-enter`, `panel-enter`, `drawer-slide-in`, `dialog-pop-in`, `popover-enter`) používají krátké `transform`/`opacity` bez změny geometrie a respektují `prefers-reduced-motion: reduce`.
- KPI pásy přehledových stránek (`.kpi-strip` i `.monthly-totals`) sdílejí na desktopu minimální výšku `--kpi-min-height: 5.125rem` (`82 px`). Na mobilu se měsíční souhrn skládá po řádcích a částky se nezalamují.
- Upravuj rozvržení uvnitř vlastníka komponenty. Zachovej routy, handlery, identifikátory, test hooky, formulářová pole, API a doménové výpočty.

## Komponenty a formuláře

| Potřeba | Použít |
| --- | --- |
| Tlačítko | `components/ui/Button`, existující přímo vykreslené akce musí respektovat stejné tokeny a stavy |
| Stav domény | `StatusBadge`, `Badge`, `utils/statusPresentation` |
| Načítání / chyba / prázdno | `LoadingState`, `ErrorState`, `EmptyState`, `Skeleton` |
| Potvrzení | `useConfirmation()` z `ConfirmDialog`, nikoli nativní confirm/alert/prompt |
| Rozbalovací výběr v dialogu | `FloatingDropdown`, portál zahrnout do `useDismiss` |
| Datum | `CzechDateInput` |
| Soubory | `FileDropzone` a sdílená `documentPolicy` |
| Stránkování a řazení | `TablePagination`, `SortableHeader`, `useTableSort`. Patička tabulky má rozsah vlevo, přepínač 5/10/50 uprostřed a stránky vpravo |
| Režim vzhledu | `ThemeProvider`, `ThemeSwitcher` |

- UI je česky. Datum, období, Kč a telefon formátuj přes `utils/formatters.ts`. Částky zadávej a zobrazuj pouze v celých Kč podle `CURRENT_STATE.md`.
- Každé pole má viditelný label a programový název; chybu svazuj přes `aria-invalid` a `aria-describedby`. Validaci provádí `useBlurValidation` a sdílená schémata.
- Rozepsaná data chrání `useDirtyForm`, `dirtyRegistry` a `NavigationGuard`; nedatová pole jako hledání používej s `data-no-dirty`. Změna portálového výběru musí označit formulář jako změněný.
- Během ukládání zablokuj opakované odeslání, zachovej čitelný popis akce. Finanční zápisy potvrzuje server, ne optimistická změna.
- Ponech existující loading/empty/error stavy; nově navržený stav nesmí předstírat úspěch bez odpovědi API.

## Navigace, dialogy a mobil

- Existující levé menu obsahuje přehled, zařízení, zákazníky, platby a import; dole nastavení a volbu vzhledu. Pod `lg` je výsuvné. Hledání je v hlavičce. Měsíc předpisu se vybírá v měsíčním přehledu, datum platby ve výpisu plateb. Provozní přehledy ukazují současný stav.
- Hluboké odkazy `/devices/:deviceId` a `/customers/:customerId` zachovávají výběr. Neznámá URL nabízí návrat na přehled.
- Dialog má dostupný název, `role="dialog"`, `aria-modal`, zachycení a vrácení fokusu, Escape a ochranu rozepsaných dat. Krátký viewport nesmí odříznout akce.
- Portálové menu se nesmí schovat za patičku; musí umět otevření nahoru podle dostupného místa.
- Tabulky mohou vodorovně posouvat vlastní oblast. První sloupec je na mobilu přichycený; celá stránka nesmí přetékat.
- Tisk dokladů zůstává světlý v obou režimech přes `printable-receipt-card` a tiskové tokeny.

## Ověření změny

1. Frontend: `npm run lint`, při změně systému nebo struktury také `npm run build`.
2. Desktop i mobil, oba režimy, klávesnice, modální výběry a dirty guard. Kontroluj kontrast skutečných povrchů, nejen názvy tokenů.
3. Vizuální MCP ověření podle `AGENTS.md`. Není-li `cloudcli-browser` dostupné, výslovně uveď omezení; lokální Playwright je samostatná vrstva evidence.
4. `scripts/hallmark-ui-check.mjs` ověřuje UI proti syntetickým browser fixtures. Všechny API požadavky zachytí a mutace blokuje; neověřuje backend ani nasazené obchodní workflow.

## Jednotné rozměry dialogů a formulářů

Používej `dialog-heading`, `dialog-body`, `dialog-actions`, `form-panel`, `form-grid`, `form-control` v `src/index.css` a styly drawerů v `src/components/modals/modal-workspace.css`. Responzivní rozložení drž ve stejné CSS vrstvě jako jeho základ. Na mobilu zkontroluj také vnitřní skupiny akcí a select s dlouhými option texty: rodič musí dovolit zalomení a pole `min-width:0`. Počáteční fokus párování řídí `useFocusTrap` pomocí `data-initial-focus`; React autoFocus nesmí předběhnout uložení spouštěcího prvku. Geometrii dialogů měř uvnitř skutečného fixed overlay, nikoli podle clippingu workspace, ze kterého overlay uniká.

## Překryvy: Pravý drawer vs. Centrovaný modal

Rozhraní používá dvoustupňový systém překryvů podle charakteru úkolu (jediný univerzální tvar pro potvrzení i složité agendy nepoužívej):

| Typ překryvu | Kdy použít | Šířka a role | Příklady |
| --- | --- | --- | --- |
| **Pravý drawer** (`.workspace-drawer-overlay` + `.workspace-drawer`) | Detaily záznamů, finanční a pronájmové workflow, formuláře entit (vytváření i úprava) a správa dokumentů (zákazníka i pronájmu), kde zůstává čitelný kontext karty | **`34rem` (`544 px`)** pro kompaktní detaily, pokladnu a dokumenty (`.schedule-detail`, `.cash-collection`, `.documents-drawer`); **`48rem` (`768 px`)** pro vícesloupcové formuláře, párování a ukončení pronájmu | `ScheduleDetailModal`, `ScheduleAdjustmentDrawer`, `TransactionDetailModal`, `CashPaymentModal`, `ManualPairingModal`, `TerminateLeaseModal`, `AssignDeviceModal`, `AssignDeviceToCustomerModal`, `AddDeviceModal`, `EditDeviceModal`, `PurchaseDeviceModal`, `EditCustomerModal`, `CustomerDocumentsModal`, `RentalDocumentsModal` |
| **Centrovaný modal** (`max-w-md`/`lg` nebo `max-w-4xl`/`5xl`) | Krátká potvrzení či jednoúčelové mini-akce a široké náhledy / tisk dokumentů | Kompaktní (`max-w-md`–`max-w-lg`) pro potvrzení a drobné akce; široký (`max-w-4xl`) pro A4 tisk dokladů | `ArchiveDeviceModal`, `ConfirmDialog`, potvrzení odpárování/storna (`stornoAlloc`), výsledek bankovního importu, `ReceiptModal` |

- **Pravidlo jedné aktivní vrstvy draweru (`single-drawer-layer`):** V jeden okamžik smí být v DOM otevřený nejvýše jeden `.workspace-drawer-overlay` (nikdy dva drawery překryté přes sebe). Vnořené akce otevřené z detailu předpisu (`ScheduleDetailModal` → `CashPaymentModal` / `ScheduleAdjustmentDrawer`) dočasně přepnou obsah téže vrstvy s akcí `Zpět` a vrácením fokusu na spouštěcí tlačítko; globální překryvy v `AppContext` jsou vzájemně výlučné a zavírají se při změně cesty.

- **Anatomie `.workspace-drawer` (`modal-workspace.css`):** `.dialog-heading`, `.dialog-body` i `.dialog-actions` používají jednotné čisté pozadí `var(--color-surface)` bez šedých pruhů `bg-surface-subtle` v hlavičce či patičce. Souhrnný finanční pruh `.payment-balance-strip` sedí přímo nad `.dialog-actions`.
- **Potvrzení uvnitř draweru:** vložená potvrzení (odpárování platby, storno PPD) vykresluj jako kartu v těle nebo bezprostředně nad `.dialog-actions`, aby tlačítka v patičce zůstala na desktopu v jednom přehledném řádku.
- **Řazení detailů a akcí (žádné prázdné detaily):**
  - Na záložce `Platby` stavy čekající na přiřazení (`requires_confirmation`, `unassigned`, `hasPaymentDetail(tx) === false`) nezobrazují tlačítko *Detail platby* a při kliknutí na řádek i na akci otevírají rovnou párovací drawer `ManualPairingModal`.
  - Plně spárovaná platba patřící jedinému předpisu bez kreditu (`unifiedScheduleForPayment`) otevírá rovnou `ScheduleDetailModal`; rozdělené platby, kreditní platby a storna otevírají `TransactionDetailModal`.
  - Na kartě zákazníka zobrazuj v souhrnném KPI pruhu zelený **Volný kredit** (připraveno k zápočtu), nikoli poslední platbu.

## Kategorie, platební pracovní postup a široké monitory

- `DeviceTypeSelect` sdílí přidání i úprava zařízení. Vyhledávatelný combobox nabízí inline vytvoření; samostatná správa zůstává pouze v úpravě zařízení. Přidání je explicitní a odebrání viditelné s potvrzením a ochranou použitých typů. Kategorie se ukládají ihned v daném prohlížeči.
- Hotovost a párování mají jednu pracovní oblast předpisů, srozumitelný souhrn a jednu jasně pojmenovanou potvrzovací akci. Automatické rozdělení pouze vyplňuje částky; jeho popisek to musí odlišovat od uložení platby.
- Shell a navigace drží hrany viewportu; `workspace-page` a `app-header-inner` sdílejí limit `--workspace-width` (`102rem`, 1 632 px). QHD kontroluj skutečně v 2560×1440. Velkou tabulku ani její řádky neroztahuj do výšky jen kvůli malé sadě dat.
