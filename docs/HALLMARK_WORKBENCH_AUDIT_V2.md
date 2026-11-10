# Hloubkový UI/UX Audit & Návrh řešení (Cobalt × Dusk na notebooku 1920×1080)

**Datum auditu:** 10. listopadu 2026  
**Auditor:** Senior UI/UX Designer & Frontend Architekt (Antigravity / Hallmark Workbench)  
**Testovací prostředí:** T3 Browser, automatizovaný viewport notebooku 1920×1080 (a srovnávací 1280×800 / 390×844), duální theming Cobalt (Light) & Dusk (Dark).  
**Režim auditu:** Striktně read-only. Testováno na syntetických datech v izolovaném proxy prostředí (všechny mutace/zápisy blokovány kódem 405).

---

## 1. Manažerské shrnutí & Klíčové závěry

Design systém **Cobalt × Dusk** poskytuje vizuálně čistý a moderní základ (hluboké soumrakové tóny `#0B0F19` pro Dusk a chladný slate-50 canvas pro Cobalt drží barvy přes tokeny spolehlivě). Nicméně hloubkový audit odhalil **25 konkrétních systémových a ergonomických vad**, které snižují efektivitu práce a porušují pravidla jednotného ovládání.

### Hlavní zjištění auditu:
1. **Nekonzistence Dashboardu vs. ostatních modulů (Klíčový dotaz):**  
   Na hlavní stránce (`/dashboard`) jsou horní metriky zobrazeny jako statické, neklikatelné boxy a pod nimi je vložena samostatná duplicitní řada filtračních tlačítek. Moduly `Zařízení` a `Zákazníci` přitom fungují mnohem chytřeji: samotné horní KPI dlaždice jsou interaktivními přepínači filtru. Na Dashboardu toto uspořádání způsobuje kognitivní zmatek (např. horní karta ukazuje 24 předpisů a filtrační tlačítko pod ní píše 6 zákazníků) a zbytečně plýtvá vertikálním prostorem na 1080p obrazovce.
2. **Kritická finanční/logická vada v přiřazování zařízení (A01):**  
   Pokud smlouva začíná 1. dnem měsíce a operátor zvolí „První měsíc zdarma“, kód při odeslání skrytě přepíše volbu na `full` (celý placený měsíc). Uživatel vidí zvolenou akci zdarma, ale zákazníkovi se vygeneruje plný předpis.
3. **Ztráta práce při párování (A02):**  
   V okně ručního párování plateb stisk klávesy `Escape` nebo kliknutí mimo okno okamžitě dialog zavře a zahodí veškeré rozepsané alokace. Hotovostní pokladna má přitom `useDirtyForm` ochranu.
4. **Rozhodnutí: Modaly vs. Šuplíky (Drawers) a z jaké strany:**  
   Pro komplexní procesy (Přiřazení zařízení, Příjem hotovosti, Ruční párování, Ukončení pronájmu) doporučujeme jednoznačně **Slide-over Drawers z PRAVÉ strany**. Levá strana je vyhrazená globální navigaci; vyjíždění zprava využívá celou výšku 1080px displeje, zachovává přehled nad tabulkou a garantuje pevnou akční bilanci v pravém dolním rohu. Vycentrované modaly ponechat pouze pro krátká potvrzení (AlertDialogy).

---

## 2. Podrobný rozbor: Dashboard dlaždice vs. Filtry (Architektonické řešení)

### Současný stav na Dashboardu:
- V záhlaví je panel *„Souhrn vybraného období“* s 5 statickými poli (`.stat-item` bez role tlačítka, `cursor: auto`):
  - *Předpisy:* 24 (u 6 zákazníků)
  - *Předepsaná částka:* 24 600 Kč
  - *Zaplaceno:* 15 700 Kč
  - *Nezaplaceno (listopad):* 4 400 Kč
  - *Dluhy z minulosti:* 2 850 Kč
