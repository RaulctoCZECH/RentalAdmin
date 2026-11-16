# Závěrečný audit skutečného používání UI/UX – 16. 11. 2026

Nový ruční průchod v **T3 Code preview**, jeden agent, bez oprav aplikace a bez obchodních zápisů. Zadání: posoudit srozumitelnost práce, návaznost obrazovek a důvod jejich rozložení, ne pouze správnost CSS nebo úspěch automatických testů.

## Verdikt pro rozhodnutí

**Vizuální systém je soudržný a jeho základní rozložení dává smysl. Další plošný redesign nedoporučuji. UX ještě vyžaduje cílené dořešení tří míst:** rozsahu „celkem“ při ukončení, zachování filtrovaného seznamu při návratu a klávesnicového výběru zákazníka při zakládání pronájmu.

To rozšiřuje předchozí [dokončení desktopu](DESKTOP_UI_FINISH_2026-11-16.md) o jiné scénáře. Jeho 96 kontrol a opravy typografie/sloupců nejsou zárukou srozumitelnosti každého pracovního postupu. Tento audit znovu nespouštěl tuto sadu a nepředstavuje nezávislý audit jiným agentem ani celkový finanční/provozní verdikt.

## Tři hlavní nálezy

### UX-01 · P1 · „Celkem při ukončení“ neříká jednoznačně, co obsahuje

**Potvrzená prezentace v UI i výpočet v kódu; význam popisku je UX posouzení.** Při otevření ukončení aktivního pronájmu panel ukazuje:

- starší neuhrazené předpisy **3 000 Kč**;
- závěrečný doplatek nájmu **1 500 Kč**;
- v patičce **„Celkem při ukončení 1 500 Kč“**.

Jako obsluha potřebuji vědět, co právě účtuji a jaký dluh zůstává. „Celkem“ může být pochopeno jako celá částka k vypořádání, ačkoli zde zahrnuje závěrečné nájemné a případný odkup, nikoli zobrazené starší předpisy. Starší dluh je přitom v panelu viditelný, takže nejde o zatajení údaje; problémem je vztah mezi oddělenými částkami a jejich souhrnem.

**Místo:** [TerminateLeaseModal.tsx](../src/components/modals/TerminateLeaseModal.tsx), výpočet `totalDue` kolem řádku 122, starší dluh kolem 302/572, patička kolem 592–595.

**Dopad:** riziko mylného vysvětlení částky zákazníkovi nebo dojmu, že tato operace vypořádá i starší dluh. Tento audit **neprokazuje chybný finanční výpočet ani skutečný účinek odeslání**; formulář nebyl odeslán.

**Doporučení k rozhodnutí:** určit, zda patička znamená „V této operaci nově k úhradě“, nebo „Celkem dluženo“. Pojmenovat ji podle skutečného významu a současně ukázat starší dluh/zůstatek odděleně. Neměnit bez doménového rozhodnutí účetní výpočty jen kvůli slovu „celkem“.

### UX-02 · P2 · Návrat z navazujícího detailu zahodí pracovní filtry plateb

**Reprodukováno v UI a doloženo lokálním stavem komponenty.** Postup:

1. Otevřít Platby, zvolit **Všechna období** a vyhledat konkrétního plátce.
2. Otevřít nalezenou úhradu; z jejího detailu přejít odkazem na zákazníka.
3. Použít historii prohlížeče Zpět.

Výsledek: návrat na Platby, ale vyhledávání je prázdné a rozsah opět vybrané zúčtovací období. Během reprodukce se tak filtrovaný historický seznam změnil na dvě platby aktuálního období. Člověk si musí seznam znovu připravit; snadno získá dojem, že hledaná platba zmizela.

**Místo:** [PaymentsView.tsx](../src/components/views/PaymentsView.tsx), lokální `searchTerm`, `activeTab`, `filterMethod`, `periodScope` kolem řádků 86–89. Přechod mimo stránku komponentu znovu inicializuje; pracovní filtry nejsou zachovány v URL ani jiném stavu.

**Doporučení:** zachovat hledání, rozsah období, stavový filtr, stránku a podle možností posun seznamu při návratu z navazujícího záznamu. URL parametry nebo stav konkrétní historie jsou vhodnější než globální reset. Prověřit stejnou cestu i u dalších seznamů; ztráta filtrů je v tomto auditu přímo potvrzená pro Platby.

### UX-03 · P2 · Výběr zákazníka Enterem závisí na vyplnění nesouvisející ceny

**Reprodukováno v UI a doloženo kódem.** V seznamu zařízení otevřít Přiřadit u skladové položky. V prvním poli vyhledat zákazníka a potvrdit Enterem, zatímco nájemné je ještě prázdné.

