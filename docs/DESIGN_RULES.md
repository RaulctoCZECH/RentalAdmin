# Pravidla návrhu UI

Platí pro `src/`. Dokument má dvě části: **A. Současné konvence** (zjištěno v kódu 12. 10. 2026, platí a nemění se bez důvodu) a **B. Doporučené změny** (zatím neplatí; zavádět postupně při úpravě dotčených míst, ne plošným přepisem). Nový branding se nezavádí.

Odkazy na soubory jsou orientační; při pochybnosti platí kód.

---

# A. Současné konvence

## A1. Barvy

Tokeny jsou v `src/index.css` (`@theme`):

| Token | Hodnota | Použití |
| --- | --- | --- |
| `primary` / `primary-hover` | `#2563eb` / `#1d4ed8` | Hlavní akce, aktivní navigace, fokus (`:focus-visible` obrys 2 px) |
| `secondary` | `#475569` | Sekundární text a prvky |
| `destructive` / `-hover` | `#e11d48` / `#be123c` | Destruktivní akce, chybové rámy |
| `surface`, `foreground` | `#ffffff`, `#0f172a` | Plochy a hlavní text |
| `border` / `border-hover` | `#cbd5e1` / `#94a3b8` | Okraje, scrollbar |

Tailwind palety `slate` (neutrální), `emerald`, `rose`, `amber`, `blue` se používají přímo vedle tokenů.

**Význam barev stavů** je v jednom místě, `src/utils/statusPresentation.ts` (`statusTones`, `statusDots`, `statusPresentation`), a používají ho `StatusBadge` a `Badge`:

| Tón | Význam |
| --- | --- |
| zelená (`emerald`) | zaplaceno, předplaceno, spárováno, v pronájmu, aktivní |
| červená (`rose`) | po splatnosti, storno, chyba |
| jantarová (`amber`) | čeká na úhradu, částečně, k potvrzení, budoucí období |
| šedá (`slate`) | skladem, vyřazeno, odpuštěno, neaktivní |

Barva nikdy nenese význam sama: vždy je s ní text štítku (`StatusBadge` přidává i tečku s `aria-hidden`).

Částky: zelená = aktivní/uhrazeno, červená = stornováno/po splatnosti (viz `LIVE_UI_AUDIT_FIX_REPORT.md`).

## A2. Typografie

- Jazyk UI: čeština, `lang="cs"`. Systémové písmo `font-sans`; `font-mono` pro ID, VS, čísla účtů, částky a kódy (247 použití).
- Velikosti: `text-xs` je základ hustého rozhraní (802 použití), `text-sm` pro těla formulářů a tabulek (164), `text-base`–`text-2xl` pro nadpisy stránek a čísla v přehledu.
- Nadpis stránky: `text-base font-bold text-slate-900` (např. `PaymentsView`). Nadpis dialogu: `text-sm font-semibold`.
- Štítky sekcí: verzálky se zvětšeným prostrkáním (`uppercase tracking-wider`, `text-xs font-semibold`).
- Datum: `DD. MM. YYYY` přes `formatDate`, období přes `formatPeriod`, měna `formatCurrency` (`Kč`), telefon `formatPhone` – všechny v `src/utils/formatters.ts`. Nepsat lokální formátovače.

## A3. Rozestupy, tvary, hustota

- Rozhraní je záměrně husté (commity `7dc2fd9`, `9827edb`): `px-2.5 py-1.5` u polí, `gap-2`–`gap-4` mezi prvky, panely `p-4`–`p-6`.
- Poloměr: `rounded` (265×) a `rounded-lg` (209×) dominují; tokeny `--radius-control` (0,5 rem) a `--radius-panel` (0,75 rem) existují, ale většina kódu je nepoužívá.
- Stíny jen jemné (`shadow-2xs`, `shadow-sm`), dialogy `shadow-xl`/`shadow-2xl`.
- Vrstvy: dialogy většinou `z-50`, toasty `z-50`; výjimky `z-60`, `z-[70]`, `z-[80]`, `z-[100]` a jednou `z-9999`. Pojmenovaná škála zatím neexistuje (viz B6).

