import 'dotenv/config';
import { db } from './index.js';
import {
  equipment,
  customers,
  customerBankAccounts,
  rentals,
  paymentSchedules,
  bankTransactions,
  paymentAllocations,
  documents,
  appSettings,
  users,
  appUsers,
} from './schema.js';
import { sql, eq } from 'drizzle-orm';
import { hash } from '@node-rs/argon2';
import { randomUUID } from 'crypto';

async function seed() {
  console.log('🌱 Zahajuji seedování realistických produkčních dat...');

  // 1. Pročištění tabulek v korektním pořadí (FK závislosti)
  console.log('🧹 Čištění stávajících provozních dat...');
  await db.execute(sql`
    TRUNCATE TABLE 
      payment_allocations,
      bank_transactions,
      payment_schedules,
      documents,
      rentals,
      customer_bank_accounts,
      equipment,
      customers,
      app_settings
    CASCADE;
  `);

  // 2. Nastavení aplikace (app_settings)
  console.log('⚙️  Vkládání výchozího nastavení aplikace...');
  await db.insert(appSettings).values({
    id: 1,
    companyName: 'RENTAL PRO s.r.o.',
    ico: '24158931',
    dic: 'CZ24158931',
    address: 'Kancelářská 125/4, 140 00 Praha 4 - Krč',
    contactEmail: 'info@rentalpro.cz',
    contactPhone: '+420 800 123 456',
    bankAccount: '2101234567',
    bankCode: '2010',
    receiptPrefix: 'PPD-2026-',
    nextReceiptNumber: 105,
    defaultDueDays: 15,
    overdueGraceDays: 14,
    autoPairByName: true,
    allowPartialPayments: true,
    defaultPeriod: '2026-09',
    currencyFormat: 'Kč',
    tableDensity: 'standard',
    autoPairToleranceDays: 7,
    overdueThresholdDays: 14,
  });

  // 3. Administrátorský uživatel (admin@admin.cz / admin123)
  console.log('👤 Inicializace administrátora (admin@admin.cz / admin123)...');
  const adminPasswordHash = await hash('admin123');
  const existingUser = await db.select().from(users).where(eq(users.email, 'admin@admin.cz')).limit(1);
  if (existingUser.length === 0) {
    await db.insert(users).values({
      email: 'admin@admin.cz',
      passwordHash: adminPasswordHash,
      role: 'admin',
      twoFactorEnabled: false,
    });
  } else {
    await db.update(users).set({
      passwordHash: adminPasswordHash,
      twoFactorEnabled: false,
    }).where(eq(users.email, 'admin@admin.cz'));
  }

  const existingAppUser = await db.select().from(appUsers).where(eq(appUsers.login, 'admin')).limit(1);
  if (existingAppUser.length === 0) {
    await db.insert(appUsers).values({
      id: 'user-1',
      login: 'admin',
      fullName: 'Administrátor',
      role: 'admin',
      isActive: true,
      email: 'admin@admin.cz',
    });
  }

  // 4. Zákazníci (10 zákazníků s rozmanitou platební morálkou)
  console.log('👥 Vkládání zákazníků...');
  const customersData = [
    {
      id: 'CUST-001',
      name: 'Auto Bohemia s.r.o.',
      ico: '28472911',
      dic: 'CZ28472911',
      phone: '+420 777 123 456',
      email: 'novotny@autobohemia.cz',
      address: 'Průmyslová 1420, 102 00 Praha 10',
      street: 'Průmyslová 1420',
      city: 'Praha 10',
      zip: '10200',
      contactPerson: 'Ing. Pavel Novotný',
      bankAccount: '123456789/0800',
      variableSymbol: '2026001',
      status: 'active' as const,
      createdDate: '2025-01-10',
    },
    {
      id: 'CUST-002',
      name: 'Stavby Novák s.r.o.',
      ico: '48291034',
      dic: 'CZ48291034',
      phone: '+420 602 345 678',
      email: 'novak@stavbynovak.cz',
      address: 'K Žižkovu 851/9, 190 00 Praha 9',
      street: 'K Žižkovu 851/9',
      city: 'Praha 9',
      zip: '19000',
      contactPerson: 'Miroslav Novák',
      bankAccount: '234567890/0300',
      variableSymbol: '2026002',
      status: 'active' as const,
      createdDate: '2025-02-15',
    },
    {
      id: 'CUST-003',
      name: 'Kavárna Slavia s.r.o.',
      ico: '59102834',
      dic: 'CZ59102834',
      phone: '+420 721 987 654',
      email: 'kavarna@slaviapraha.cz',
      address: 'Národní 1011/1, 110 00 Praha 1',
      street: 'Národní 1011/1',
      city: 'Praha 1',
      zip: '11000',
      contactPerson: 'Lucie Procházková',
      bankAccount: '345678901/0100',
      variableSymbol: '2026003',
      status: 'active' as const,
      createdDate: '2025-03-01',
    },
    {
      id: 'CUST-004',
      name: 'Filip Vondráček',
      ico: '88912045',
      dic: null,
      phone: '+420 733 445 566',
      email: 'filip.vondracek@seznam.cz',
      address: 'Pod Vinicí 45, 276 01 Mělník',
      street: 'Pod Vinicí 45',
      city: 'Mělník',
      zip: '27601',
      contactPerson: 'Filip Vondráček',
      bankAccount: '456789012/2010',
      variableSymbol: '2026004',
      status: 'active' as const,
      createdDate: '2025-01-05',
    },
    {
      id: 'CUST-005',
      name: 'TechSoft Solutions s.r.o.',
      ico: '04938201',
      dic: 'CZ04938201',
      phone: '+420 774 221 100',
      email: 'fakturace@techsoft.cz',
      address: 'Technologická 8, 612 00 Brno',
      street: 'Technologická 8',
      city: 'Brno',
      zip: '61200',
      contactPerson: 'David Černý',
      bankAccount: '567890123/5500',
      variableSymbol: '2026005',
      status: 'active' as const,
      createdDate: '2025-04-10',
    },
    {
      id: 'CUST-006',
      name: 'Úklid Expres Morava s.r.o.',
      ico: '17283940',
      dic: 'CZ17283940',
      phone: '+420 728 554 433',
      email: 'kralova@uklid-morava.cz',
      address: 'Holandská 2, 639 00 Brno',
      street: 'Holandská 2',
      city: 'Brno',
      zip: '63900',
      contactPerson: 'Jana Králová',
      bankAccount: '678901234/6210',
      variableSymbol: '2026006',
      status: 'active' as const,
      createdDate: '2025-05-12',
    },
    {
      id: 'CUST-007',
      name: 'Design Studio Pixel s.r.o.',
      ico: '29384756',
      dic: 'CZ29384756',
      phone: '+420 608 112 233',
      email: 'tomas@studiopixel.cz',
      address: 'Dukelských hrdinů 24, 170 00 Praha 7',
      street: 'Dukelských hrdinů 24',
      city: 'Praha 7',
      zip: '17000',
      contactPerson: 'Tomáš Veselý',
      bankAccount: '789012345/2700',
      variableSymbol: '2026007',
      status: 'active' as const,
      createdDate: '2025-06-01',
    },
    {
      id: 'CUST-008',
      name: 'Gastro Servis Bohemia a.s.',
      ico: '19283746',
      dic: 'CZ19283746',
      phone: '+420 775 889 900',
      email: 'maly@gastrobohemia.cz',
      address: 'Vídeňská 120, 619 00 Brno',
      street: 'Vídeňská 120',
      city: 'Brno',
      zip: '61900',
      contactPerson: 'Ing. Robert Malý',
      bankAccount: '890123456/0800',
      variableSymbol: '2026008',
      status: 'active' as const,
      createdDate: '2025-02-20',
    },
    {
      id: 'CUST-009',
      name: 'DataLink Networks s.r.o.',
      ico: '08192837',
      dic: 'CZ08192837',
      phone: '+420 773 990 011',
      email: 'svoboda@datalink.cz',
      address: 'Evropská 178, 160 00 Praha 6',
      street: 'Evropská 178',
      city: 'Praha 6',
      zip: '16000',
      contactPerson: 'Petr Svoboda',
      bankAccount: '901234567/0300',
      variableSymbol: '2026009',
      status: 'active' as const,
      createdDate: '2025-07-01',
    },
    {
      id: 'CUST-010',
      name: 'Ekologické stavby Morava s.r.o.',
      ico: '15928304',
      dic: 'CZ15928304',
      phone: '+420 605 443 322',
      email: 'dvorak@ekostavby.cz',
      address: 'Bratislavská 40, 690 02 Břeclav',
      street: 'Bratislavská 40',
      city: 'Břeclav',
      zip: '69002',
      contactPerson: 'Martin Dvořák',
      bankAccount: '112233445/0100',
      variableSymbol: '2026010',
      status: 'active' as const,
      createdDate: '2025-08-15',
    },
  ];

  await db.insert(customers).values(customersData);

  // Bankovní účty zákazníků (customer_bank_accounts)
  for (const c of customersData) {
    if (c.bankAccount) {
      await db.insert(customerBankAccounts).values({
        id: randomUUID(),
        customerId: c.id,
        account: c.bankAccount,
        note: `Hlavní provozní účet ${c.name}`,
      });
    }
  }

  // 5. Zařízení (Equipment) – 20 položek s pestrým zastoupením kategorií i stavů
  console.log('💻 Vkládání zařízení (evidence a sklad)...');
  const equipmentData = [
    // V pronájmu (rented) – Kancelářská technika
    {
      id: randomUUID(),
      internalCode: 'EQ-0001',
      name: 'PC stanice Lenovo ThinkCentre M70q',
      type: 'Výpočetní technika',
      description: 'Kompaktní firemní stolní počítač, Intel Core i5, 16GB RAM, 512GB SSD',
      monthlyPrice: '850.00',
      status: 'rented' as const,
      isArchived: false,
    },
    {
      id: randomUUID(),
      internalCode: 'EQ-0002',
      name: 'Notebook Dell Latitude 5540',
      type: 'Výpočetní technika',
      description: '15.6" FHD notebook, Intel Core i7, 32GB RAM, 1TB SSD, podsvícená klávesnice',
      monthlyPrice: '1200.00',
      status: 'rented' as const,
      isArchived: false,
    },
    {
      id: randomUUID(),
      internalCode: 'EQ-0003',
      name: 'Notebook HP ProBook 450 G10',
      type: 'Výpočetní technika',
      description: 'Spolehlivý pracovní notebook, Intel Core i5, 16GB RAM, 512GB SSD',
      monthlyPrice: '1100.00',
      status: 'rented' as const,
      isArchived: false,
    },
    {
      id: randomUUID(),
      internalCode: 'EQ-0004',
      name: 'Tiskárna Canon ImageRunner Advance DX',
      type: 'Tiskárna / Kopírka',
      description: 'Vysokokapacitní multifunkční laserová A3 tiskárna s duplexním podavačem',
      monthlyPrice: '2400.00',
      status: 'rented' as const,
      isArchived: false,
    },
    {
      id: randomUUID(),
      internalCode: 'EQ-0005',
      name: 'Velkoformátová tiskárna HP DesignJet T650',
      type: 'Tiskárna / Kopírka',
      description: 'Plotr 36" pro architektonické plány a grafické tisky s podstavcem a košem',
      monthlyPrice: '3200.00',
      status: 'rented' as const,
      isArchived: false,
    },
    {
      id: randomUUID(),
      internalCode: 'EQ-0006',
      name: 'Monitor Dell UltraSharp 27" 4K',
      type: 'Příslušenství',
      description: 'Profesionální IPS monitor s USB-C hubem a 99% sRGB pokrytím',
      monthlyPrice: '450.00',
      status: 'rented' as const,
      isArchived: false,
    },
    {
      id: randomUUID(),
      internalCode: 'EQ-0007',
      name: 'Server Synology DiskStation DS923+',
      type: 'Síťové prvky',
      description: '4-šachtové NAS úložiště, 4x 4TB Enterprise HDD v RAID 5, 32GB RAM',
      monthlyPrice: '1800.00',
      status: 'rented' as const,
      isArchived: false,
    },

    // V pronájmu (rented) – Stroje a vybavení dle kontextu
    {
      id: randomUUID(),
      internalCode: 'EQ-0008',
      name: 'Čisticí stroj Kärcher BR 40/10 C',
      type: 'Úklidová technika',
      description: 'Kompaktní podlahový mycí stroj s odsáváním pro komerční prostory a haly',
      monthlyPrice: '3500.00',
      status: 'rented' as const,
      isArchived: false,
    },
    {
      id: randomUUID(),
      internalCode: 'EQ-0009',
      name: 'Vysokotlaký čistič Kärcher HD 5/15 C Plus',
      type: 'Úklidová technika',
      description: 'Profesionální studenovodní vysokotlaký čistič s rotační tryskou',
      monthlyPrice: '1600.00',
      status: 'rented' as const,
      isArchived: false,
    },
    {
      id: randomUUID(),
      internalCode: 'EQ-0010',
      name: 'Přívěsný vozík Agados VZ-26',
      type: 'Dopravní technika',
      description: 'Brzděný jednonápravový přívěs, ložná plocha 2500x1250 mm, nosnost 1300 kg',
      monthlyPrice: '2200.00',
      status: 'rented' as const,
      isArchived: false,
    },
    {
      id: randomUUID(),
      internalCode: 'EQ-0011',
      name: 'Kávovar DeLonghi Pro Magnifica',
      type: 'Gastro vybavení',
      description: 'Automatický kávovar pro firemní zázemí, příprava 2 šálků, integrovaný mlýnek',
      monthlyPrice: '1500.00',
      status: 'rented' as const,
      isArchived: false,
    },
    {
      id: randomUUID(),
      internalCode: 'EQ-0012',
      name: 'Kávovar Jura GIGA X3 Professional',
      type: 'Gastro vybavení',
      description: 'Prémiový velkokapacitní kávovar pro gastro provozy s připojením na vodovod',
      monthlyPrice: '4200.00',
      status: 'rented' as const,
      isArchived: false,
    },
    {
      id: randomUUID(),
      internalCode: 'EQ-0013',
      name: 'Stavební odvlhčovač Master DH 752',
      type: 'Stavební technika',
      description: 'Vysokovýkonný průmyslový odvlhčovač zdiva s kapacitou 47 l / 24 h',
      monthlyPrice: '5000.00',
      status: 'rented' as const,
      isArchived: false,
    },

    // Skladem (available) – Připraveno k pronájmu
    {
      id: randomUUID(),
      internalCode: 'EQ-0014',
      name: 'Notebook Dell Latitude 5440',
      type: 'Výpočetní technika',
      description: '14" FHD notebook, Intel Core i5, 16GB RAM, 512GB SSD, skladem připraven k expedici',
      monthlyPrice: '1150.00',
      status: 'available' as const,
      isArchived: false,
    },
    {
      id: randomUUID(),
      internalCode: 'EQ-0015',
      name: 'Barevná tiskárna Epson WorkForce Pro WF-C579R',
      type: 'Tiskárna / Kopírka',
      description: 'Rychlá inkoustová multifunkce s ultra vysokou výtěžností inkoustových sáčků',
      monthlyPrice: '1400.00',
      status: 'available' as const,
      isArchived: false,
    },
    {
      id: randomUUID(),
      internalCode: 'EQ-0016',
      name: 'Průmyslový vysavač Kärcher NT 30/1 Tact Te L',
      type: 'Úklidová technika',
      description: 'Mokro-suchý vysavač s automatickým oklepem filtru a zásuvkou na nářadí',
      monthlyPrice: '950.00',
      status: 'available' as const,
      isArchived: false,
    },
    {
      id: randomUUID(),
      internalCode: 'EQ-0017',
      name: 'Mobilní elektrocentrála Honda EU22i',
      type: 'Stavební technika',
      description: 'Tichý invertorový benzínový generátor 2.2 kW s čistou sinusoidou',
      monthlyPrice: '2800.00',
      status: 'available' as const,
      isArchived: false,
    },

    // Servis a Archiv (maintenance, archived)
    {
      id: randomUUID(),
      internalCode: 'EQ-0018',
      name: 'Čisticí stroj Nilfisk SC401 B',
      type: 'Úklidová technika',
      description: 'Bateriový podlahový mycí stroj – v dílně na pravidelném servisu sací lišty',
      monthlyPrice: '3100.00',
      status: 'maintenance' as const,
      isArchived: false,
    },
    {
      id: randomUUID(),
      internalCode: 'EQ-0019',
      name: 'Notebook Lenovo ThinkPad E15 Gen 2',
      type: 'Výpočetní technika',
      description: 'Vyřazeno z evidence: fatální poškození základní desky po pádu a polití kapalinou',
      monthlyPrice: '900.00',
      status: 'archived' as const,
      isArchived: true,
      archivedAt: new Date('2026-03-15T10:00:00Z'),
    },
    {
      id: randomUUID(),
      internalCode: 'EQ-0020',
      name: 'Přívěsný vozík Agados Handy-20',
      type: 'Dopravní technika',
      description: 'Trvale vyřazeno: totální škoda rámu po dopravní nehodě',
      monthlyPrice: '1800.00',
      status: 'archived' as const,
      isArchived: true,
      archivedAt: new Date('2026-02-10T14:30:00Z'),
    },
  ];

  await db.insert(equipment).values(equipmentData);

  // Mapa pro snadné odkazování na zařízení
  const eqMap = new Map(equipmentData.map(e => [e.internalCode, e]));

  // 6. Pronájmy (Rentals)
  console.log('📝 Vytváření aktivních nájemních smluv...');
  const rentalsData = [
    // CUST-001: Auto Bohemia s.r.o. (2 zařízení, vzorný zákazník)
    {
      id: randomUUID(),
      customerId: 'CUST-001',
      equipmentId: eqMap.get('EQ-0001')!.id,
      quantity: 1,
      monthlyPrice: '850.00',
      billingDayInMonth: 15,
      variableSymbol: '2026001',
      installationAddress: 'Průmyslová 1420, Praha 10, Kancelář dispečinku č. 204',
      status: 'active' as const,
      startDate: '2026-01-01',
      note: 'Dlouhodobý pronájem PC pracoviště pro dispečink',
    },
    {
      id: randomUUID(),
      customerId: 'CUST-001',
      equipmentId: eqMap.get('EQ-0004')!.id,
      quantity: 1,
      monthlyPrice: '2400.00',
      billingDayInMonth: 15,
      variableSymbol: '2026001',
      installationAddress: 'Průmyslová 1420, Praha 10, Chodba recepce',
      status: 'active' as const,
      startDate: '2026-01-01',
      note: 'Multifunkční tiskové centrum s tonerovým servisem',
    },

    // CUST-002: Stavby Novák s.r.o. (V termínu do 15. 9. 2026)
    {
      id: randomUUID(),
      customerId: 'CUST-002',
      equipmentId: eqMap.get('EQ-0010')!.id,
      quantity: 1,
      monthlyPrice: '2200.00',
      billingDayInMonth: 15,
      variableSymbol: '2026002',
      installationAddress: 'K Žižkovu 851/9, Praha 9, Stavební dvůr',
      status: 'active' as const,
      startDate: '2026-01-01',
      note: 'Pronájem přívěsu pro převoz stavebního materiálu',
    },

    // CUST-003: Kavárna Slavia s.r.o. (1 měsíc po splatnosti za srpen + září v termínu)
    {
      id: randomUUID(),
      customerId: 'CUST-003',
      equipmentId: eqMap.get('EQ-0011')!.id,
      quantity: 1,
      monthlyPrice: '1500.00',
      billingDayInMonth: 15,
      variableSymbol: '2026003',
      installationAddress: 'Národní 1011/1, Praha 1, Barová část',
      status: 'active' as const,
      startDate: '2026-01-01',
      note: 'Pronájem kávovaru DeLonghi pro denní provoz',
    },

    // CUST-004: Filip Vondráček (CHRONICKÝ DLUŽNÍK, 8 měsíců po 5 000 Kč = 40 000 Kč dluh!)
    {
      id: randomUUID(),
      customerId: 'CUST-004',
      equipmentId: eqMap.get('EQ-0013')!.id,
      quantity: 1,
      monthlyPrice: '5000.00',
      billingDayInMonth: 15,
      variableSymbol: '2026004',
      installationAddress: 'Pod Vinicí 45, 276 01 Mělník, Rodinný dům rekonstrukce',
      status: 'active' as const,
      startDate: '2026-02-01',
      note: 'Pronájem stavebního odvlhčovače Master – zákazník nekomunikuje a neplatí!',
    },

    // CUST-005: TechSoft Solutions s.r.o. (Předpis 2026-09 má v inboxu nespárovanou platbu s překlepem ve VS)
    {
      id: randomUUID(),
      customerId: 'CUST-005',
      equipmentId: eqMap.get('EQ-0002')!.id,
      quantity: 1,
      monthlyPrice: '1200.00',
      billingDayInMonth: 15,
      variableSymbol: '2026005',
      installationAddress: 'Technologická 8, Brno, Kancelář dev týmu',
      status: 'active' as const,
      startDate: '2026-01-01',
      note: 'Pronájem vývojářského notebooku Dell Latitude',
    },
    {
      id: randomUUID(),
      customerId: 'CUST-005',
      equipmentId: eqMap.get('EQ-0006')!.id,
      quantity: 1,
      monthlyPrice: '450.00',
      billingDayInMonth: 15,
      variableSymbol: '2026005',
      installationAddress: 'Technologická 8, Brno, Kancelář dev týmu',
      status: 'active' as const,
      startDate: '2026-01-01',
      note: 'Pronájem externího 4K monitoru Dell',
    },

    // CUST-006: Úklid Expres Morava s.r.o. (Platba za září přišla bez VS, čeká v inboxu)
    {
      id: randomUUID(),
      customerId: 'CUST-006',
      equipmentId: eqMap.get('EQ-0008')!.id,
      quantity: 1,
      monthlyPrice: '3500.00',
      billingDayInMonth: 15,
      variableSymbol: '2026006',
      installationAddress: 'Holandská 2, Brno, Sklad úklidových strojů',
      status: 'active' as const,
      startDate: '2026-01-01',
      note: 'Průmyslový mycí stroj Kärcher',
    },

    // CUST-007: Design Studio Pixel s.r.o. (Vzorný)
    {
      id: randomUUID(),
      customerId: 'CUST-007',
      equipmentId: eqMap.get('EQ-0005')!.id,
      quantity: 1,
      monthlyPrice: '3200.00',
      billingDayInMonth: 15,
      variableSymbol: '2026007',
      installationAddress: 'Dukelských hrdinů 24, Praha 7, Grafické studio',
      status: 'active' as const,
      startDate: '2026-01-01',
      note: 'Velkoformátový plotr HP DesignJet',
    },

    // CUST-008: Gastro Servis Bohemia a.s. (Vzorný)
    {
      id: randomUUID(),
      customerId: 'CUST-008',
      equipmentId: eqMap.get('EQ-0012')!.id,
      quantity: 1,
      monthlyPrice: '4200.00',
      billingDayInMonth: 15,
      variableSymbol: '2026008',
      installationAddress: 'Vídeňská 120, Brno, Firemní showroom',
      status: 'active' as const,
      startDate: '2026-01-01',
      note: 'Prémiový kávovar Jura GIGA X3',
    },

    // CUST-009: DataLink Networks s.r.o. (Vzorný)
    {
      id: randomUUID(),
      customerId: 'CUST-009',
      equipmentId: eqMap.get('EQ-0007')!.id,
      quantity: 1,
      monthlyPrice: '1800.00',
      billingDayInMonth: 15,
      variableSymbol: '2026009',
      installationAddress: 'Evropská 178, Praha 6, Serverovna',
      status: 'active' as const,
      startDate: '2026-01-01',
      note: 'Zálohovací NAS Synology DS923+',
    },

    // CUST-010: Ekologické stavby Morava s.r.o. (Částečná úhrada za srpen, září neuhrazeno)
    {
      id: randomUUID(),
      customerId: 'CUST-010',
      equipmentId: eqMap.get('EQ-0009')!.id,
      quantity: 1,
      monthlyPrice: '1600.00',
      billingDayInMonth: 15,
      variableSymbol: '2026010',
      installationAddress: 'Bratislavská 40, Břeclav, Provozní základna',
      status: 'active' as const,
      startDate: '2026-01-01',
      note: 'Tlaková myčka Kärcher HD 5/15',
    },
  ];

  await db.insert(rentals).values(rentalsData);

  // 7. Platební předpisy (Payment Schedules), Bankovní transakce a Alokace za období 2026-04 až 2026-09
  console.log('💰 Generování předpisů, transakcí a párování za 6 měsíců...');

  const periods = [
    { period: '2026-04', month: 4, year: 2026, start: '2026-04-01', end: '2026-04-30', due: '2026-04-15' },
    { period: '2026-05', month: 5, year: 2026, start: '2026-05-01', end: '2026-05-31', due: '2026-05-15' },
    { period: '2026-06', month: 6, year: 2026, start: '2026-06-01', end: '2026-06-30', due: '2026-06-15' },
    { period: '2026-07', month: 7, year: 2026, start: '2026-07-01', end: '2026-07-31', due: '2026-07-15' },
    { period: '2026-08', month: 8, year: 2026, start: '2026-08-01', end: '2026-08-31', due: '2026-08-15' },
    { period: '2026-09', month: 9, year: 2026, start: '2026-09-01', end: '2026-09-30', due: '2026-09-15' },
  ];

  let txCounter = 1000;
  let allocCounter = 1000;

  for (const rental of rentalsData) {
    const cust = customersData.find(c => c.id === rental.customerId)!;
    const monthlyAmt = parseFloat(rental.monthlyPrice);

    // Zvláštní ošetření pro Filipa Vondráčka (CUST-004): 8 měsíců dluží (2026-02 až 2026-09 po 5 000 Kč)
    if (rental.customerId === 'CUST-004') {
      const vondracekPeriods = [
        { period: '2026-02', month: 2, year: 2026, start: '2026-02-01', end: '2026-02-28', due: '2026-02-15' },
        { period: '2026-03', month: 3, year: 2026, start: '2026-03-01', end: '2026-03-31', due: '2026-03-15' },
        ...periods,
      ];

      for (const p of vondracekPeriods) {
        const isCurrentPeriod = p.period === '2026-09';
        // 2026-02 až 2026-08 jsou po splatnosti ('overdue'); 2026-09 je v termínu ('unpaid', splatnost 15. 9.)
        const status = isCurrentPeriod ? ('unpaid' as const) : ('overdue' as const);

        await db.insert(paymentSchedules).values({
          id: randomUUID(),
          rentalId: rental.id,
          customerId: rental.customerId,
          period: p.period,
          periodMonth: p.month,
          periodYear: p.year,
          variableSymbol: rental.variableSymbol,
          periodStartDate: p.start,
          periodEndDate: p.end,
          dueDate: p.due,
          scheduledAmount: rental.monthlyPrice,
          paidAmount: '0.00',
          remainingAmount: rental.monthlyPrice,
          status,
          isPrepaid: false,
          invoiceNumber: `FV-${p.year}-${String(p.month).padStart(2, '0')}-004`,
        });
      }
      continue; // Filip Vondráček nezaplatil ani korunu
    }

    // Pro ostatní zákazníky generujeme předpisy za období 2026-04 až 2026-09
    for (const p of periods) {
      let status: 'paid' | 'partially_paid' | 'unpaid' | 'overdue' = 'paid';
      let paidAmount = monthlyAmt;
      let remainingAmount = 0;
      let shouldCreateTransaction = true;

      if (rental.customerId === 'CUST-002') {
        // Stavby Novák: 2026-04 až 2026-08 uhrazeno, 2026-09 je v termínu před splatností (15. 9.)
        if (p.period === '2026-09') {
          status = 'unpaid';
          paidAmount = 0;
          remainingAmount = monthlyAmt;
          shouldCreateTransaction = false;
        }
      } else if (rental.customerId === 'CUST-003') {
        // Kavárna Slavia: 2026-04 až 2026-07 uhrazeno, 2026-08 neuhrazeno (po splatnosti), 2026-09 neuhrazeno (v termínu)
        if (p.period === '2026-08') {
          status = 'overdue';
          paidAmount = 0;
          remainingAmount = monthlyAmt;
          shouldCreateTransaction = false;
        } else if (p.period === '2026-09') {
          status = 'unpaid';
          paidAmount = 0;
          remainingAmount = monthlyAmt;
          shouldCreateTransaction = false;
        }
      } else if (rental.customerId === 'CUST-005') {
        // TechSoft Solutions: 2026-04 až 2026-08 uhrazeno v pořádku; 2026-09 má platbu s překlepem ve VS v inboxu
        if (p.period === '2026-09') {
          status = 'unpaid';
          paidAmount = 0;
          remainingAmount = monthlyAmt;
          shouldCreateTransaction = false;
        }
      } else if (rental.customerId === 'CUST-006') {
        // Úklid Expres Morava: 2026-04 až 2026-08 uhrazeno; 2026-09 má platbu bez VS v inboxu
        if (p.period === '2026-09') {
          status = 'unpaid';
          paidAmount = 0;
          remainingAmount = monthlyAmt;
          shouldCreateTransaction = false;
        }
      } else if (rental.customerId === 'CUST-010') {
        // Ekostavby Morava: 2026-04 až 2026-07 uhrazeno; 2026-08 uhrazena jen polovina (800 Kč); 2026-09 neuhrazeno
        if (p.period === '2026-08') {
          status = 'partially_paid';
          paidAmount = 800;
          remainingAmount = 800;
          shouldCreateTransaction = true; // Vytvoříme částečnou transakci na 800 Kč
        } else if (p.period === '2026-09') {
          status = 'unpaid';
          paidAmount = 0;
          remainingAmount = monthlyAmt;
          shouldCreateTransaction = false;
        }
      }

      const scheduleId = randomUUID();
      const lastPaymentDate = shouldCreateTransaction
        ? `${p.year}-${String(p.month).padStart(2, '0')}-12`
        : null;

      await db.insert(paymentSchedules).values({
        id: scheduleId,
        rentalId: rental.id,
        customerId: rental.customerId,
        period: p.period,
        periodMonth: p.month,
        periodYear: p.year,
        variableSymbol: rental.variableSymbol,
        periodStartDate: p.start,
        periodEndDate: p.end,
        dueDate: p.due,
        scheduledAmount: rental.monthlyPrice,
        paidAmount: paidAmount.toFixed(2),
        remainingAmount: remainingAmount.toFixed(2),
        status,
        isPrepaid: false,
        lastPaymentDate,
        invoiceNumber: `FV-${p.year}-${String(p.month).padStart(2, '0')}-${rental.variableSymbol?.slice(-3) || '000'}`,
      });

      // Vytvoření spárované bankovní transakce a alokace
      if (shouldCreateTransaction && paidAmount > 0) {
        txCounter++;
        allocCounter++;
        const txId = `TX-${p.period.replace('-', '')}-${txCounter}`;
        const txDate = `${p.year}-${String(p.month).padStart(2, '0')}-11`;

        await db.insert(bankTransactions).values({
          id: txId,
          date: txDate,
          amount: paidAmount.toFixed(2),
          counterAccount: cust.bankAccount,
          counterAccountName: cust.name,
          vs: rental.variableSymbol,
          message: `Úhrada nájemného ${p.period} dle smlouvy`,
          status: 'paired',
          paymentType: 'bank',
          pairingReason: `Automatické párování: shoda VS ${rental.variableSymbol} a částky ${paidAmount} Kč`,
          pairingPriority: 10,
        });

        await db.insert(paymentAllocations).values({
          id: `ALLOC-${allocCounter}`,
          bankTransactionId: txId,
          paymentScheduleId: scheduleId,
          customerId: rental.customerId,
          rentalId: rental.id,
          amount: paidAmount.toFixed(2),
          paymentType: 'bank',
          note: `Automaticky spárováno s předpisem ${p.period}`,
        });
      }
    }
  }

  // 8. Nespárované položky v párovacím inboxu pro demonstraci párování
  console.log('📥 Vkládání nespárovaných plateb do inboxu...');
  const unmatchedTransactions = [
    {
      // 1. Překlep ve VS: TechSoft poslal 1650 Kč (1200 + 450 Kč), ale s VS 2026050 místo 2026005
      id: 'TX-INBOX-001',
      date: '2026-09-08',
      amount: '1650.00',
      counterAccount: '567890123/5500',
      counterAccountName: 'TechSoft Solutions s.r.o.',
      vs: '2026050', // Překlep!
      message: 'Platba nájemného za notebook a monitor - září 2026',
      status: 'requires_confirmation' as const,
      paymentType: 'bank' as const,
      pairingReason: 'Detekována shoda dle známého protiúčtu zákazníka (TechSoft Solutions) a částky; VS má překlep (2026050 vs 2026005)',
      pairingPriority: 2,
    },
    {
      // 2. Platba bez VS: Úklid Expres Morava poslal 3500 Kč, bez VS, ale se svým jménem v poznámce a shodným účtem
      id: 'TX-INBOX-002',
      date: '2026-09-07',
      amount: '3500.00',
      counterAccount: '678901234/6210',
      counterAccountName: 'Uklid Expres Morava s.r.o.',
      vs: null, // Chybí VS!
      message: 'Najemne cistici stroj Karcher zari 2026 Uklid Morava',
      status: 'unassigned' as const,
      paymentType: 'bank' as const,
      pairingReason: 'Nenalezen VS, nalezena shoda účtu a názvu zákazníka v databázi',
      pairingPriority: 1,
    },
    {
      // 3. Neznámá platba bez VS: Příchozí platba 2 200 Kč od soukromé osoby
      id: 'TX-INBOX-003',
      date: '2026-09-09',
      amount: '2200.00',
      counterAccount: '998877665/0800',
      counterAccountName: 'Zdeněk Kučera',
      vs: null,
      message: 'pronajem privesu kucera',
      status: 'unassigned' as const,
      paymentType: 'bank' as const,
      pairingReason: null,
      pairingPriority: null,
    },
  ];

  await db.insert(bankTransactions).values(unmatchedTransactions);

  // 9. Dokumenty (centrální evidence smluv a protokolů)
  console.log('📁 Vkládání vzorových smluv a předávacích protokolů...');
  const firstRentals = rentalsData.slice(0, 5);
  for (let i = 0; i < firstRentals.length; i++) {
    const r = firstRentals[i];
    await db.insert(documents).values([
      {
        id: randomUUID(),
        customerId: r.customerId,
        rentalId: r.id,
        fileName: `Smlouva_o_najmu_${r.variableSymbol}.pdf`,
        fileUrl: `/uploads/contracts/smlouva_${r.variableSymbol}.pdf`,
        fileSizeBytes: 245000 + i * 15000,
        mimeType: 'application/pdf',
        documentType: 'contract',
        description: `Nájemní smlouva č. NS-${r.variableSymbol}/2026 podepsaná oběma stranami`,
      },
      {
        id: randomUUID(),
        customerId: r.customerId,
        rentalId: r.id,
        fileName: `Predavaci_protokol_${r.variableSymbol}.pdf`,
        fileUrl: `/uploads/protocols/protokol_${r.variableSymbol}.pdf`,
        fileSizeBytes: 185000 + i * 8000,
        mimeType: 'application/pdf',
        documentType: 'handover_protocol',
        description: `Předávací protokol zařízení ke smlouvě NS-${r.variableSymbol}/2026`,
      },
    ]);
  }

  console.log('✅ ÚSPĚCH: Seedování databáze bylo úspěšně dokončeno!');
  console.log(`   - Zařízení celkem: ${equipmentData.length} (V pronájmu, Skladem, Servis, Archiv)`);
  console.log(`   - Zákazníků: ${customersData.length}`);
  console.log(`   - Pronájmů: ${rentalsData.length}`);
  console.log(`   - Nespárovaných položek v inboxu: ${unmatchedTransactions.length}`);
  console.log(`   - Administrátor: admin@admin.cz / admin123`);
  console.log(`   - Zvláštní dlužník: Filip Vondráček (8 měsíců po 5 000 Kč = 40 000 Kč celkový dluh)`);
  console.log(`   - V termínu: Stavby Novák s.r.o. (2 200 Kč k 15. 9., 0 Kč minulý dluh)`);
  console.log(`   - 1 měsíc zpoždění: Kavárna Slavia s.r.o. (1 500 Kč po splatnosti)`);
}

seed()
  .catch((err) => {
    console.error('❌ Chyba při seedování databáze:', err);
    process.exit(1);
  })
  .finally(() => {
    process.exit(0);
  });