- Při prázdném nájemném zůstane v poli napsaný dotaz a nabídka se nezavře: zákazník není vybrán.
- Po zadání platného nájemného a návratu do téhož hledání Enter zákazníka vybere.

**Místo:** [AssignDeviceModal.tsx](../src/components/modals/AssignDeviceModal.tsx), `handleCustomerKeyDown` kolem 197–203. Handler Enteru před výběrem zákazníka validuje `monthlyRent` a při chybě se vrací.

**Dopad:** formulář vizuálně vede člověka nejprve k výběru zákazníka, ale klávesnicí vyžaduje nejprve cenu. Není zřejmé, proč potvrzení nalezeného zákazníka nereaguje. Nejde o test skutečného vytvoření pronájmu.

**Doporučení:** výběr zákazníka oddělit od validace ceny. Validace nájemného patří k poli nájemného a k finálnímu odeslání. Výběr musí fungovat stejně bez ohledu na pořadí vyplnění ostatních polí.

## Dvě menší doporučení

### UX-04 · P3 / produktové rozhodnutí · Dvě vstupní cesty nového pronájmu mají jiný výchozí význam ceny

Ze zařízení se otevřelo prázdné nájemné. Ze zákazníka se před výběrem konkrétního zařízení otevřela cena **5 000 Kč** a náhled prvního předpisu z ní rovnou vypočetl částku. Uložení do výběru zařízení zůstalo správně zakázané.

**Potvrzený rozdíl, nikoli prokázaná chybná cena po uložení.** [AssignDeviceToCustomerModal.tsx](../src/components/modals/AssignDeviceToCustomerModal.tsx) kolem řádku 61 používá fallback 5000; výběr zařízení může cenu následně změnit. Není zde doloženo, že tento obchodní default je nesprávný.

**Doporučení:** rozhodnout, zda je 5 000 schválený standard, nebo historický technický fallback. Do výběru zařízení raději ukazovat nedokončený náhled, případně cenu výslovně označit jako výchozí. Oba formuláře mají jinak společnou strukturu, stejné volby prvního měsíce a odpovídající pracovní drawer; rozdílná pevná identita zákazníka/zařízení podle vstupní cesty je správná.

### UX-05 · P3 · Globální hledání neumí rychlé potvrzení výsledku klávesnicí

Hledání podle názvu zobrazilo správný výsledek a kliknutí otevřelo zákazníka. Kombinace šipka dolů → Enter však nechala fokus v hledání a neotevřela nalezený výsledek. V [Header.tsx](../src/components/layout/Header.tsx) má pole kolem 139–151 obsluhu textu/fokusu, ale žádný výběr aktivního výsledku šipkami/Enterem; rovněž se neprezentuje jako combobox.

**Doporučení pro rychlost práce:** standardní klávesnicový výběr výsledků a jasný aktivní řádek. Je to zlepšení obsluhy, ne tvrzení, že výsledek nelze otevřít jinak nebo že je celé hledání nefunkční. Od UX-03 se liší: tam existující Enter obsluhuje nesouvisející validaci.

## Co dává při práci smysl a zachovat

- **Zákazník a zařízení sdílí kostru:** identita a hlavní akce nahoře, pracovní záložky, přehled financí, historie a kontext vpravo. Člověk po přechodu nemusí znovu hledat princip obrazovky.
- **Obsahové rozdíly jsou většinou oprávněné:** zákaznická karta řeší společný kredit, více zařízení a pokladnu; zařízení řeší konkrétní nájem, nájemce a historii. Rozdílné počty událostí nebo přidaný nájemce v řádku nejsou samy o sobě designový rozpor.
- **Pracovní panel vpravo** funguje pro editaci, párování i vznik/ukončení pronájmu. Stálá patička odděluje rozhodnutí a potvrzení od posuvného obsahu. Na testovaném FHD včetně výšky 950 px byly kontrolované patičky dostupné.
- **Centrální náhled PPD** má odlišný tvar oprávněně: člověk prohlíží dokument jako celek, nevyplňuje další obchodní postup. Náhled byl otevřen, PDF se neukládalo a tisk se nespouštěl.
- **Zaplacený předpis vede k reálné úhradě a dokladu:** v jednom detailu jsou přiřazená platba, datum, osoba příjmu a náhled existujícího PPD. Rozdíl mezi názvy stavů „Zaplaceno“ a „Spárováno“ odpovídá rozdílnému předmětu, nepovažuji jej za kosmetickou nekonzistenci.
- **Rozepsaná práce je chráněná v prověřených cestách:** změna v editoru zákazníka → Escape → pokračování zachovalo text. Upravené rozdělení bankovní platby vyžádalo potvrzení opuštění. Vlastní změny byly zahozeny bez uložení.
- **Párování má srozumitelnou kontrolu částky:** při zadání nepřípustného rozdělení se v souhrnu objevilo přečerpání a potvrzovací tlačítko bylo zakázané. Automatický návrh byl označen stupněm shody a vysvětlením; nenastalo odeslání.
- **První měsíc pronájmu** má vysvětlené volby poměrná část / celý měsíc / zdarma a měnící se náhled. Lokální změna na zdarma se promítla do souhrnu; formulář nebyl odeslán.
- **Prázdný výsledek hledání** říká, že nic neodpovídá filtrům, a nabízí jejich zrušení. Po zrušení se záznamy vrátily.
- **QHD není nutné vyplňovat dalšími kartami:** omezená pracovní šířka drží finance a kontext v jedné čitelné oblasti. Volný prostor pod krátkou historií je legitimní; neroztahovat jednotlivé řádky, aby opticky zaplnily monitor.
- **Import a zabezpečení** ve vstupních stavech drží stejnou typografii a strukturu. U importu jsou čitelné kroky výběr → kontrola → zaúčtování; zamčené bezpečnostní akce mají vysvětlení předpokladu.

