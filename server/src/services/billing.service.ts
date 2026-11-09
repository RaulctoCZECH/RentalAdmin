import { cents, decimal, prorate } from '../shared/money.js';
import { dateOnlySchema } from '../shared/contracts.js';
import { todayInPrague } from '../shared/dates.js';
/**
 * billing.service.ts
 *
 * Plně otypovaná utilita pro generování platebních plánů (payment schedules)
 * při vytvoření nového pronájmu. Deterministicky vypočítá všechny minulé i
 * aktuální platební periody od startDate do dnešního dne (včetně).
 *
 * Klíčové vlastnosti:
 *  - Správné ošetření přechodu měsíců a roků
 *  - Volitelný režim prvního měsíce: poměrná část (pro-rata), plný měsíc nebo zdarma
 *  - Datum splatnosti (dueDate) prvního předpisu NIKDY nesmí předcházet startDate
 *  - Automatické přiřazení statusu 'overdue' nebo 'unpaid' podle dueDate vs. NOW()
 *  - Čistý výstup kompatibilní s Drizzle ORM insert interface (paymentSchedules.$inferInsert)
 */

// ---------------------------------------------------------------------------
// Typy
// ---------------------------------------------------------------------------

/**
 * Způsob účtování prvního (neúplného) měsíce.
 *
 *  'prorated' – poměrná část (dny od startDate do konce měsíce / celkový počet dní)
 *  'full'     – plná měsíční částka bez ohledu na den zahájení
 *  'free'     – první měsíc se nepředepíše; fakturace začíná až prvním celým měsícem
 */
export type FirstMonthMode = 'prorated' | 'full' | 'free';

export interface BillingScheduleParams {
  rentalId: string;
  customerId: string;
  startDate: string;          // 'YYYY-MM-DD' – datum zahájení pronájmu
  monthlyPrice: string;       // desetinné číslo jako string, např. '4500.00'
  billingDayInMonth: number;  // 1–28 – den splatnosti v rámci každého měsíce
  variableSymbol?: string;
  endDate?: string;           // 'YYYY-MM-DD' – pokud je nastaven, generujeme jen do tohoto data
  /**
   * Způsob účtování prvního (neúplného) měsíce.
   * Výchozí hodnota: 'prorated' (zachování původního chování).
   */
  firstMonthMode?: FirstMonthMode;
  throughDate?: string;
}

export interface BillingPeriodRow {
  rentalId: string;
  customerId: string;
  period: string;            // 'YYYY-MM'
  periodMonth: number;       // 1–12
  periodYear: number;        // plný rok
  variableSymbol: string | null;
  periodStartDate: string;   // 'YYYY-MM-DD'
  periodEndDate: string;     // 'YYYY-MM-DD' (vždy poslední den daného měsíce nebo endDate)
  dueDate: string;           // 'YYYY-MM-DD' – VŽDY >= startDate pro první předpis
  scheduledAmount: string;   // desetinné číslo jako string
  paidAmount: string;        // vždy '0.00' při generování
  remainingAmount: string;   // == scheduledAmount
  status: 'overdue' | 'unpaid';
  isPrepaid: boolean;
}

// ---------------------------------------------------------------------------
// Pomocné funkce
// ---------------------------------------------------------------------------

/**
 * Vrátí počet dnů v daném měsíci a roce.
 * Využívá fakt, že new Date(year, month, 0) vrátí poslední den předchozího
 * měsíce – tj. new Date(Date.UTC(year, month, 0)).getUTCDate() = počet dnů v měsíci.
 */
function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Naformátuje číslo jako datumový řetězec 'YYYY-MM-DD'.
 */
