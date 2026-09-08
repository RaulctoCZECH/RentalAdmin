import { evaluateTransactionPairing } from '../utils/pairingEngine';
export const INITIAL_USERS = [
    {
        id: 'user-1',
        login: 'admin',
        fullName: 'Jana Nováková',
        role: 'admin',
        isActive: true,
        email: 'jana.novakova@techrent.cz'
    },
    {
        id: 'user-2',
        login: 'pokladnik',
        fullName: 'Petr Dvořák',
        role: 'cashier',
        isActive: true,
        email: 'petr.dvorak@techrent.cz'
    }
];
export const INITIAL_SETTINGS = {
    companyName: 'TECH-RENT Pro s.r.o.',
    ico: '12345678',
    dic: 'CZ12345678',
    address: 'Průmyslová 123/4, 100 00 Praha 10',
    contactEmail: 'info@techrent.cz',
    contactPhone: '+420 777 123 456',
    bankAccount: '2700819283',
    bankCode: '0100',
    receiptPrefix: 'PPD-2026-',
    nextReceiptNumber: 1,
    defaultDueDays: 15,
    overdueGraceDays: 14,
    autoPairByName: true,
    allowPartialPayments: true,
    defaultPeriod: '2026-09',
    currencyFormat: 'Kč',
    tableDensity: 'standard',
    autoPairToleranceDays: 7,
    overdueThresholdDays: 14,
};
export const INITIAL_CUSTOMERS = [
    // -------------------------------------------------------------------------
    // 1. Alza Logistics a.s. - Klíčový zákazník, sjednocený VS 1012708244
    // -------------------------------------------------------------------------
    {
        id: 'CUST-001',
        name: 'Alza Logistics a.s.',
        ico: '27082440',
        dic: 'CZ27082440',
        phone: '+420 225 340 111',
        email: 'fakturace@alza-logistics.cz',
        address: 'Jankovcova 1522/53, 170 00 Praha 7 - Holešovice',
        note: 'Klíčový zákazník, logistická depa Praha a Chrášťany.',
        createdDate: '2024-01-15',
        variableSymbol: '1012708244', // JEDNOTNÝ VS PRO VŠECHNA ZAŘÍZENÍ I PŘEDPISY
        bankAccounts: [
            { account: '19-2000145399/0800', note: 'Česká spořitelna (hlavní firemní účet)' },
            { account: '2100849201/2010', note: 'Fio banka (provozní depa)' },
            { account: '115-38491028/0100', note: 'Komerční banka' },
        ],
        documents: [
            {
                id: 'DOC-ALZ-01',
                name: 'protokol_predani_MFP_ALZ_01.pdf',
                size: '248 kB',
                uploadDate: '2024-01-15',
                deviceCode: 'MFP-ALZ-01',
                type: 'protokol',
                deviceId: 'DEV-101',
                deviceName: 'Canon imageRUNNER ADVANCE DX C5860i',
            },
            {
                id: 'DOC-ALZ-02',
                name: 'protokol_predani_MFP_ALZ_02.pdf',
                size: '228 kB',
                uploadDate: '2024-02-01',
                deviceCode: 'MFP-ALZ-02',
                type: 'protokol',
                deviceId: 'DEV-102',
                deviceName: 'Canon imageRUNNER ADVANCE DX 6855i',
            },
            {
                id: 'DOC-ALZ-03',
                name: 'ramcova_smlouva_o_najmu_2024.pdf',
                size: '1.2 MB',
                uploadDate: '2024-01-10',
                type: 'smlouva',
            },
            {
                id: 'DOC-ALZ-04',
                name: 'dodatek_c1_rozsireni_zarizeni.pdf',
                size: '410 kB',
                uploadDate: '2024-02-01',
                type: 'smlouva',
            },
        ],
        // Zpětná kompatibilita
        ic: '27082440',
        street: 'Jankovcova 1522/53',
        city: 'Praha 7 - Holešovice',
        zip: '170 00',
        bankAccount: '19-2000145399/0800',
        status: 'active',
        contactPerson: 'Ing. Tomáš Horák',
        createdAt: '2024-01-15',
        associatedAccounts: [
            {
                id: 'ACC-ALZ-01',
                accountNumber: '19-2000145399/0800',
                payerName: 'Alza Logistics a.s. - Centrální účet',
                relationship: 'Hlavní firemní účet',
                addedAt: '2024-01-15',
                note: 'Centrální treasury pro úhrady pronájmů',
            },
            {
                id: 'ACC-ALZ-02',
                accountNumber: '2100849201/2010',
                payerName: 'Alza Logistics a.s. - Provozní účet',
                relationship: 'Provozní účet depa',
                addedAt: '2024-03-10',
            },
        ],
    },
    // -------------------------------------------------------------------------
    // 2. Dopravní podnik hl. m. Prahy a.s. - POS terminál Wincor Nixdorf
    // -------------------------------------------------------------------------
    {
        id: 'CUST-002',
        name: 'Dopravní podnik hl. m. Prahy a.s.',
        ico: '00005886',
        dic: 'CZ00005886',
        phone: '+420 296 191 111',
        email: 'pronajmy.it@dpp.cz',
        address: 'Sokolovská 42/217, 190 00 Praha 9 - Vysočany',
        note: 'Státní/městský podnik, splatnost faktur 30 dnů.',
        createdDate: '2023-06-10',
        variableSymbol: '1050000588',
        bankAccounts: [
            { account: '100005886/0300', note: 'ČSOB (hlavní sběrný účet)' },
            { account: '27-100005886/0800', note: 'Česká spořitelna' },
        ],
        documents: [
            {
                id: 'DOC-DPP-01',
                name: 'protokol_prevzeti_POS_DPP_01.pdf',
                size: '310 kB',
                uploadDate: '2023-07-01',
                deviceCode: 'POS-DPP-01',
                type: 'protokol',
                deviceId: 'DEV-105',
                deviceName: 'Wincor Nixdorf Beetle iScan POS Terminál',
            },
            {
                id: 'DOC-DPP-02',
                name: 'smlouva_o_najmu_terminalu_dpp.pdf',
                size: '890 kB',
                uploadDate: '2023-06-25',
                type: 'smlouva',
            },
        ],
        // Zpětná kompatibilita
        ic: '00005886',
        street: 'Sokolovská 42/217',
        city: 'Praha 9 - Vysočany',
        zip: '190 00',
        bankAccount: '100005886/0300',
        status: 'active',
        contactPerson: 'Bc. Martin Černý',
        createdAt: '2023-06-10',
        associatedAccounts: [
            {
                id: 'ACC-DPP-01',
                accountNumber: '100005886/0300',
                payerName: 'Dopravní podnik hl. m. Prahy a.s.',
                relationship: 'Hlavní účet ČSOB',
                addedAt: '2023-06-10',
            },
        ],
    },
    // -------------------------------------------------------------------------
    // 3. Metrostav DIZ s.r.o. - Velkoformátový plotter
    // -------------------------------------------------------------------------
    {
        id: 'CUST-003',
        name: 'Metrostav DIZ s.r.o.',
        ico: '24213926',
        dic: 'CZ24213926',
        phone: '+420 266 014 111',
        email: 'uctarna@metrostavdiz.cz',
        address: 'Koželužská 2450/4, 180 00 Praha 8 - Libeň',
        note: 'Pronájem velkoformátových plotterů na stavbách.',
        createdDate: '2023-09-01',
        variableSymbol: '1092421392',
        bankAccounts: [
            { account: '502001489/2700', note: 'UniCredit Bank (hlavní provozní)' },
            { account: '19-502001489/0800', note: 'Česká spořitelna' },
        ],
        documents: [
            {
                id: 'DOC-MET-01',
                name: 'protokol_predani_plotter_TX4100.pdf',
                size: '420 kB',
                uploadDate: '2023-10-01',
                deviceCode: 'PLT-MET-01',
                type: 'protokol',
                deviceId: 'DEV-109',
                deviceName: 'Canon imagePROGRAF TX-4100 Plotter 44"',
            },
            {
                id: 'DOC-MET-02',
                name: 'dodatek_c1_smlouva_o_pronajmu.pdf',
                size: '185 kB',
                uploadDate: '2024-03-01',
                type: 'smlouva',
            },
        ],
        // Zpětná kompatibilita
        ic: '24213926',
        street: 'Koželužská 2450/4',
        city: 'Praha 8 - Libeň',
        zip: '180 00',
        bankAccount: '502001489/2700',
        status: 'active',
        contactPerson: 'Ing. Pavel Dvořák',
        createdAt: '2023-09-01',
        associatedAccounts: [
            {
                id: 'ACC-MET-01',
                accountNumber: '502001489/2700',
                payerName: 'Metrostav DIZ s.r.o.',
                relationship: 'Hlavní účet UniCredit',
                addedAt: '2023-09-01',
            },
        ],
    },
    // -------------------------------------------------------------------------
    // 4. Kofola ČeskoSlovensko a.s. - Kávovar
    // -------------------------------------------------------------------------
    {
        id: 'CUST-004',
        name: 'Kofola ČeskoSlovensko a.s.',
        ico: '24261980',
        dic: 'CZ24261980',
        phone: '+420 597 497 497',
        email: 'finance@kofola.cz',
        address: 'Nad Porubkou 2278/31a, 708 00 Ostrava - Poruba',
        note: 'Pronájem profesionálního firemního kávovaru.',
        createdDate: '2024-03-20',
        variableSymbol: '1122426198',
        bankAccounts: [
            { account: '2107384911/2010', note: 'Fio banka treasury' },
            { account: '43-2107384911/0100', note: 'Komerční banka' },
        ],
        documents: [
            {
                id: 'DOC-KOF-01',
                name: 'protokol_instalace_kavovar_jura.pdf',
                size: '195 kB',
                uploadDate: '2024-04-01',
                deviceCode: 'KAV-KOF-01',
                type: 'protokol',
                deviceId: 'DEV-112',
                deviceName: 'Jura GIGA X8c Gen II Profesionální kávovar',
            },
            {
                id: 'DOC-KOF-02',
                name: 'smlouva_najem_kavovar_servis.pdf',
                size: '620 kB',
                uploadDate: '2024-03-25',
                type: 'smlouva',
            },
        ],
        // Zpětná kompatibilita
        ic: '24261980',
        street: 'Nad Porubkou 2278/31a',
        city: 'Ostrava - Poruba',
        zip: '708 00',
        bankAccount: '2107384911/2010',
        status: 'active',
        contactPerson: 'Lucie Benešová',
        createdAt: '2024-03-20',
        associatedAccounts: [
            {
                id: 'ACC-KOF-01',
                accountNumber: '2107384911/2010',
                payerName: 'Kofola ČeskoSlovensko a.s.',
                relationship: 'Fio banka treasury',
                addedAt: '2024-03-20',
            },
        ],
    },
    // -------------------------------------------------------------------------
    // 5. Lékárny BENU Česká republika s.r.o. - Tiskárna etiket a faktur
    // -------------------------------------------------------------------------
    {
        id: 'CUST-005',
        name: 'Lékárny BENU Česká republika s.r.o.',
        ico: '49621173',
        dic: 'CZ49621173',
        phone: '+420 221 599 111',
        email: 'ap-invoices@benu.cz',
        address: 'K Pérovně 945/7, 102 00 Praha 10 - Hostivař',
        note: 'Pravidelné platby vždy k 10. dni v měsíci.',
        createdDate: '2023-11-12',
        variableSymbol: '1174962117',
        bankAccounts: [
            { account: '43-1892830287/0100', note: 'Komerční banka' },
            { account: '2700492819/2010', note: 'Fio banka' },
        ],
        documents: [
            {
                id: 'DOC-BEN-01',
                name: 'protokol_predani_brother_mfc.pdf',
                size: '210 kB',
                uploadDate: '2024-01-01',
                deviceCode: 'MFP-BEN-01',
                type: 'protokol',
                deviceId: 'DEV-117',
                deviceName: 'Brother MFC-L9570CDW Kancelářská tiskárna',
            },
        ],
        // Zpětná kompatibilita
        ic: '49621173',
        street: 'K Pérovně 945/7',
        city: 'Praha 10 - Hostivař',
        zip: '102 00',
        bankAccount: '43-1892830287/0100',
        status: 'active',
        contactPerson: 'Mgr. Helena Křížová',
        createdAt: '2023-11-12',
        associatedAccounts: [
            {
                id: 'ACC-BEN-01',
                accountNumber: '43-1892830287/0100',
                payerName: 'Lékárny BENU Česká republika s.r.o.',
                relationship: 'Komerční banka',
                addedAt: '2023-11-12',
            },
        ],
    },
    // -------------------------------------------------------------------------
    // SENIOR SCENARIOS (Příklady s rodinnými plátci a alternativními účty)
    // -------------------------------------------------------------------------
    {
        id: 'CUST-021',
        name: 'Jan Novák',
        ico: '12345678',
        dic: '',
        phone: '+420 602 111 222',
        email: 'novak.jan.senior@seznam.cz',
        address: 'Lipová 452/18, 140 00 Praha 4 - Krč',
        note: 'Senior s více přidruženými účty rodinných příslušníků.',
        createdDate: '2024-02-10',
        variableSymbol: '20260906',
        bankAccounts: [
            { account: '670100-2210849201/6210', note: 'mBank (vlastní účet)' },
            { account: '123456789/0100', note: 'Komerční banka (dcera Jana Nováková)' },
            { account: '987654321/0800', note: 'Česká spořitelna (syn Petr Novák)' },
        ],
        documents: [
            {
                id: 'DOC-NOV-01',
                name: 'protokol_predani_tiskarna_novak.pdf',
                size: '180 kB',
                uploadDate: '2024-02-15',
                deviceCode: 'MFP-NOV-01',
                type: 'protokol',
                deviceId: 'DEV-170',
                deviceName: 'Canon imageRUNNER C3530i Kancelářská multifunkce',
            },
        ],
        // Zpětná kompatibilita
        ic: '12345678',
        street: 'Lipová 452/18',
        city: 'Praha 4 - Krč',
        zip: '140 00',
        bankAccount: '670100-2210849201/6210',
        status: 'active',
        contactPerson: 'Jan Novák (senior) / Jana Nováková (dcera)',
        createdAt: '2024-02-10',
        associatedAccounts: [
            {
                id: 'ACC-NOV-01',
                accountNumber: '123456789/0100',
                payerName: 'Jana Nováková',
                relationship: 'dcera',
                addedAt: '2024-02-10',
                note: 'Dcera, hradí pravidelně nájem tiskárny za otce',
            },
            {
                id: 'ACC-NOV-02',
                accountNumber: '987654321/0800',
                payerName: 'Petr Novák',
                relationship: 'syn',
                addedAt: '2024-05-15',
                note: 'Syn, občasné doplatky a mimořádné platby',
            },
        ],
    },
    {
        id: 'CUST-022',
        name: 'Marie Černá',
        ico: '87654321',
        dic: '',
        phone: '+420 721 333 444',
        email: 'marie.cerna@centrum.cz',
        address: 'Květinová 12, 602 00 Brno - Střed',
        note: 'Senior, za kterého platí dcera ze svého bankovního účtu.',
        createdDate: '2024-03-01',
        variableSymbol: '20260908',
        bankAccounts: [
            { account: '2900819283/2010', note: 'Fio banka' },
            { account: '19-876543210/0100', note: 'Česká spořitelna (dcera Bc. Lucie Černá)' },
        ],
        documents: [
            {
                id: 'DOC-CER-01',
                name: 'protokol_predani_kavovar_cerna.pdf',
                size: '165 kB',
                uploadDate: '2024-03-01',
                deviceCode: 'KAV-CER-01',
                type: 'protokol',
                deviceId: 'DEV-171',
                deviceName: 'DeLonghi Magnifica S Profesionální kávovar',
            },
        ],
        // Zpětná kompatibilita
        ic: '87654321',
        street: 'Květinová 12',
        city: 'Brno - Střed',
        zip: '602 00',
        bankAccount: '2900819283/2010',
        status: 'active',
        contactPerson: 'Bc. Lucie Černá (dcera)',
        createdAt: '2024-03-01',
        associatedAccounts: [
            {
                id: 'ACC-CER-01',
                accountNumber: '19-876543210/0100',
                payerName: 'Bc. Lucie Černá',
                relationship: 'dcera',
                addedAt: '2024-03-01',
                note: 'Dcera, spravuje finance a hradí kávovar pro maminku',
            },
        ],
    },
    {
        id: 'CUST-023',
        name: 'František Procházka',
        ico: '76543210',
        dic: '',
        phone: '+420 732 555 666',
        email: 'frantisek.prochazka@volny.cz',
        address: 'Nádražní 88/4, 530 02 Pardubice',
        note: 'Senior, za kterého platí syn ze svého účtu ČS.',
        createdDate: '2024-01-20',
        variableSymbol: '20260909',
        bankAccounts: [
            { account: '115-38491028/0100', note: 'Komerční banka' },
            { account: '27-456789012/0800', note: 'Česká spořitelna (syn Ing. Martin Procházka)' },
        ],
        documents: [
            {
                id: 'DOC-PRO-01',
                name: 'protokol_instalace_pos_prochazka.pdf',
                size: '190 kB',
                uploadDate: '2024-01-20',
                deviceCode: 'POS-PRO-01',
                type: 'protokol',
                deviceId: 'DEV-172',
                deviceName: 'Dotykačka Komplet POS Pokladní systém',
            },
        ],
        // Zpětná kompatibilita
        ic: '76543210',
        street: 'Nádražní 88/4',
        city: 'Pardubice',
        zip: '530 02',
        bankAccount: '115-38491028/0100',
        status: 'active',
        contactPerson: 'Ing. Martin Procházka (syn)',
        createdAt: '2024-01-20',
        associatedAccounts: [
            {
                id: 'ACC-PRO-01',
                accountNumber: '27-456789012/0800',
                payerName: 'Ing. Martin Procházka',
                relationship: 'syn',
                addedAt: '2024-01-20',
                note: 'Syn, nastavený trvalý příkaz na POS systém',
            },
        ],
    },
    {
        id: 'CUST-024',
        name: 'Josef Dvořák',
        ico: '65432109',
        dic: '',
        phone: '+420 608 777 888',
        email: 'dvorak.josef@email.cz',
        address: 'Pod Lesem 19, 301 00 Plzeň',
        note: 'Senior, který platí nájem sám přes internetové bankovnictví.',
        createdDate: '2024-04-05',
        variableSymbol: '20260907',
        bankAccounts: [
            { account: '2100849201/2010', note: 'Fio banka (vlastní účet)' },
        ],
        documents: [
            {
                id: 'DOC-DVO-01',
                name: 'protokol_predani_hp_tiskarna.pdf',
                size: '175 kB',
                uploadDate: '2024-04-05',
                deviceCode: 'MFP-DVO-01',
                type: 'protokol',
                deviceId: 'DEV-173',
                deviceName: 'HP LaserJet Enterprise M608dn Tiskárna',
            },
        ],
        // Zpětná kompatibilita
        ic: '65432109',
        street: 'Pod Lesem 19',
        city: 'Plzeň',
        zip: '301 00',
        bankAccount: '2100849201/2010',
        status: 'active',
        contactPerson: 'Josef Dvořák',
        createdAt: '2024-04-05',
        associatedAccounts: [
            {
                id: 'ACC-DVO-01',
                accountNumber: '2100849201/2010',
                payerName: 'Josef Dvořák',
                relationship: 'Vlastní účet',
                addedAt: '2024-04-05',
                note: 'Platí sám z vlastního bankovnictví se správným VS',
            },
        ],
    },
];
export const INITIAL_DEVICES = [
    // -------------------------------------------------------------------------
    // CUST-001 (Alza Logistics a.s.) - Sjednocený VS 1012708244 pro obě zařízení
    // -------------------------------------------------------------------------
    {
        id: 'DEV-101',
        name: 'Canon imageRUNNER ADVANCE DX C5860i',
        type: 'Multifunkční tiskárna',
        code: 'MFP-ALZ-01',
        serialNumber: 'CN-DX5860-98421',
        status: 'in_rental',
        customerId: 'CUST-001',
        customerName: 'Alza Logistics a.s.',
        variableSymbol: '1012708244',
        monthlyPrice: 8500,
        paymentDay: 15,
        rentStartDate: '2024-02-01',
        rentEndDate: null,
        installationAddress: 'Depo Chrášťany - Příjem zboží, U Silnice 284, 252 19 Chrášťany',
        protocolFile: {
            name: 'protokol_predani_MFP_ALZ_01.pdf',
            url: '/docs/protokol_predani_MFP_ALZ_01.pdf',
            uploadDate: '2024-01-15',
        },
        // Zpětná kompatibilita
        monthlyRent: 8500,
        dueDay: 15,
        startDate: '2024-02-01',
        vs: '1012708244',
        location: 'Depo Chrášťany - Příjem zboží, U Silnice 284, 252 19 Chrášťany',
        handoverProtocol: {
            fileName: 'protokol_predani_MFP_ALZ_01.pdf',
            fileSize: '248 kB',
            uploadedAt: '2024-01-15',
            docNumber: 'PP-2024-0101',
            fileType: 'pdf',
        },
    },
    {
        id: 'DEV-102',
        name: 'Canon imageRUNNER ADVANCE DX 6855i',
        type: 'Multifunkční tiskárna',
        code: 'MFP-ALZ-02',
        serialNumber: 'CN-DX6855-33109',
        status: 'in_rental',
        customerId: 'CUST-001',
        customerName: 'Alza Logistics a.s.',
        variableSymbol: '1012708244', // SJEDNOCENO S VS ZÁKAZNÍKA (zrušeno dřívější duplicitní 1022708244)
        monthlyPrice: 7200,
        paymentDay: 15,
        rentStartDate: '2024-02-01',
        rentEndDate: null,
        installationAddress: 'Holešovice HQ - Backoffice, Jankovcova 1522/53, 170 00 Praha 7',
        protocolFile: {
            name: 'protokol_predani_MFP_ALZ_02.pdf',
            url: '/docs/protokol_predani_MFP_ALZ_02.pdf',
            uploadDate: '2024-02-01',
        },
        // Zpětná kompatibilita
        monthlyRent: 7200,
        dueDay: 15,
        startDate: '2024-02-01',
        vs: '1012708244',
        location: 'Holešovice HQ - Backoffice, Jankovcova 1522/53, 170 00 Praha 7',
        handoverProtocol: {
            fileName: 'protokol_predani_MFP_ALZ_02.pdf',
            fileSize: '228 kB',
            uploadedAt: '2024-02-01',
            docNumber: 'PP-2024-0102',
            fileType: 'pdf',
        },
    },
    // -------------------------------------------------------------------------
    // CUST-002 (Dopravní podnik hl. m. Prahy a.s.) - Wincor Nixdorf POS
    // -------------------------------------------------------------------------
    {
        id: 'DEV-105',
        name: 'Wincor Nixdorf Beetle iScan POS Terminál',
        type: 'POS pokladní systém',
        code: 'POS-DPP-01',
        serialNumber: 'WN-ISCAN-7721',
        status: 'in_rental',
        customerId: 'CUST-002',
        customerName: 'Dopravní podnik hl. m. Prahy a.s.',
        variableSymbol: '1050000588',
        monthlyPrice: 12500,
        paymentDay: 15,
        rentStartDate: '2023-07-01',
        rentEndDate: null,
        installationAddress: 'Centrální dispečink Na Bojišti 1437/4, 120 00 Praha 2',
        protocolFile: {
            name: 'protokol_prevzeti_POS_DPP_01.pdf',
            url: '/docs/protokol_prevzeti_POS_DPP_01.pdf',
            uploadDate: '2023-07-01',
        },
        // Zpětná kompatibilita
        monthlyRent: 12500,
        dueDay: 15,
        startDate: '2023-07-01',
        vs: '1050000588',
        location: 'Centrální dispečink Na Bojišti 1437/4, 120 00 Praha 2',
        handoverProtocol: {
            fileName: 'protokol_prevzeti_POS_DPP_01.pdf',
            fileSize: '310 kB',
            uploadedAt: '2023-07-01',
            docNumber: 'PP-2023-0105',
            fileType: 'pdf',
        },
    },
    // -------------------------------------------------------------------------
    // CUST-003 (Metrostav DIZ s.r.o.) - Plotter
    // -------------------------------------------------------------------------
    {
        id: 'DEV-109',
        name: 'Canon imagePROGRAF TX-4100 Plotter 44"',
        type: 'Velkoformátový plotter',
        code: 'PLT-MET-01',
        serialNumber: 'CN-TX4100-55012',
        status: 'in_rental',
        customerId: 'CUST-003',
        customerName: 'Metrostav DIZ s.r.o.',
        variableSymbol: '1092421392',
        monthlyPrice: 5000,
        paymentDay: 15,
        rentStartDate: '2023-10-01',
        rentEndDate: null,
        installationAddress: 'Stavba Metro D - Pankrác, Na Strži, 140 00 Praha 4',
        protocolFile: {
            name: 'protokol_predani_plotter_TX4100.pdf',
            url: '/docs/protokol_predani_plotter_TX4100.pdf',
            uploadDate: '2023-10-01',
        },
        // Zpětná kompatibilita
        monthlyRent: 5000,
        dueDay: 15,
        startDate: '2023-10-01',
        vs: '1092421392',
        location: 'Stavba Metro D - Pankrác, Na Strži, 140 00 Praha 4',
        handoverProtocol: {
            fileName: 'protokol_predani_plotter_TX4100.pdf',
            fileSize: '420 kB',
            uploadedAt: '2023-10-01',
            docNumber: 'PP-2023-0109',
            fileType: 'pdf',
        },
    },
    // -------------------------------------------------------------------------
    // CUST-004 (Kofola ČeskoSlovensko a.s.) - Kávovar
    // -------------------------------------------------------------------------
    {
        id: 'DEV-112',
        name: 'Jura GIGA X8c Gen II Profesionální kávovar',
        type: 'Kávovar',
        code: 'KAV-KOF-01',
        serialNumber: 'JR-GX8C-19482',
        status: 'in_rental',
        customerId: 'CUST-004',
        customerName: 'Kofola ČeskoSlovensko a.s.',
        variableSymbol: '1122426198',
        monthlyPrice: 5400,
        paymentDay: 15,
        rentStartDate: '2024-04-01',
        rentEndDate: null,
        installationAddress: 'Centrála Ostrava - Zasedací místnost A, 3. patro',
        protocolFile: {
            name: 'protokol_instalace_kavovar_jura.pdf',
            url: '/docs/protokol_instalace_kavovar_jura.pdf',
            uploadDate: '2024-04-01',
        },
        // Zpětná kompatibilita
        monthlyRent: 5400,
        dueDay: 15,
        startDate: '2024-04-01',
        vs: '1122426198',
        location: 'Centrála Ostrava',
        handoverProtocol: {
            fileName: 'protokol_instalace_kavovar_jura.pdf',
            fileSize: '195 kB',
            uploadedAt: '2024-04-01',
            docNumber: 'PP-2024-0112',
            fileType: 'pdf',
        },
    },
    // -------------------------------------------------------------------------
    // CUST-005 (Lékárny BENU) - Tiskárna
    // -------------------------------------------------------------------------
    {
        id: 'DEV-117',
        name: 'Brother MFC-L9570CDW Kancelářská tiskárna',
        type: 'Multifunkční tiskárna',
        code: 'MFP-BEN-01',
        serialNumber: 'BR-L9570-3819',
        status: 'in_rental',
        customerId: 'CUST-005',
        customerName: 'Lékárny BENU Česká republika s.r.o.',
        variableSymbol: '1174962117',
        monthlyPrice: 5000,
        paymentDay: 15,
        rentStartDate: '2024-01-01',
        rentEndDate: null,
        installationAddress: 'Centrální sklad Hostivař - Expedice léků',
        protocolFile: {
            name: 'protokol_predani_brother_mfc.pdf',
            url: '/docs/protokol_predani_brother_mfc.pdf',
            uploadDate: '2024-01-01',
        },
        // Zpětná kompatibilita
        monthlyRent: 5000,
        dueDay: 15,
        startDate: '2024-01-01',
        vs: '1174962117',
        location: 'Centrální sklad Hostivař',
        handoverProtocol: {
            fileName: 'protokol_predani_brother_mfc.pdf',
            fileSize: '210 kB',
            uploadedAt: '2024-01-01',
            docNumber: 'PP-2024-0117',
            fileType: 'pdf',
        },
    },
    // -------------------------------------------------------------------------
    // SENIOR DEVICES (Pronajatá zařízení seniorů s rodinnými plátci)
    // -------------------------------------------------------------------------
    {
        id: 'DEV-170',
        name: 'Canon imageRUNNER C3530i Kancelářská multifunkce',
        type: 'Multifunkční tiskárna',
        code: 'MFP-NOV-01',
        serialNumber: 'CN-C3530-99182',
        status: 'in_rental',
        customerId: 'CUST-021',
        customerName: 'Jan Novák',
        variableSymbol: '20260906',
        monthlyPrice: 5000,
        paymentDay: 15,
        rentStartDate: '2024-02-15',
        rentEndDate: null,
        installationAddress: 'Provozovna Praha 4, Lipová 452/18',
        protocolFile: null,
        // Zpětná kompatibilita
        monthlyRent: 5000,
        dueDay: 15,
        startDate: '2024-02-15',
        vs: '20260906',
        location: 'Provozovna Praha 4',
    },
    {
        id: 'DEV-171',
        name: 'DeLonghi Magnifica S Profesionální kávovar',
        type: 'Kávovar',
        code: 'KAV-CER-01',
        serialNumber: 'DL-MAGS-48201',
        status: 'in_rental',
        customerId: 'CUST-022',
        customerName: 'Marie Černá',
        variableSymbol: '20260908',
        monthlyPrice: 4500,
        paymentDay: 15,
        rentStartDate: '2024-03-01',
        rentEndDate: null,
        installationAddress: 'Provozovna Brno, Květinová 12',
        protocolFile: null,
        // Zpětná kompatibilita
        monthlyRent: 4500,
        dueDay: 15,
        startDate: '2024-03-01',
        vs: '20260908',
        location: 'Provozovna Brno',
    },
    {
        id: 'DEV-172',
        name: 'Dotykačka Komplet POS Pokladní systém',
        type: 'POS pokladní systém',
        code: 'POS-PRO-01',
        serialNumber: 'DOT-KMP-10394',
        status: 'in_rental',
        customerId: 'CUST-023',
        customerName: 'František Procházka',
        variableSymbol: '20260909',
        monthlyPrice: 5000,
        paymentDay: 15,
        rentStartDate: '2024-01-20',
        rentEndDate: null,
        installationAddress: 'Prodejna Pardubice, Nádražní 88/4',
        protocolFile: null,
        // Zpětná kompatibilita
        monthlyRent: 5000,
        dueDay: 15,
        startDate: '2024-01-20',
        vs: '20260909',
        location: 'Prodejna Pardubice',
    },
    {
        id: 'DEV-173',
        name: 'HP LaserJet Enterprise M608dn Tiskárna',
        type: 'Multifunkční tiskárna',
        code: 'MFP-DVO-01',
        serialNumber: 'HP-M608-55019',
        status: 'in_rental',
        customerId: 'CUST-024',
        customerName: 'Josef Dvořák',
        variableSymbol: '20260907',
        monthlyPrice: 5000,
        paymentDay: 15,
        rentStartDate: '2024-04-05',
        rentEndDate: null,
        installationAddress: 'Kancelář Plzeň, Pod Lesem 19',
        protocolFile: null,
        // Zpětná kompatibilita
        monthlyRent: 5000,
        dueDay: 15,
        startDate: '2024-04-05',
        vs: '20260907',
        location: 'Kancelář Plzeň',
    },
    // -------------------------------------------------------------------------
    // SKLADEM (Čistě skladová zařízení: customerId=null, monthlyPrice=null, ...)
    // -------------------------------------------------------------------------
    {
        id: 'DEV-180',
        name: 'Prusa PRO HT90 Průmyslová 3D tiskárna',
        type: '3D tiskárna',
        code: '3DP-SKL-01',
        serialNumber: 'PR-HT90-99482',
        status: 'in_stock',
        customerId: null,
        customerName: null,
        variableSymbol: null,
        monthlyPrice: null,
        paymentDay: null,
        rentStartDate: null,
        rentEndDate: null,
        installationAddress: null,
        protocolFile: null,
        // Zpětná kompatibilita
        monthlyRent: 0,
        dueDay: 15,
        startDate: '',
        vs: '',
        location: '',
    },
    {
        id: 'DEV-181',
        name: 'HP LaserJet Pro MFP 4102fdw',
        type: 'Multifunkční tiskárna',
        code: 'MFP-SKL-02',
        serialNumber: 'HP-M4102-44190',
        status: 'in_stock',
        customerId: null,
        customerName: null,
        variableSymbol: null,
        monthlyPrice: null,
        paymentDay: null,
        rentStartDate: null,
        rentEndDate: null,
        installationAddress: null,
        protocolFile: null,
        // Zpětná kompatibilita
        monthlyRent: 0,
        dueDay: 15,
        startDate: '',
        vs: '',
        location: '',
    },
    {
        id: 'DEV-182',
        name: 'DeLonghi Dinamica Plus Kávovar',
        type: 'Kávovar',
        code: 'KAV-SKL-03',
        serialNumber: 'DL-ECAM-37095',
        status: 'in_stock',
        customerId: null,
        customerName: null,
        variableSymbol: null,
        monthlyPrice: null,
        paymentDay: null,
        rentStartDate: null,
        rentEndDate: null,
        installationAddress: null,
        protocolFile: null,
        // Zpětná kompatibilita
        monthlyRent: 0,
        dueDay: 15,
        startDate: '',
        vs: '',
        location: '',
    },
];
export function generateInitialSchedulesAndTransactions() {
    const schedules = [];
    const transactions = [];
    const allocations = [];
    let txCounter = 101;
    let allocCounter = 1;
    const periods = ['2026-08', '2026-09'];
    // 1. Generate base schedules for all assigned rented devices
    // VÝHRADNĚ SE SDÍLENÝM VS PŘÍSLUŠNÉHO ZÁKAZNÍKA!
    INITIAL_DEVICES.filter((d) => d.customerId && (d.status === 'in_rental' || d.status === 'Aktivní')).forEach((device) => {
        const customer = INITIAL_CUSTOMERS.find((c) => c.id === device.customerId);
        const unifiedVs = customer?.variableSymbol || device.variableSymbol || device.vs || '';
        const monthlyPrice = device.monthlyPrice ?? device.monthlyRent ?? 0;
        const paymentDay = device.paymentDay ?? device.dueDay ?? 15;
        const dueDayStr = String(Math.min(28, Math.max(1, paymentDay))).padStart(2, '0');
        periods.forEach((period) => {
            const scheduleId = `SCH-${device.id}-${period}`;
            const dueDate = `${period}-${dueDayStr}`;
            const scheduledAmount = monthlyPrice;
            schedules.push({
                id: scheduleId,
                period,
                deviceId: device.id,
                customerId: device.customerId,
                vs: unifiedVs,
                dueDate,
                scheduledAmount,
                paidAmount: 0,
                remainingAmount: scheduledAmount,
                status: period === '2026-08' ? 'overdue' : 'unpaid',
                invoiceNumber: `FV-${period.replace('-', '')}-${unifiedVs.slice(-4)}`,
            });
        });
    });
    // Helper to mark a schedule paid/partial and link to a transaction
    const allocateTo = (txId, scheduleId, amount, date, note) => {
        const sch = schedules.find((s) => s.id === scheduleId);
        if (!sch)
            throw new Error(`Schedule not found: ${scheduleId}`);
        const allocId = `ALLOC-${allocCounter++}`;
        const alloc = {
            id: allocId,
            bankTransactionId: txId,
            paymentScheduleId: sch.id,
            customerId: sch.customerId,
            deviceId: sch.deviceId,
            amount,
            allocatedAt: date,
            note: note || `Párování s platbou ${txId}`,
        };
        allocations.push(alloc);
        sch.paidAmount += amount;
        sch.remainingAmount = Math.max(0, sch.scheduledAmount - sch.paidAmount);
        sch.status = sch.remainingAmount === 0 ? 'paid' : 'partially_paid';
        sch.lastPaymentDate = date;
        return alloc;
    };
    // ----------------------------------------------------------------------------------
    // 1. SENIOR PLATÍCÍ SÁM (Josef Dvořák, VS 20260907, 5 000 Kč)
    // PRIORITA 1: Jednoznačná shoda VS
    // ----------------------------------------------------------------------------------
    const tx1Id = `TX-BANK-${txCounter++}`;
    const alloc1 = allocateTo(tx1Id, 'SCH-DEV-173-2026-09', 5000, '2026-09-07', 'Automatické párování dle VS 20260907');
    transactions.push({
        id: tx1Id,
        date: '2026-09-07',
        amount: 5000,
        counterAccount: '2100849201/2010',
        counterAccountName: 'Josef Dvořák',
        vs: '20260907',
        message: 'Uhrada najmu HP tiskarna 09/2026',
        status: 'paired',
        pairingReason: 'P1: Jednoznačná shoda variabilního symbolu (VS 20260907)',
        pairingPriority: 1,
        allocations: alloc1 ? [alloc1] : [],
    });
    // Also mark August paid for Josef Dvořák
    const tx1bId = `TX-BANK-${txCounter++}`;
    const alloc1b = allocateTo(tx1bId, 'SCH-DEV-173-2026-08', 5000, '2026-08-12', 'Pravidelná úhrada za 08/2026');
    transactions.push({
        id: tx1bId,
        date: '2026-08-12',
        amount: 5000,
        counterAccount: '2100849201/2010',
        counterAccountName: 'Josef Dvořák',
        vs: '20260907',
        message: 'Uhrada najmu HP tiskarna 08/2026',
        status: 'paired',
        pairingReason: 'P1: Jednoznačná shoda variabilního symbolu (VS 20260907)',
        pairingPriority: 1,
        allocations: alloc1b ? [alloc1b] : [],
    });
    // ----------------------------------------------------------------------------------
    // 2. SENIOR, ZA KTERÉHO PLATÍ DCERA ZE ZNÁMÉHO ÚČTU BEZ VS (Marie Černá, 4 500 Kč)
    // PRIORITA 2: Známý účet plátce (dcera: Bc. Lucie Černá) + přesná částka
    // ----------------------------------------------------------------------------------
    const tx2Id = `TX-BANK-${txCounter++}`;
    const alloc2 = allocateTo(tx2Id, 'SCH-DEV-171-2026-09', 4500, '2026-09-08', 'Spárováno dle známého účtu dcery');
    transactions.push({
        id: tx2Id,
        date: '2026-09-08',
        amount: 4500,
        counterAccount: '19-876543210/0100',
        counterAccountName: 'Bc. Lucie Černá',
        vs: '',
        message: 'Najem kavovaru mama zari 2026',
        status: 'paired',
        pairingReason: 'P2: Shoda známého účtu plátce (dcera: Bc. Lucie Černá, 19-876543210/0100) a částky 4 500 Kč',
        pairingPriority: 2,
        allocations: alloc2 ? [alloc2] : [],
    });
    // ----------------------------------------------------------------------------------
    // 3. SENIOR, ZA KTERÉHO PLATÍ SYN ZE ZNÁMÉHO ÚČTU BEZ VS (František Procházka, 5 000 Kč)
    // PRIORITA 2: Známý účet plátce (syn: Ing. Martin Procházka) + přesná částka
    // ----------------------------------------------------------------------------------
    const tx3Id = `TX-BANK-${txCounter++}`;
    const alloc3 = allocateTo(tx3Id, 'SCH-DEV-172-2026-09', 5000, '2026-09-09', 'Spárováno dle známého účtu syna');
    transactions.push({
        id: tx3Id,
        date: '2026-09-09',
        amount: 5000,
        counterAccount: '27-456789012/0800',
        counterAccountName: 'Ing. Martin Procházka',
        vs: '',
        message: 'Trvaly prikaz najem POS prodejny',
        status: 'paired',
        pairingReason: 'P2: Shoda známého účtu plátce (syn: Ing. Martin Procházka, 27-456789012/0800) a částky 5 000 Kč',
        pairingPriority: 2,
        allocations: alloc3 ? [alloc3] : [],
    });
    // ----------------------------------------------------------------------------------
    // 4. ZÁKAZNÍK S VÍCE PŘIDRUŽENÝMI ÚČTY (Jan Novák - dcera Jana Nováková bez VS)
    // PRIORITA 2: Shoda známého účtu dcery (123456789/0100) a částky 5 000 Kč za 08/2026
    // ----------------------------------------------------------------------------------
    const tx4Id = `TX-BANK-${txCounter++}`;
    const alloc4 = allocateTo(tx4Id, 'SCH-DEV-170-2026-08', 5000, '2026-08-14', 'Úhrada od dcery Jany Novákové');
    transactions.push({
        id: tx4Id,
        date: '2026-08-14',
        amount: 5000,
        counterAccount: '123456789/0100',
        counterAccountName: 'Jana Nováková',
        vs: '',
        message: 'Platba tiskarny tata srpen',
        status: 'paired',
        pairingReason: 'P2: Shoda známého účtu plátce (dcera: Jana Nováková, 123456789/0100) a částky 5 000 Kč',
        pairingPriority: 2,
        allocations: alloc4 ? [alloc4] : [],
    });
    // ----------------------------------------------------------------------------------
    // 5. PLATBA BEZ VS S TEXTOVOU SHODOU (Priority 3 -> ⚠️ Vyžaduje potvrzení)
    // Platba 5 000 Kč z neznámého účtu se zprávou "Uhrada za pronajem tiskarny Jan Novak 09/2026"
    // Systém NEPÁRUJE automaticky! Označuje jako: ⚠️ Doporučená shoda — vyžaduje potvrzení
    // ----------------------------------------------------------------------------------
    const tx5Id = `TX-BANK-${txCounter++}`;
    transactions.push({
        id: tx5Id,
        date: '2026-09-10',
        amount: 5000,
        counterAccount: '7788990011/0800',
        counterAccountName: 'Mgr. Eva Horáková',
        vs: '',
        message: 'Uhrada za pronajem tiskarny Jan Novak 09/2026',
        status: 'requires_confirmation',
        pairingReason: 'P3: Textová shoda jména ve zprávě ("Jan Novak") a částky 5 000 Kč — vyžaduje potvrzení',
        pairingPriority: 3,
        allocations: [],
    });
    // ----------------------------------------------------------------------------------
    // 6. PLATBA SE ŠPATNÝM / PŘEKLEPNUTÝM VS (Priority 3/Conflict -> ⚠️ Vyžaduje kontrolu)
    // Platba 8 500 Kč z účtu Alza Logistics, ale s překlepem ve VS 9999270824
    // ----------------------------------------------------------------------------------
    const tx6Id = `TX-BANK-${txCounter++}`;
    transactions.push({
        id: tx6Id,
        date: '2026-09-03',
        amount: 8500,
        counterAccount: '19-2000145399/0800',
        counterAccountName: 'Alza Logistics a.s.',
        vs: '9999270824',
        message: 'Faktura za multifunkcni tiskarnu Chrastany',
        status: 'requires_confirmation',
        pairingReason: 'Konflikt VS: Neexistující VS 9999270824, nalezena shoda účtu s Alza Logistics a.s. — vyžaduje kontrolu',
        pairingPriority: 3,
        allocations: [],
    });
    // ----------------------------------------------------------------------------------
    // 7. ČÁSTEČNÁ PLATBA (Partial payment with VS -> 🟠 Částečně zaplaceno)
    // Předpis 5 000 Kč (BENU - Brother tiskárna za 09/2026), Platba 3 000 Kč
    // Výsledek: Předpis 5 000 Kč, Zaplaceno 3 000 Kč, Zbývá 2 000 Kč
    // ----------------------------------------------------------------------------------
    const tx7Id = `TX-BANK-${txCounter++}`;
    const alloc7 = allocateTo(tx7Id, 'SCH-DEV-117-2026-09', 3000, '2026-09-04', 'Částečná záloha na nájem');
    transactions.push({
        id: tx7Id,
        date: '2026-09-04',
        amount: 3000,
        counterAccount: '43-1892830287/0100',
        counterAccountName: 'Lékárny BENU Česká republika s.r.o.',
        vs: '1174962117',
        message: 'Zaloha na najem tiskarny Brother 09/2026',
        status: 'partially_allocated',
        pairingReason: 'P1: Částečná úhrada předpisu dle VS 1174962117 (uhrazeno 3 000 Kč z 5 000 Kč, zbývá 2 000 Kč)',
        pairingPriority: 1,
        allocations: alloc7 ? [alloc7] : [],
    });
    // ----------------------------------------------------------------------------------
    // 8. JEDNA PLATBA POKRÝVAJÍCÍ VÍCE PŘEDPISŮ (Multi-schedule coverage)
    // Metrostav má 2 otevřené předpisy (08/2026: 5 000 Kč a 09/2026: 5 000 Kč)
    // Přijde platba 10 000 Kč -> Systém navrhuje rozdělení a vyžaduje potvrzení uživatelem
    // ----------------------------------------------------------------------------------
    const tx8Id = `TX-BANK-${txCounter++}`;
    transactions.push({
        id: tx8Id,
        date: '2026-09-05',
        amount: 10000,
        counterAccount: '502001489/2700',
        counterAccountName: 'Metrostav DIZ s.r.o.',
        vs: '',
        message: 'Uhrada najmu plotru za srpen a zari',
        status: 'requires_confirmation',
        pairingReason: 'Platba může pokrýt 2 nezaplacené předpisy: 08/2026 (5 000 Kč) + 09/2026 (5 000 Kč)',
        pairingPriority: 3,
        allocations: [],
    });
    // ----------------------------------------------------------------------------------
    // 9. NEIDENTIFIKOVATELNÁ PLATBA (Unknown account, no VS, generic text -> ⚪ Nepřiřazeno)
    // ----------------------------------------------------------------------------------
    const tx9Id = `TX-BANK-${txCounter++}`;
    transactions.push({
        id: tx9Id,
        date: '2026-09-08',
        amount: 12500,
        counterAccount: '9988776655/5500',
        counterAccountName: 'TRANS LOGISTICS CZ s.r.o.',
        vs: '',
        message: 'Faktura za poskytnute sluzby',
        status: 'unassigned',
        pairingPriority: 4,
        allocations: [],
    });
    // ----------------------------------------------------------------------------------
    // 10. DVĚ MOŽNÉ SHODY STEJNÉ ČÁSTKY (Ambiguous amount without account/VS -> ⚪ Nepřiřazeno)
    // DŮLEŽITÉ: Nikdy nepárovat pouze podle částky!
    // Platba 5 000 Kč z neznámého účtu bez VS a bez textu
    // ----------------------------------------------------------------------------------
    const tx10Id = `TX-BANK-${txCounter++}`;
    transactions.push({
        id: tx10Id,
        date: '2026-09-09',
        amount: 5000,
        counterAccount: '1122334455/0300',
        counterAccountName: 'NEZNÁMÝ PLÁTCE',
        vs: '',
        message: 'Platba za pronajem',
        status: 'unassigned',
        pairingPriority: 4,
        allocations: [],
    });
    // Calculate pairing candidates for all unassigned or confirmation-requiring transactions
    transactions.forEach((t) => {
        if (t.status === 'unassigned' || t.status === 'requires_confirmation') {
            const evalRes = evaluateTransactionPairing(t, INITIAL_CUSTOMERS, INITIAL_DEVICES, schedules);
            t.suggestedCandidate = evalRes.topCandidate;
            t.suggestedCandidates = evalRes.candidates;
        }
    });
    return { schedules, transactions, allocations };
}
//# sourceMappingURL=mockData.js.map