# Audit systému pronájmů — 2. října 2026

## 1. Git, zálohy a rozsah

- Záložní větev: `chore/pre-audit-snapshot-20261002-101338`.
- Snapshot původního rozpracovaného stromu: `f62b814`.
- Pracovní větev: `refactor/autonomous-deep-audit-and-unification`.
- Závěrečný commit používá zprávu požadovanou v zadání; jeho obsah zahrnuje tento report.
- Původní rozpracované soubory byly zahrnuty do snapshotu před editací. Odstraněné pomocné skripty lze obnovit ze záložní větve.
- Zachována lokální databázová kopie `audit_snapshot_20261002`. Integrační a prohlížečové zápisy probíhaly v oddělených databázích s prefixem `audit_`.

Jde o implementovaný audit s ověřením níže uvedených scénářů. Nejde o důkaz bezchybnosti každé obrazovky a každé možné kombinace historických dat. Konkrétní odchylky od absolutních požadavků zadání jsou uvedeny v části 6.

## 2. Kritická selhání a jejich opravy

| Původní problém / reprodukční situace | Implementované řešení a důkaz |
| --- | --- |
| Dva souběžné požadavky pronajmou stejné zařízení. | Transakce, zámky řádků zákazníka a zařízení, unikátní částečný index jednoho aktivního pronájmu. Integrační test očekává jednu odpověď 201 a jednu 409. |
| Opakování požadavku po dvojkliku či ztrátě odpovědi může vytvořit další platbu. | Povinný `Idempotency-Key` pro neautentizační zápisy; klíč je vázaný na uživatele a hash metody, URL a těla. Výsledek i obchodní změna se zapisují ve stejné transakci. Stejný požadavek vrátí uloženou odpověď, jiné tělo se stejným klíčem skončí 409. Klient slučuje probíhající shodné požadavky a při síťové chybě zachová klíč v sessionStorage. |
| Vytvoření hotovostní transakce a její přiřazení ve dvou HTTP voláních zanechá při selhání druhého volání osiřelou platbu. | Nový atomický endpoint `/api/finance/cash-payments` sdílí službu párování. Test chybného předpisu ověřuje rollback celé platby. |
| Binární desetinná aritmetika vede k nepřesným zůstatkům a poměrnému nájemnému. | Sdílená aritmetika v haléřích přes `bigint`, explicitní převody na desetinné řetězce, DB `numeric(12,2)`, kontrola rozsahu a desetinných míst. Přesný test platby 0,50 proti předpisu 0,30 ověřuje kredit 0,20. Hlavní zápisové toky neprovádějí finanční aritmetiku přes float. Rozsah zbývajících číselných prezentačních modelů je uveden níže. |
| Opakované párování přeplatku nebo souběžná refundace může kredit připsat či odečíst vícekrát. | Zámky, kontrola existujícího kreditního zápisu, kontrola skutečně volné částky a zákaz stornování již spotřebovaného kreditu bez nápravy. Test souběžné refundace povolí právě jeden úspěch. |
| Mazání transakce nebo předpisu přes CASCADE odstraní vazby platební historie. | Rizikové FK alokací mají `ON DELETE RESTRICT`; fyzické mazání transakcí a zařízení je zakázané. Budoucí nedotčené předpisy se stornují, nikoli mažou. Test přímého DELETE ověřuje odmítnutí databází. |
| Historické migrace obsahovaly destruktivní TRUNCATE/DROP a migrace mohly být přeskočeny kvůli nemonotónním časovým značkám. | Runner eviduje každou migraci jednotlivě, kontroluje checksum, serializuje migrace PostgreSQL advisory lockem a při chybě přeruší start aplikace. Destruktivní automatické převody byly nahrazeny zachováním historie nebo explicitním odmítnutím nebezpečného legacy převodu. Kompletní průchod i opakovaný běh ověřeny na nové DB a existující kopii. |
| Neplatné datum, nulový interval a nesprávná poměrná část při zahájení a ukončení ve stejném měsíci. | Sdílené kalendářní Zod schéma, přísné `end > start`, DB CHECK omezení a UTC kalendářní výpočty. Nový test závěrečného vyúčtování od 10. do 20. září účtuje 11 dní, nikoli 20. Zachováno stávající obchodní zaokrouhlení závěrečného nájemného na celé koruny. |
| Změna stavu zařízení může odporovat aktivnímu pronájmu; vrácení/odkup může selhat na pořadí aktualizací. | DB trigger kontroluje vazbu mezi aktivním pronájmem a stavem zařízení. Pronájem se ukončí před změnou stavu zařízení. Testy ověřují vrácení, archivaci, obnovu, hotovostní odkup i zákaz obnovy prodaného kusu. |
| Formulář nového zařízení s vybraným zákazníkem vytvářel jen zařízení a lokální dojem přiřazení. | Vytvoření zařízení přijímá validovaný `initialRental` a ve stejné transakci založí skutečný pronájem i předpisy. Neexistující zákazník způsobí rollback také zařízení. |
| Úprava katalogové a smluvní ceny mohla zanechat různé hodnoty nebo skončit částečně. | Služby `createRental` a `updateRental` jsou společné pro přímé operace s pronájmem i operace zařízení. Úprava zařízení a pronájmu je atomická; uhrazené a poměrné předpisy se plošným přeceněním nepřepisují. Integrační test ověřuje uložení ceny i odmítnutí neplatného intervalu bez změny názvu zařízení. |
| Chyběla nezávislá historie změn klíčových finančních a smluvních tabulek. | `audit_events` ukládá původní a nový JSON řádku, operaci, čas a aktéra prostřednictvím DB triggerů. Další trigger odmítá UPDATE/DELETE auditních událostí. Test ověřuje záznamy aktéra a neměnnost. |
| UI skrývalo síťové chyby nebo ztratilo rozepsaný formulář; po úspěšném uložení se mohl objevit falešný dotaz na odchod. | Jednotný `ApiError`, skutečný stav připojení, načítání/chyba/opakování, sdílený dirty registry, ochrana zavření modálu i navigace a vyčištění dirty stavu po úspěchu. Chromium ověřil zamítnutí zavření, potvrzené zahození, uložení bez falešného dialogu a zotavení po 503. |