- V panelu níže se nachází samostatný pruh tlačítek:  
  `[Vše (6)]` `[Po splatnosti (5)]` `[Nezaplaceno (1)]` `[Uhrazeno (0)]`
- **Proč to nedává smysl:**  
  1. **Číselný rozpor:** Horní karta hlásí *Zaplaceno 15 700 Kč*, tlačítko dole hlásí *Uhrazeno (0)*. Zákazník totiž může mít uhrazený aktuální měsíc, ale dlužit z minulosti. Dvě různé metriky se stejným slovem vedle sebe matou.
  2. **Vizuální šum:** Dvě řady boxů pod sebou berou na výšku ~230px, takže na notebooku 1920×1080 uživatel vidí sotva 4 řádky tabulky.
  3. **Narušení pravidla 4 ze zadání:** *„V přehledech Zařízení a Zákazníci odstraň duplicitní řadu přepínačů pod KPI kartami. Samotné horní KPI karty udělej interaktivní.“* Dashboard zůstal jako jediný neintegrovaný.

### Cílový návrh (Sjednocení s Devices a Customers):
Předělat horní metriky na 5 interaktivních dlaždic (`<button aria-pressed="...">`) s aktivním spodním lemem Cobalt/Dusk a jemným tónovaným pozadím:

| Pozice dlaždice | Název a metrika | Kontextový popisek | Chování po kliknutí |
|---|---|---|---|
| **1. Dlaždice** | **Všechny předpisy** (`summary.totalSchedules` / částka) | `X` zákazníků v období | Vyfiltruje tabulku na všechny zákazníky daného období |
| **2. Dlaždice (Karmínová)** | **Po splatnosti** (`summary.overdueAmount`) | `Y` dlužníků z minulosti | Vyfiltruje tabulku na zákazníky s dluhem po splatnosti (`overdue`) |
| **3. Dlaždice (Jantarová)** | **V termínu k úhradě** (`summary.unpaidAmount`) | Splatnost do 15. dne | Vyfiltruje tabulku na zákazníky s běžícím termínem (`unpaid`) |
| **4. Dlaždice (Smaragdová)** | **Uhrazeno v období** (`summary.paidAmount`) | Vyrovnané předpisy | Vyfiltruje tabulku na zákazníky s plnou úhradou (`paid`) |
| **5. Dlaždice (Kobaltová)** | **Platby k přiřazení** (`unassignedCount` / částka) | Banka & nespárované | Odroluje a zaměří tabulku nezařazených plateb pod předpisy |

*Výsledek:* Redundantní řada tlačítek `[Vše]` `[Po splatnosti]` `[Nezaplaceno]` `[Uhrazeno]` z tabulky **úplně zmizí**. Ušetří se 60px vertikálního prostoru a rozhraní bude 100% jednotné.

---

## 3. Katalog všech zjištěných vad a plán oprav

### Priorita P1: Finanční vady, ztráta dat a nedostupnost akcí