## A4. Komponenty

| Potřeba | Použít | Poznámka |
| --- | --- | --- |
| Tlačítko | `components/ui/Button` (`primary`, `secondary`, `danger`, `ghost`; `sm`/`md`/`lg`; `isLoading`) | V kódu je zatím 275 holých `<button>`, sdílené `Button` jen v 2 souborech |
| Štítek stavu | `StatusBadge` (stavy domény) nebo `Badge` (`success`/`neutral`/`warning`/`danger`) | Barvy jen z `statusPresentation` |
| Načítání / chyba / prázdno | `LoadingState`, `ErrorState` (s tlačítkem „Zkusit načíst znovu“), `EmptyState` z `components/ui/AsyncState` | |
| Potvrzení | `useConfirmation()` z `ConfirmDialog` | **Nepoužívat** `window.confirm/alert/prompt` (odstraněno v `9b2387f`) |
| Rozbalovací výběr v dialogu | `FloatingDropdown` (portál, přehazuje směr podle viewportu) | Musí se započítat do „klik mimo“ (`useDismiss`) |
| Datum | `CzechDateInput` | |
| Soubory | `FileDropzone` + `documentPolicy` | PDF/obrázky do 10 MB |
| Stránkování | `TablePagination` (10/25/50/100) | Zatím jen na klientovi |
| Řazení tabulky | `SortableHeader` + `useTableSort` | |
| Notifikace | toast přes `useApp()` (vpravo dole, `aria-live="polite"`) | |

## A5. Formuláře

- Štítek je `<label htmlFor>` se shodným `id` pole; `block text-slate-700 font-semibold mb-1`.
- Pole: `w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded focus:bg-white focus:border-blue-500 text-xs/sm`.
- Chyba pole: `aria-invalid` a `aria-describedby` na element s textem chyby; chyba se váže jen na vadné pole. Validace po opuštění pole přes `useBlurValidation`, schémata ze `server/src/shared/contracts.ts`.
- Rozepsaná data chrání `useDirtyForm` + `dirtyRegistry` + `NavigationGuard`. Pole, která nejsou data formuláře (vyhledávání, našeptávač), se označí `data-no-dirty`.
- Odeslání: tlačítko je po dobu požadavku zakázané (`isLoading`); kritické finanční zápisy čekají na potvrzení serveru, ne na optimistickou změnu.
- Validační texty jsou české; nespoléhat na nativní validaci prohlížeče.

## A6. Navigace

- Levé menu (`Sidebar`, pevných 14 rem): Přehled, Zařízení, Zákazníci, Platby, Import banky; dole Nastavení. Aktivní položka podle cesty včetně podcest.
- Hlavička: název sekce, vyhledávání, výběr účetního období, profil.
- Hluboké odkazy: `/devices/:deviceId`, `/customers/:customerId`; výběr se odvozuje z URL, ne jen z paměti. Neznámá cesta přesměruje na `/dashboard`.
- Sdílený stav záložek mezi stránkami jde přes `sessionStorage` (`paymentsTab`); to je výjimka, ne vzor.

## A7. Dialogy

- Obal: `fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4`; panel `bg-white rounded-lg shadow-xl border`, `role="dialog"` a `aria-modal="true"`.
- Fokus se zachytává a vrací (`useFocusTrap` v `hooks/useDismiss.ts`); zavření klávesou Esc a klikem mimo přes `useDismiss`.
- Šířka podle obsahu (`max-w-md` … `max-w-6xl`); modální okno se nesmí oříznout na nízkém viewportu.

## A8. Responzivita

- `viewport` meta je nastavené. Breakpointy se používají převážně `sm:` (141×), `md:` (20×), `lg:` (9×).
- Dialogy a tabulky mají `sm:` úpravy; **boční menu a hlavní rozvržení responzivní nejsou** (viz B3).