Dále byla serializována registrace prvního administrátora, zpřísněno CORS a opraven healthcheck: při nedostupné DB už nesignalizuje úspěch. Náhodné identifikátory nových finančních dokladů používají UUID.

## 3. Architektonická deduplikace

- `server/src/shared/money.ts`: společné parsování, formát desetinných částek, přesné součty/rozdíly/násobení a poměrné zaokrouhlení.
- `server/src/shared/contracts.ts`: společná schémata data, částky, vytvoření pronájmu, zařízení a párování. Používá je API i frontend. Schémata zůstávají v serverovém stromu kvůli existujícímu TypeScript `rootDir`.
- `payment.service.ts`: jediné jádro párování pro manuální alokace i hotovostní příjem. Nový `/api/finance/settlements` odvozuje zaplacení z autoritativního zůstatku na serveru.
- `rentalDocuments.service.ts`: trvalé uložení všech přiložených dokumentů při vytvoření/přiřazení pronájmu a při úpravě zařízení. Přílohy jsou ve stejné transakci, opakované uložení téhož souboru netvoří duplikáty a klient používá skutečná DB ID. Integrační test ověřuje následné načtení dokumentu a opakované uložení. Existující přílohy se v editoru zařízení nemažou; spravují se v detailu pronájmu. Limit JSON požadavku je 25 MiB, jednotlivé soubory v UI mají limit 10 MiB.
- `rentalCreate.service.ts`, `rentalUpdate.service.ts`: společné vytvoření a úprava skutečného pronájmu; frontend už nevyrábí náhradní finanční předpis pro operaci úhrady.
- `billing.service.ts`: společné generování předpisů včetně skutečných hranic období; `firstMonthMode` se ukládá, aby následné generování znalo pravidlo smlouvy.
- `src/utils/formatters.ts`: datum, období, měna pro zobrazení, velikost souboru a telefon; odstraněny opakované lokální helpery.
- `plugins/api.ts` a transakční kontext: společná response obálka, validace základních finančních/datových polí, idempotence a transakční zpracování zápisů. Úspěch má `{success:true,data,error:null}`, chyba `{success:false,data:null,error:{code,message}}`.
- Klient používá detail `/equipment/:id`, filtr pronájmů `?customerId=...` a parametry dokumentů namísto dalších aliasů. Nejde o zavedení generického jazyka filtrování všech endpointů.
- Odstraněno 50 jednorázových patch/debug skriptů. Odstraněno také potlačování neošetřených chyb ve vývojovém startovacím skriptu.

## 4. UI/UX standardy

### Tokeny a terminologie