| ID | Modul / Soubor | Problém a dopad na uživatele | Navržená přesná oprava |
|---|---|---|---|
| **A01** | `AddDeviceModal.tsx:338`<br>`AssignDeviceModal.tsx:385`<br>`AssignDeviceToCustomerModal.tsx:272` | **Skrytý přepis „Zdarma“ na „Placeno“:** Pokud smlouva začíná 1. dnem měsíce (`-01`), kód odesílá `firstMonthMode: 'full'` i při zvoleném „První měsíc zdarma“. Klient dostane nechtěně předpis na plnou částku. | Zrušit nepravdivou podmínku. Volba `'free'` musí mít absolutní přednost. Pouze volba `'prorated'` se při začátku 1. dne logicky nahradí plným měsícem. |
| **A02** | `ManualPairingModal.tsx:98-100` | **Ztráta rozpracovaného párování:** Stisk `Escape` nebo kliknutí mimo okamžitě zavře modál bez varování. Všechny ručně naklikané alokace se ztratí. | Integrovat hook `useDirtyForm` a `ConfirmDialog`. Pokud uživatel změnil alokace, vyžadovat potvrzení před zavřením. |
| **A03** | `TransactionDetailModal.tsx:310-375` | **Tlačítka oříznutá mimo dialog:** Patička má `flex items-center justify-between shrink-0` bez zalamování. Tlačítko „Přiřadit ke klientovi / předpisu“ přetéká na užších oknech vpravo mimo dialog. | Doplnit `flex-wrap gap-2` a responzivní chování akcí (na menších šířkách plná šířka tlačítka). |
| **A04** | `TerminateLeaseModal.tsx:546, 592` | **Dvě fixní patičky vytlačují formulář:** Dvojitá pevná oblast (rekapitulace 210px + patička 75px) nechává formuláři méně než 100px prostoru. | Převést na pravý Slide-over Drawer. Rekapitulaci umístit do toku obsahu, v patičce nechat pouze jednořádkovou bilanci a tlačítka. |
| **A21** | `DashboardView.tsx:238-360` | **Duplicitní a matoucí filtry pod statickými KPI:** Zákaznická tabulka má duplicitní filtrační tlačítka, zatímco horní KPI dlaždice jsou mrtvé. | Změnit horní KPI na interaktivní dlaždice a odstranit redundantní pruh tlačítek v záhlaví tabulky. |

---

### Priorita P2: Ergonomie, konzistence a přístupnost (WAI-ARIA)

