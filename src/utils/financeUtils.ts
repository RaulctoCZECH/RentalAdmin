import { todayInPrague } from '../../server/src/shared/dates';
import type { PaymentSchedule, ScheduleStatus } from '../types';

export const getScheduleAccountingPeriod = (schedule: PaymentSchedule): string =>
  schedule.period === 'ODKUP' ? schedule.dueDate.slice(0, 7) : schedule.period;

const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export const getCurrentBillingPeriod = (): string => todayInPrague().slice(0, 7);

/** Nejzazší období, na které se smí předepisovat a přijímat platba (aktuální měsíc + 1). */
export const getMaxBillingPeriod = (): string => {
  const [year, month] = todayInPrague().split('-').map(Number);
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7);
};

export const isBeyondBillingHorizon = (schedule: Pick<PaymentSchedule, 'period'>): boolean =>
  PERIOD_PATTERN.test(schedule.period) && schedule.period > getMaxBillingPeriod();

/** Do dluhu patří jen neuhrazené předpisy po splatnosti nebo z aktuálního (či dřívějšího) měsíce, nikdy budoucí období. */
export const isCurrentDebtSchedule = (s: PaymentSchedule): boolean =>
  isPayableSchedule(s) &&
  (s.dueDate < todayInPrague() || getScheduleAccountingPeriod(s) <= getCurrentBillingPeriod());

export const formatScheduleLabel = (schedule: PaymentSchedule, formatPeriod: (period: string) => string): string => {
  const period = formatPeriod(schedule.period);
  if (schedule.period === 'ODKUP') return period;
  if (schedule.note?.includes('poměrná část') || schedule.note?.includes('Poměrná část k')) {
    return `${period} (Poměrná část nájmu)`;
  }
  if (schedule.note?.includes('Závěrečné vyúčtování')) {
    return `${period} (Závěrečné vyúčtování)`;
  }
  return period;
};

export const getScheduleEffectiveStatus = (s: Pick<PaymentSchedule, 'period' | 'status' | 'remainingAmount' | 'paidAmount' | 'scheduledAmount' | 'isPrepaid' | 'dueDate'>, today = todayInPrague()): ScheduleStatus => {
  if (s.status === 'cancelled') return 'cancelled';
  if (s.remainingAmount <= 0 || s.paidAmount >= s.scheduledAmount) {
    return s.isPrepaid || s.status === 'prepaid' ? 'prepaid' : 'paid';
  }
  const isOverdue = s.dueDate < today;

  if (s.paidAmount > 0) {
    return isOverdue ? 'overdue' : 'partially_paid';
  }

  return isOverdue ? 'overdue' : 'unpaid';
};

export const calculateCustomerDebt = (
  customerId: string,
  schedules: PaymentSchedule[],
  requestedPeriod: string
) => {
  // Budoucí období se nikdy nezapočítává do dluhu.
  const currentPeriod = getCurrentBillingPeriod();
  const selectedPeriod = requestedPeriod > currentPeriod ? currentPeriod : requestedPeriod;
  const customerSchedules = schedules.filter((s) => s.customerId === customerId && isPayableSchedule(s));
  const today = todayInPrague();
  
  let currentDebtAmount = 0;
  let pastDebtAmount = 0;
  let totalDebtAmount = 0;
  let overdueDebtAmount = 0;
  let inTermDebtAmount = 0;
  let pastOverdueCount = 0;
  let earliestPastDebtPeriod: string | null = null;
  let currentDueDate: string | null = null;
  let hasCurrentOverdue = false;

  const currentUnpaid: PaymentSchedule[] = [];

  customerSchedules.forEach((s) => {
    const effStatus = getScheduleEffectiveStatus(s);
    const accountingPeriod = getScheduleAccountingPeriod(s);
    const isCurrent = accountingPeriod === selectedPeriod;
    const isPastOverdue = accountingPeriod < selectedPeriod && (effStatus === 'overdue' || s.remainingAmount > 0);
    
    if (isCurrent || isPastOverdue) {
      if (accountingPeriod === selectedPeriod) {
        if (s.remainingAmount > 0) {
          currentDebtAmount += s.remainingAmount;
          currentUnpaid.push(s);
          if (s.dueDate < today || effStatus === 'overdue') {
            overdueDebtAmount += s.remainingAmount;
          } else {
            inTermDebtAmount += s.remainingAmount;
          }
        }
      } else if (accountingPeriod < selectedPeriod) {
        if (s.remainingAmount > 0) {
          pastDebtAmount += s.remainingAmount;
          overdueDebtAmount += s.remainingAmount;
          pastOverdueCount += 1;
          if (!earliestPastDebtPeriod || accountingPeriod < earliestPastDebtPeriod) {
            earliestPastDebtPeriod = accountingPeriod;
          }
        }
      }

      if (s.remainingAmount > 0) {
        totalDebtAmount += s.remainingAmount;
      }
    }
  });

  if (currentUnpaid.length > 0) {
    currentUnpaid.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    currentDueDate = currentUnpaid[0].dueDate;
    hasCurrentOverdue = currentUnpaid.some((s) => s.dueDate < today);
  }

  let overallStatus: 'paid' | 'unpaid' | 'overdue' = 'paid';
  let badgeType: 'past_overdue' | 'current_overdue' | 'in_term' | 'paid' = 'paid';

  if (pastDebtAmount > 0) {
    overallStatus = 'overdue';
    badgeType = 'past_overdue';
  } else if (hasCurrentOverdue) {
    overallStatus = 'overdue';
    badgeType = 'current_overdue';
  } else if (currentDebtAmount > 0) {
    overallStatus = 'unpaid';
    badgeType = 'in_term';
  } else {
    overallStatus = 'paid';
    badgeType = 'paid';
  }

  let oldestDebtPeriod: string | null = null;
  if (pastDebtAmount > 0) {
    oldestDebtPeriod = earliestPastDebtPeriod;
  } else if (hasCurrentOverdue) {
    oldestDebtPeriod = selectedPeriod;
  }

  return {
    totalDebtAmount,
    overdueDebtAmount,
    inTermDebtAmount,
    pastDebtAmount,
    currentDebtAmount,
    pastOverdueCount,
    overallStatus,
    badgeType,
    currentDueDate,
    oldestDebtPeriod,
  };
};

/** A cancelled or waived prescription can never receive a payment. */
export const isPayableSchedule = (s: Pick<PaymentSchedule, 'status' | 'remainingAmount' | 'scheduledAmount'>): boolean =>
  s.status !== 'cancelled' && s.status !== 'paid' && s.status !== 'prepaid' && s.scheduledAmount > 0 && s.remainingAmount > 0;

export const isActuallyPaidSchedule = (s: PaymentSchedule): boolean =>
  s.status !== 'cancelled' && s.scheduledAmount > 0 && s.paidAmount > 0 && s.remainingAmount <= 0;