`src/index.css` definuje `primary`, `primary-hover`, `secondary`, `destructive`, `destructive-hover`, `surface`, `foreground`, `border`, `border-hover`, radiusy `control`/`panel` a prostorové proměnné. Hlavní akce napříč modály a pohledy používají pojmenované barevné třídy. Nahrazeny nestandardní drobné textové velikosti standardními Tailwind třídami; sjednocena terminologie na „pronájem“. Přidán viditelný focus a respektování `prefers-reduced-motion`.

### Stavy a formuláře

- Stabilní obsah při nečinnosti, skeleton při hlavním načítání a přístupné stavové zprávy.
- Sdílené `LoadingState`, `ErrorState`, `EmptyState`; chybový stav nabízí opakování, prázdné seznamy zařízení a zákazníků vytvoření záznamu.
- Samostatné načítání dokumentů, historie pronájmů a kreditu má chyby, opakování a ochranu proti zastaralým odpovědím.
- Uložení poskytuje toast/viditelnou odezvu; tlačítka hlavních upravených formulářů brání opakovanému odeslání. Kritické finanční zápisy čekají na potvrzení serveru.
- `useBlurValidation`: validace vybraných sdílených polí po opuštění, odstranění chyby při další editaci. Nejde o kompletní přepis všech formulářů na novou knihovnu.
- `useDirtyForm`, `dirtyRegistry`, `NavigationGuard`: zavření modálu, změna trasy a opuštění stránky kontrolují rozepsaná data; úspěšné uložení ochranu správně uvolní.
- Stav backendu v navigaci odpovídá skutečnému načtení dat místo statického nápisu „připojeno“.

## 5. Provedené ověření

| Kontrola | Výsledek |
| --- | --- |
| `npm run lint` (TypeScript frontend) | Prošlo. Tento projekt pod názvem lint spouští `tsc --noEmit`, nikoli ESLint. |
| `npm --prefix server run build` | Prošlo. |
| `npm run build` | Produkční Vite build prošel. Filtruje pouze známé neplatné anotace `@__PURE__` v komentářích závislosti Zod; ostatní varování zůstávají zapnutá. |
| `npm --prefix server run db:generate` | Žádná změna schématu vůči poslednímu snapshotu. |
| Kompletní migrace nové DB a jejich opakování | Prošlo; navíc opakovaný běh na kopii původní DB. |
| Testy v `audit_clean_final_20261002` | 26 úspěšných, 0 selhání. |
| Testy v `audit_integration_20261002` | 26 úspěšných, 0 selhání. |
| Chromium | Dirty form: ponechání, zahození a reset; uložení a navigace; síťová chyba a opakování; prázdný seznam a vytvoření; bez zachycených JS runtime chyb. |
| `git diff --check` | Bez chyb. |
| `http://127.0.0.1:3001/api/health` | HTTP 200, `success:true`, `data.status:"ok"`, `data.db:"connected"`. |

Integrační test vyžaduje `AUDIT_INTEGRATION=1` a odmítá databázi, jejíž název nezačíná `audit_`. Běžné `npm test` jej bezpečně přeskočí. Reprodukovatelné spuštění: z adresáře `server` nastavte `DATABASE_URL` na izolovanou auditní DB, `AUDIT_INTEGRATION=1`, `NODE_ENV=test` a spusťte `npm test`; aplikace při sestavení provede migrace.

Prohlížečové scénáře byly provedeny pomocí dočasného Playwright harnessu mimo repozitář. Nejde o trvalou CI sadu. Databáze `audit_*` zůstávají lokálně jako ověřovací artefakty; snapshot nebyl odstraněn.

Po aplikaci finálních migrací byla porovnána počítadla a JSON otisky všech původních sloupců osmi tabulek se snapshotem. Nový sloupec `first_month_mode` byl z porovnání historických sloupců vynechán. Shodují se všechna data: zákazníci 10, zařízení 20, pronájmy 12, předpisy 107, bankovní transakce 64, alokace 62, kreditní deník 2, dokumenty 17. Všech pět nových CHECK omezení je validovaných i nad existujícími řádky.

## 6. Hranice výsledku a provozní rozhodnutí