| ID | Modul / Soubor | Problém a dopad na uživatele | Navržená přesná oprava |
|---|---|---|---|
| **A05** | `FloatingDropdown.tsx:40` | **Nelogické otevírání našeptávače nahoru:** Meníčko zákazníků se otevírá nahoru a překrývá hlavičku dialogu i při 650px volného místa dole. | Výpočet směru otevření řídit podle skutečných souřadnic vůči viewportu (`innerHeight - rect.bottom`). |
| **A06** | `CustomersView.tsx:994, 1837` | **Přetečení tlačítka ve vizitce klienta (1280-1440px):** Sloupec vizitky má ~286px; tlačítko „Správa dokumentů“ přetéká o 18px ven. | Povolit `flex-wrap` v záhlaví sekce dokumentů a tlačítko přesunout pod nadpis nebo do patičky vizitky. |
| **A07** | `CustomersView.tsx:994` | **Vodorovný posuvník v předpisech na notebooku:** 8 sloupců tabulky se nevejde do 70% šířky 1280px displeje. | Sloučit sloupec VS a období, zkrátit formát data a optimalizovat šířky sloupců. |
| **A08** | `CustomersView.tsx`, `DevicesView.tsx` | **Mobilní odsun obsahu o 850px:** Hlavičky a 5 boxů vytlačují první řádek dat hluboko pod přehyb. | Na mobilu sbalit KPI do jednořádkového horizontálního swipe pásu. |
| **A09** | `CustomersView.tsx:244`, `DevicesView.tsx:624` | **Zkreslený výpočet dluhu po splatnosti:** Do dluhu po splatnosti se započítávají i předpisy, které jsou ještě v termínu. | Striktně filtrovat `status === 'overdue'` při výpočtu částky po splatnosti. |
| **A10** | `CustomersView.tsx:962, 1027, 2386` | **Trojí různé barvy a názvy pro stejný pokladní modál:** „Přijmout hotovost“ (emerald), „Vyrovnat dluh“ (cobalt), „Přijmout platbu“ (outline). | Sjednotit text na „Přijmout platbu“ a barvu na sjednocený Cobalt (`bg-primary`). Zelenou nechat pouze pro potvrzené uhrazení. |
| **A11** | `CashPaymentModal.tsx:439`<br>`CzechDateInput.tsx:165, 182` | **Nativní kalendář v pokladně & uzamčený klávesový Tab:** Pokladna používá nativní HTML datepicker; v `CzechDateInput` je `tabIndex={-1}` na tlačítku kalendáře. | Nahradit nativní input komponentou `CzechDateInput`. Odstranit `tabIndex={-1}` pro plnou přístupnost z klávesnice. |
| **A12** | `CustomersView.tsx:1063`<br>`DevicesView.tsx:823` | **Nefunkční klávesové šipky na záložkách:** Prvky s `role="tab"` nepodporují ArrowLeft/Right a chybí jim vazba `aria-controls`. | Implementovat standardní W3C roving tabindex a propojení s tabpanely. |
| **A13** | `DeviceTypeSelect.tsx:64`<br>`AssignDeviceModal.tsx:467` | **Rozdílné ovládání autocomplete:** Různé chování klávesových zkratek a rozbalování v našeptávačích. | Sjednotit na jednotný Combobox pattern (`aria-autocomplete="list"`). |
| **A14** | `TerminateLeaseModal.tsx:390`<br>`AssignDeviceModal.tsx:754` | **Chybějící vizuální fokus na radio kartách & chybějící `name`:** Klávesový uživatel nevidí, která možnost je vybraná. | Přidat společný atribut `name` a na label doplnit `has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary`. |
| **A20** | `PaymentsView.tsx:163-200` | **Nekonzistentní filtrování plateb:** Platby nepoužívají KPI dlaždice jako Zařízení a Zákazníci. | Zavést horní interaktivní dlaždice plateb pro sjednocení celé aplikace. |
| **A22** | `AssignDeviceModal.tsx:896`<br>`CashPaymentModal.tsx:698` | **Chybějící `tabular-nums` u částek a VS:** Čísla v bilanci a v seznamu předpisů poskakují při změnách. | Doplnit `tabular-nums` na všechny peněžní a kódové údaje. |
| **A23** | `DashboardView.tsx:180-185` | **Nespárované platby na Dashboardu nerespektují období:** Zobrazují se transakce ze všech měsíců bez vysvětlení. | Doplnit do záhlaví tabulky jasný popisek „Všechny nespárované platby napříč obdobími“ nebo filtr. |
| **A24** | `Header.tsx:210`, `PaymentsView.tsx:205` | **Dvojité vyhledávací pole pod sebou:** Na obrazovce plateb jsou dvě vyhledávací pole těsně pod sebou. | Odlišit globální hledání (doplnit klávesovou zkratku `/`) a tabulkové hledání označit „Filtrovat transakce“. |

---

### Priorita P3: Čištění kódu, přístupnost a mikrointerakce

| ID | Modul / Soubor | Problém a dopad na uživatele | Navržená přesná oprava |
|---|---|---|---|
| **A15** | `AddDeviceModal.tsx:395`<br>`SettingsView.tsx:136-170` | **Popisky `<label>` nejsou spojené s `<input>`:** Chybí atributy `htmlFor` a `id`. | Doplnit jednoznačná ID a propojit s `htmlFor`. |
| **A16** | `PurchaseDeviceModal.tsx:220`<br>`RentalDocumentsModal.tsx:125` | **Chybějící `aria-label` dialogů:** Čtečka obrazovky neoznámí název otevíraného okna. | Doplnit `aria-label="Odkup zařízení"` a `aria-label="Dokumenty a smlouvy"`. |
| **A17** | `design.md`, `tokens.css` | **Odchylka radiusu panelů (14px vs 12px):** Neshoda v dokumentaci a CSS tokenech. | Sjednotit dokumentaci na token `--radius-panel: 12px`. |
| **A18** | `PurchaseDeviceModal.tsx:268` | **Zmačkaný nadpis na mobilu:** Nadpis „Údaje kupujícího“ se láme do 60px šířky. | Na mobilu zalomit na dva řádky (nadpis nahoře, přepínač pod ním). |
| **A19** | `TransactionDetailModal.tsx:175, 316` | **Duplicitní tiskové tlačítko v detailu transakce:** Stejná akce je v těle i v patičce. | Odstranit tlačítko z karty v těle, ponechat pouze v patičce. |
| **A25** | Celá aplikace | **Modaly vs. Šuplíky:** Dlouhé formuláře ve vycentrovaných oknech způsobují vnitřní posuvníky. | Komplexní formuláře (přiřazení, pokladna, párování) převést na Slide-over Drawery zprava. |