function toIsoDate(year: number, month: number, day: number): string {
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

/**
 * Parsuje datumový řetězec 'YYYY-MM-DD' a vrátí { year, month, day }.
 * Záměrně nepoužívá `new Date()`, aby se předešlo problémům s časovými
 * pásmy (UTC midnight vs. local midnight).
 */
function parseIsoDate(dateStr: string): { year: number; month: number; day: number } {
  dateOnlySchema.parse(dateStr);
  const parts = dateStr.split('-');
  if (parts.length !== 3) {
    throw new Error(`Invalid ISO date string: "${dateStr}"`);
  }
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  const day = parseInt(parts[2], 10);
  if (isNaN(year) || isNaN(month) || isNaN(day)) {
    throw new Error(`Non-numeric parts in ISO date: "${dateStr}"`);
  }
  return { year, month, day };
}

/**
 * Porovnání dvou datumových řetězců 'YYYY-MM-DD'.
 * Vrátí záporné číslo, 0 nebo kladné číslo (similar to compareTo).
 */
function compareDateStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Vypočítá poměrnou část nájmu pro první (neúplný) měsíc.
 *
 * Logika: počet dní od startDay do konce měsíce / celkový počet dní v měsíci.
 * Výsledek se zaokrouhlí jednou na celé Kč, od poloviny nahoru.
 *
 * @param startDay - den zahájení (1–31)
 * @param totalDays - celkový počet dní v daném měsíci
 * @param fullMonthAmount - plná měsíční cena v Kč
 */
// ---------------------------------------------------------------------------
// Hlavní funkce
// ---------------------------------------------------------------------------

/**
 * Vygeneruje pole platebních period připravených k přímému vložení do DB.
 *
 * Algoritmus:
 * 1. Rozloží startDate na { startYear, startMonth, startDay }.
 * 2. Zjistí horní mez: buď endDate, nebo aktuální datum (today) – co nastane dříve.
 * 3. Iteruje po měsících od startMonth/startYear do horní meze.
 * 4. Pro každou periodu:
 *    a. Vypočítá periodStartDate a periodEndDate.
 *    b. Vypočítá dueDate (billingDayInMonth, oříznutý na poslední den měsíce).
 *    c. Porovná dueDate s today → status 'overdue' nebo 'unpaid'.
 *    d. U prvního měsíce – pokud startDay > 1 – aplikuje pro-rata.
 */
export function generateBillingSchedule(params: BillingScheduleParams): BillingPeriodRow[] {
  const {
    rentalId,
    customerId,
    startDate,
    monthlyPrice,
    billingDayInMonth,
    variableSymbol,
    endDate,
    firstMonthMode = 'prorated',
  } = params;

  const fullMonthAmount = cents(monthlyPrice);
  if (fullMonthAmount < 0n || fullMonthAmount % 100n !== 0n) throw new Error('Nájemné musí být v celých korunách.');
  if (endDate && (dateOnlySchema.parse(endDate) < startDate)) throw new Error('Invalid rental interval');
  if (!Number.isInteger(billingDayInMonth) || billingDayInMonth < 1 || billingDayInMonth > 28) throw new Error('Invalid billing day');

  const effectiveBillingDay = Math.min(Math.max(1, Math.floor(billingDayInMonth)), 28);

  const { year: startYear, month: startMonth, day: startDay } = parseIsoDate(startDate);

  // Účetní den je stejný v klientovi i na serveru bez ohledu na jeho časové pásmo.
  const todayStr = todayInPrague();

  // Horní mez: aktuální datum (dnes) nebo endDate – co nastane dříve
  let upperBoundStr = params.throughDate ? dateOnlySchema.parse(params.throughDate) : todayStr;
  if (endDate && endDate.trim() !== '') {
    if (compareDateStr(endDate, upperBoundStr) < 0) {
      upperBoundStr = endDate;
    }
  }

  const { year: upperYear, month: upperMonth } = parseIsoDate(upperBoundStr);

  const rows: BillingPeriodRow[] = [];

  let curYear = startYear;
  let curMonth = startMonth;

  while (
    curYear < upperYear ||
    (curYear === upperYear && curMonth <= upperMonth)
  ) {
    const isFirstPeriod = curYear === startYear && curMonth === startMonth;

    const totalDaysInMonth = daysInMonth(curYear, curMonth);

    // Začátek periody: pro první měsíc startDay, jinak 1. den měsíce
    const periodStartDay = isFirstPeriod ? startDay : 1;
    const periodStartDateStr = toIsoDate(curYear, curMonth, periodStartDay);

    // Konec periody: poslední den tohoto měsíce (nebo endDate pokud je v tomto měsíci)
    let periodEndDay = totalDaysInMonth;
    if (endDate && endDate.trim() !== '') {
      const { year: eYear, month: eMonth, day: eDay } = parseIsoDate(endDate);
      if (eYear === curYear && eMonth === curMonth) {
        periodEndDay = Math.min(eDay, totalDaysInMonth);
      }
    }
    const periodEndDateStr = toIsoDate(curYear, curMonth, periodEndDay);

    // ---------------------------------------------------------------------------
    // Datum splatnosti
    // ---------------------------------------------------------------------------
    // Standardní splatnost: billingDayInMonth oříznutý na max dní v měsíci.
    const effectiveDueDay = Math.min(effectiveBillingDay, totalDaysInMonth);
    let dueDateStr = toIsoDate(curYear, curMonth, effectiveDueDay);

    // OPRAVA: Pro první předpis dueDate NESMÍ předcházet startDate.
    // Pokud by splatnost připadla dřív, než pronájem začal, posuneme ji
    // na startDate (zákazník nemůže platit za něco, co ještě nedostal).
    if (isFirstPeriod && compareDateStr(dueDateStr, startDate) < 0) {
      dueDateStr = startDate;
    }

    // Status: pokud dueDate < today → overdue, jinak unpaid
    const status: 'overdue' | 'unpaid' = compareDateStr(dueDateStr, todayStr) < 0
      ? 'overdue'
      : 'unpaid';

    // ---------------------------------------------------------------------------
    // Výpočet částky pro první měsíc podle firstMonthMode
    // ---------------------------------------------------------------------------
    let amount: bigint;

    if (isFirstPeriod && startDay > 1) {
      // Pronájem nezačíná 1. dnem – aplikujeme zvolený režim
      switch (firstMonthMode) {
        case 'full':
          // Plná měsíční částka
          amount = fullMonthAmount;
          break;
        case 'free':
          // První (neúplný) měsíc zdarma – přeskočíme celou periodu
          // a pokračujeme od 1. dne následujícího měsíce
          curMonth += 1;
          if (curMonth > 12) {
            curMonth = 1;
            curYear += 1;
          }
          continue;
        case 'prorated':
        default:
          // Poměrná část
          amount = prorate(fullMonthAmount, periodEndDay - periodStartDay + 1, totalDaysInMonth * 100) * 100n;
          break;
      }
    } else {
      // Pronájem začíná 1. dnem nebo jde o následující měsíc – vždy plná částka
      amount = fullMonthAmount;
    }

    if (!(isFirstPeriod && firstMonthMode === 'full') && !(isFirstPeriod && startDay > 1) && periodEndDay < totalDaysInMonth) amount = prorate(fullMonthAmount, periodEndDay - periodStartDay + 1, totalDaysInMonth * 100) * 100n;
    const amountStr = decimal(amount);
    const period = `${curYear}-${String(curMonth).padStart(2, '0')}`;

    rows.push({
      rentalId,
      customerId,
      period,
      periodMonth: curMonth,
      periodYear: curYear,
      variableSymbol: variableSymbol ?? null,
      periodStartDate: periodStartDateStr,
      periodEndDate: periodEndDateStr,
      dueDate: dueDateStr,
      scheduledAmount: amountStr,
      paidAmount: '0.00',
      remainingAmount: amountStr,
      status,
      isPrepaid: false,
    });

    // Posun na další měsíc
    curMonth += 1;
    if (curMonth > 12) {
      curMonth = 1;
      curYear += 1;
    }
  }

  return rows;
}