1. **Časové typy:** události a auditní časy jsou `timestamptz`; smluvní kalendářní dny zůstávají PostgreSQL `date`. Požadavek převést úplně všechna data na `timestamptz` tedy nebyl proveden doslova: den splatnosti nemá čas ani časové pásmo. Validace a výpočty používají skutečná kalendářní data a UTC, aby se den neposouval s DST.
2. **Číselné modely:** kritické zápisové výpočty používají haléřový `bigint` a `numeric(12,2)`. Prezentační DTO, některé čtené souhrny, exporty a kompatibilní numerický výstup parseru stále používají JavaScript `number`. Absolutní odstranění `number` ze všech míst souvisejících s penězi není dokončené; report to nezaměňuje s přesností transakčního účetnictví.
3. **Migrace:** ověřena je idempotence migračního runneru a opakovatelných DDL ochran. Libovolné přehrání celé historické SQL řady mimo runner není podporovaný postup. Naplněná legacy instalace před změnou modelu v migraci 0003 vyžaduje explicitní mapovací migraci; runner ji odmítne místo mazání dat. Při převzetí staré historie se použije přesná časová značka jednotlivé migrace, poté se v novém deníku vynucuje checksum.
4. **Souběh:** jeden sdílený transakční advisory lock serializuje všechny neautentizační API zápisy. To chrání i starší handlery, ale omezuje propustnost; zátěžový benchmark nebyl proveden. Čtení zůstává souběžné. Index chrání jeden aktivní pronájem zařízení; systém zde nezavádí kalendář budoucích rezervací s intervalovým exclusion constraintem.
5. **Rozsah UI:** hlavní toky a sdílené komponenty byly sjednoceny, ale nebyla vytvořena vyčerpávající matice pěti stavů každé obrazovky, všech šířek displeje a všech polí. Existující účelové rozměry a část standardních Tailwind barev zůstávají; nejde o absolutní odstranění všech pixelových hodnot.
6. **Historická obchodní pravidla:** staré záznamy dostávají výchozí `firstMonthMode=prorated`; nelze zpětně odhadnout nedochované individuální dohody o prvním měsíci zdarma. Existující předpisy tímto přidáním sloupce nebyly přepsány.
7. **Uchovávání dat:** idempotentní odpovědi a auditní události se nyní automaticky nepromazávají. Retenční politika není součástí této změny. Obecná potvrzení přijímaná prohlížečem pro odchod z neuloženého formuláře používají nativní dialog.

## 7. Impact map

Přesný seznam oproti záložnímu commitu `f62b814`, včetně tohoto reportu:

<!-- IMPACT_MAP -->

### Nové soubory (26)

- `docs/AUDIT_REPORT.md`
- `server/drizzle/0018_audit_integrity.sql`
- `server/drizzle/0019_common_mongu.sql`
- `server/drizzle/0020_keen_human_cannonball.sql`
- `server/drizzle/0021_big_lyja.sql`
- `server/drizzle/0022_validate_integrity.sql`
- `server/drizzle/meta/0019_snapshot.json`
- `server/drizzle/meta/0020_snapshot.json`
- `server/drizzle/meta/0021_snapshot.json`
- `server/src/db/context.ts`
- `server/src/db/runMigrations.ts`
- `server/src/plugins/api.ts`
- `server/src/services/payment.service.ts`
- `server/src/services/rentalCreate.service.ts`
- `server/src/services/rentalDocuments.service.ts`
- `server/src/services/rentalUpdate.service.ts`
- `server/src/shared/contracts.ts`
- `server/src/shared/money.ts`
- `server/tests/audit.integration.test.ts`
- `server/tests/auditMoney.test.ts`
- `src/components/common/NavigationGuard.tsx`
- `src/components/ui/AsyncState.tsx`
- `src/hooks/dirtyRegistry.ts`
- `src/hooks/useBlurValidation.ts`
- `src/hooks/useDirtyForm.ts`
- `src/utils/formatters.ts`

### Upravené soubory (69)

