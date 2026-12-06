import { cents } from '../shared/money.js';
import { calculateRentalBilling } from '../shared/rentalBillingPreview.js';
import type { FirstMonthMode } from '../shared/rentalBillingPreview.js';
import { todayInPrague } from '../shared/dates.js';

export type { FirstMonthMode } from '../shared/rentalBillingPreview.js';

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
  status: 'overdue' | 'unpaid' | 'paid';
  isPrepaid: boolean;
}

export function generateBillingSchedule(params: BillingScheduleParams): BillingPeriodRow[] {
  const today = todayInPrague();
  const throughDate = params.throughDate ?? today;
  const { periods } = calculateRentalBilling(params, throughDate);
  if (params.startDate > throughDate) return [];

  return periods.map(({ period, periodMonth, periodYear, periodStartDate, periodEndDate, dueDate, scheduledAmount }) => ({
    rentalId: params.rentalId,
    customerId: params.customerId,
    variableSymbol: params.variableSymbol ?? null,
    period, periodMonth, periodYear, periodStartDate, periodEndDate, dueDate, scheduledAmount,
    paidAmount: '0.00',
    remainingAmount: scheduledAmount,
    status: cents(scheduledAmount) <= 0n ? 'paid' : dueDate < today ? 'overdue' : 'unpaid',
    isPrepaid: false,
  }));
}