## Skutečně provedené scénáře a limity

| Scénář | Rozsah tohoto průchodu |
| --- | --- |
| Najít zákazníka globálním hledáním | Nalezení, pokus šipka/Enter, otevření kliknutím |
| Pochopit předpis a jeho úhradu | Neuhrazený i zaplacený detail, náhled existujícího PPD |
| Dohledat platbu a zákazníka | Hledání + všechna období, detail, odkaz na zákazníka, historie Zpět |
| Upravit kontakt bez ztráty práce | Pouze lokální testovací text, ochrana opuštění, návrat k editaci a zahození |
| Rozdělit bankovní platbu | Návrh a částky, neplatné rozdělení, blokované potvrzení, zahození změny |
| Pronajmout skladové zařízení | Zařízení → zákazník: lokální výběr, nájemné a volba prvního měsíce; zákazník → zařízení: úvodní stav. Bez uložení |
| Vrátit zařízení | Otevření ukončení, význam souhrnů a dostupnost akcí, bez potvrzení |
| Najít dokument | Správa dokumentů, seznam a filtry; bez nahrávání, mazání či stahování smluv |
| Kontext zařízení a klávesnicové záložky | Přechod na kartu, historie/úhrady; šipka na záložkách zařízení fungovala |
| Prázdný seznam | Nenalezený dotaz, zrušení filtrů a návrat záznamů |
| Import a nastavení | Vstup importu a bezpečnostní formuláře, bez odeslání |

Primárně **1920×1080**, doplňkově **1920×950** a **2560×1440**, světlé i tmavé vzorky. Není to úplná kombinatorická matice všech režimů a záznamů, fyzický test 1× monitoru ani uživatelská studie s nezávislými obsluhami. Pochopitelnost a doporučení jsou odborný úsudek nad provedenými scénáři, nikoli statistika uživatelských chyb.

Dočasný fetch blokátor zaznamenal **0 pokusů o mutaci**; nebylo kliknuto na potvrzení obchodního zápisu. Jde o ochranu fetch provozu v této záložce, ne o nezávislý proxy audit všech druhů síťového zápisu. Nové smlouvy, úhrady, storna ani změny zákazníků nevznikly. Vlastní formulářové změny zahozeny, téma vráceno na původní systémovou volbu a vlastní záložka zavřena.

T3 během části průchodu krátce ztratil automation host a některé cíle klikání vracely timeout; stav byl znovu zjištěn a potřebné interakce zopakovány. U několika jednoznačně ověřených prvků bylo použito DOM `click()` v T3. Tyto chyby nástroje nejsou v reportu vydávány za chyby aplikace. Stejně tak nebyl přechodný DOM stav bezprostředně po kliknutí považován za poruchu záložky.

Skutečné dokončení finančních operací, import po nahrání souboru, výpadky sítě, všechny validace a reduced-motion se netestovaly. Dřívější nález splatnosti UI-01 se neopravoval a tímto průchodem nebyl vyvrácen. Lint/build/server testy se neopakovaly, protože se mění pouze tento report a pracovní deník.

## Doporučené rozhodnutí

Zachovat současný vizuální systém. Nejprve vyjasnit UX-01, cíleně opravit UX-02 a UX-03. UX-04 a UX-05 řešit jako menší navazující sjednocení. Žádná z těchto oprav nebyla v tomto auditním úkolu provedena.