- `server/drizzle/0000_massive_black_knight.sql`
- `server/drizzle/0001_device_lifecycle_documents.sql`
- `server/drizzle/0003_complete_victor_mancha.sql`
- `server/drizzle/0004_cute_puck.sql`
- `server/drizzle/0006_misty_lord_tyger.sql`
- `server/drizzle/0007_customer_fintech_ledger.sql`
- `server/drizzle/0010_bank_import_idempotency.sql`
- `server/drizzle/0012_low_madame_web.sql`
- `server/drizzle/0013_wooden_ultimates.sql`
- `server/drizzle/0014_whole_captain_britain.sql`
- `server/drizzle/0015_funny_spot.sql`
- `server/drizzle/meta/_journal.json`
- `server/src/db/index.ts`
- `server/src/db/migrate.ts`
- `server/src/db/schema.ts`
- `server/src/index.ts`
- `server/src/routes/auth.ts`
- `server/src/routes/bank.ts`
- `server/src/routes/billing.ts`
- `server/src/routes/customers.ts`
- `server/src/routes/equipment.ts`
- `server/src/routes/finance.ts`
- `server/src/routes/rentals.ts`
- `server/src/services/billing.service.ts`
- `server/src/services/scheduleReconcile.service.ts`
- `server/src/services/terminationSettlement.service.ts`
- `server/tests/billingService.test.ts`
- `server/tests/terminationSettlement.test.ts`
- `src/App.tsx`
- `src/api/client.ts`
- `src/components/common/CzechDateInput.tsx`
- `src/components/common/FileDropzone.tsx`
- `src/components/common/SortableHeader.tsx`
- `src/components/common/TablePagination.tsx`
- `src/components/layout/Header.tsx`
- `src/components/layout/Sidebar.tsx`
- `src/components/modals/AddDeviceModal.tsx`
- `src/components/modals/ArchiveDeviceModal.tsx`
- `src/components/modals/AssignDeviceModal.tsx`
- `src/components/modals/AssignDeviceToCustomerModal.tsx`
- `src/components/modals/CashPaymentModal.tsx`
- `src/components/modals/CreditRefundModal.tsx`
- `src/components/modals/CustomerDocumentsModal.tsx`
- `src/components/modals/DeleteDeviceModal.tsx`
- `src/components/modals/EditCustomerModal.tsx`
- `src/components/modals/EditDeviceModal.tsx`
- `src/components/modals/ManualPairingModal.tsx`
- `src/components/modals/PurchaseDeviceModal.tsx`
- `src/components/modals/ReceiptModal.tsx`
- `src/components/modals/RentalDocumentsModal.tsx`
- `src/components/modals/ScheduleDetailModal.tsx`
- `src/components/modals/TerminateLeaseModal.tsx`
- `src/components/modals/TransactionDetailModal.tsx`
- `src/components/ui/Badge.tsx`
- `src/components/ui/Button.tsx`
- `src/components/views/BankImportView.tsx`
- `src/components/views/CustomersView.tsx`
- `src/components/views/DashboardView.tsx`
- `src/components/views/DevicesView.tsx`
- `src/components/views/LoginView.tsx`
- `src/components/views/PaymentsView.tsx`
- `src/components/views/SecurityTab.tsx`
- `src/components/views/SettingsView.tsx`
- `src/context/AppContext.tsx`
- `src/index.css`
- `src/main.tsx`
- `src/utils/exportUtils.ts`
- `start-dev.js`
- `vite.config.ts`

### Odstraněné soubory (50)

- `clean_schema.py`
- `patch_accordion.py`
- `patch_accordion_width.py`
- `patch_appcontext.py`
- `patch_appcontext_refund.py`
- `patch_appcontext_writeoff.py`
- `patch_backend_refund.py`
- `patch_backend_selects.py`
- `patch_cash_modal.py`
- `patch_cash_modal_footer.py`
- `patch_cash_modal_regen.py`
- `patch_cash_modal_toggle.py`
- `patch_cash_modal_ui.py`
- `patch_cash_payment.py`
- `patch_cash_submit.py`
- `patch_counts.py`
- `patch_customers_view.py`
- `patch_customers_view_refund.py`
- `patch_cv_cash_modal.py`
- `patch_errors.py`
- `patch_filter.py`
- `patch_finance_overpayment.py`
- `patch_finance_schema.py`
- `patch_list_modal.py`
- `patch_modal.py`
- `patch_modal_banner.py`
- `patch_modal_handler.py`
- `patch_modal_table.py`
- `patch_old_refund_button.py`
- `patch_readd_account_col.py`
- `patch_readd_cancelled.py`
- `patch_refund_appcontext.py`
- `patch_remove_exact_modal.py`
- `patch_remove_old_refund.py`
- `patch_render_modal.py`
- `patch_render_modal_end.py`
- `patch_schema_correctly.py`
- `patch_seed.py`
- `patch_tab2_table.py`
- `patch_writeoff.py`
- `query.js`
- `server/fix-db.js`
- `server/query.js`
- `server/test-db.js`
- `server/test-db2.js`
- `server/test-db3.js`
- `server/test-db4.js`
- `test-api.js`
- `test-customers.js`
- `test-schema.py`