---

## 4. Doporučená architektura: Modaly vs. Šuplíky (Drawers)

Podle hloubkového testu na notebooku 1920×1080 stanovujeme závazné pravidlo:

```
+-----------------------------------------------------------------------------------------+
|                                    APLIKACE (1920x1080)                                 |
+-------------------+-----------------------------------------------+---------------------+
| LEVÝ PANEL        | HLAVNÍ PRACOVNÍ PLOCHA (Tabulky, KPI, Grafy)  | PRAVÝ SLIDE-OVER    |
| (Sidebar)         |                                               | DRAWER              |
|                   |                                               |                     |
| - Globální menu   | - Zákazníci, Zařízení, Platby, Dashboard      | - Pokladna          |
| - Výběr období    | - Pozadí zůstává částečně viditelné           | - Párování plateb   |
| - Režim Dusk/Cob  | - Nedochází ke ztrátě kontextu                | - Přiřazení ze skla |
| - Uživatelský prof|                                               | - Ukončení pronájmu |
|                   |                                               |                     |
| (Pouze navigace)  |                                               | (Pevná dolní bilanc)|
+-------------------+-----------------------------------------------+---------------------+
```

1. **PRAVÁ STRANA pro pracovní Drawery (Slide-over):**
   - Využívá 100 % vertikální výšky (1080px).
   - Formát je ideální pro formuláře s výběrem zákazníka, nastavením prvního měsíce, nahráním protokolu a závěrečnou rekapitulací.
   - **Sticky Footer:** Spodní bilanční pruh (Částka platby → Alokováno → Zbývá rozdělit) a primární tlačítka zůstávají vždy přišpendlené dole bez nutnosti scrollovat.
2. **STŘED pro jednorázová potvrzení (Centrální AlertDialogy):**
   - Storno úhrady, odpis nedoplatku, smazání zařízení, potvrzení odchodu z neuloženého formuláře.
   - Maximálně 480px šířka, 1 otázka, 2 tlačítka (`Zrušit` / `Potvrdit`).

---

## 5. Implementační plán (Krok za krokem)

1. **Fáze 1 (Okamžitá priorita - Oprava vad integrity):**
   - Opravit tichý přepis `firstMonthMode` v `AddDeviceModal.tsx` a přiřazovacích modálech.
   - Přidat `useDirtyForm` do `ManualPairingModal.tsx`.
   - Opravit ořez tlačítek v `TransactionDetailModal.tsx`.
2. **Fáze 2 (Sjednocení Dashboardu dle požadavku uživatele):**
   - V `DashboardView.tsx` převést 5 karet na interaktivní dlaždice filtrující tabulku.
   - Odstranit redundantní řádek tlačítek `filter-bar` ze záhlaví tabulky.
   - Přidat odznak u nespárovaných plateb vyjasňující rozsah období.
3. **Fáze 3 (Pravé Slide-over Drawery):**
   - Předělat `CashPaymentModal`, `AssignDeviceModal` a `TerminateLeaseModal` z vycentrovaných oken na pravé vysouvací panely s pevnou dolní bilancí.
4. **Fáze 4 (Typografie & Přístupnost):**
   - Doplnit `tabular-nums` na všechny chybějící částky a VS.
   - Opravit chybějící vazby `htmlFor`/`id` v `SettingsView` a `AddDeviceModal`.
   - Zpřístupnit kalendář pro klávesnici v `CzechDateInput.tsx`.