## A9. Přístupnost (co už platí)

- `:focus-visible` obrys, `prefers-reduced-motion`, `role="status"`/`role="alert"` u stavů načítání a chyb, `aria-live` u toastů, `aria-hidden` u dekorativních ikon, `aria-label` u části ikonových tlačítek (34 výskytů v `src/`, ne všude – viz B8).
- Pomocný text a placeholdery na světlém pozadí: `text-slate-400/500` se v `src/index.css` na světlých plochách vykreslí tokenem `--color-slate-600` (kontrast ≈ 7:1). Pravidlo je záměrně omezené: na tmavých plochách (`bg-slate-700/50`, `800`, `800/40`, `900`, `900/95`), při hoveru prvku s `hover:text-*` a u polí s vlastním `placeholder-*` neplatí. Nová tmavá plocha s textem `slate-400/500` musí být přidána do výjimek v `index.css`. Kontrast ověřen měřením vypočtených barev (viz AUDIT N-15).

## A10. Loading / empty / error

- Hlavní načtení: `LoadingState` (kostra), chyba: `ErrorState` s opakováním; dílčí zdroje (dokumenty, historie, kredit) mají vlastní stav a ochranu proti zastaralé odpovědi.
- Prázdný seznam: `EmptyState` s vysvětlením a akcí „Vytvořit první záznam“ tam, kde dává smysl.
- Chyba zápisu: text z API (`ApiError`) v toastu nebo u pole; nikdy ne technická zpráva ani SQL.
- Stav připojení v menu odpovídá skutečnému načtení dat.

---

# B. Doporučené změny (zatím neplatí)

Zdroj každé položky je v `AUDIT.md`. Řadit podle úpravy dotčených míst, nepřepisovat vše najednou.

| # | Doporučení | Důvod |
| --- | --- | --- |
| B1 | ~~Odstranit globální pravidlo~~ **Provedeno 12. 10. 2026 jako omezení rozsahu** (zbývá případně převést konkrétní texty na tokeny podle pozadí a pravidlo zrušit úplně) | N-15, tmavé plochy a hover již nejsou zasaženy |
| B2 | Nepoužívat `text-[9px]` (42×) ani jiné velikosti pod 12 px pro informace nutné k práci | Čitelnost |
| B3 | Pod `md` skrýt boční menu do výsuvného panelu | N-13 |
| B4 | Každý dialog pojmenovat `aria-labelledby` na svůj nadpis; ideálně jedna sdílená komponenta `Modal` | N-14 |
| B5 | Nové a upravované akce dělat přes `Button`; sjednotit název a barvu akce „Přijmout hotovost“ | N-16 |
| B6 | Sjednotit z-indexy do pojmenované škály a šířky dialogů do 3–4 velikostí | N-16 |
| B7 | Používat tokeny `bg-primary`, `--radius-control`, `--radius-panel` místo `bg-blue-*` a holých `rounded` | Jednota a snadná změna |
| B8 | Zavírací tlačítko toastu a ikonová tlačítka mimo dialogy vybavit `aria-label` | N-18 |
| B9 | Chyby přihlášení a 2FA vracet s kódem a české texty mapovat na klientovi | N-17 |
| B10 | Ověřit mobilní zobrazení nástrojem s nastavitelným viewportem a výsledek zapsat do `CURRENT_STATE.md` | Mobil zatím nebyl vizuálně ověřen |

## Kontrola před dokončením UI změny

1. Použity existující komponenty a tokeny z části A (nebo důvod odchylky uveden ve `WORKLOG.md`).
2. Ošetřeny stavy: načítání, prázdno, chyba, odesílání, zakázáno.
3. Pole mají štítky a vazbu chyb; dialog má název a zachycení fokusu.
4. Vizuálně ověřeno přes cloudcli-browser na desktopu; mobilní zobrazení označeno jako ověřené jen tehdy, pokud bylo skutečně zobrazeno.
5. Texty jsou česky, bez technických hlášek.
