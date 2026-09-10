import type { PaymentSchedule, ScheduleStatus } from '../types';

export const getScheduleEffectiveStatus = (s: PaymentSchedule): ScheduleStatus => {
  if (s.remainingAmount <= 0 || s.paidAmount >= s.scheduledAmount) {
    return s.isPrepaid || s.status === 'prepaid' ? 'prepaid' : 'paid';
  }
  const today = new Date().toLocaleDateString('en-CA');
  const isOverdue = s.dueDate < today;

  if (s.paidAmount > 0) {
    return isOverdue ? 'overdue' : 'partially_paid';
  }

  return isOverdue ? 'overdue' : 'unpaid';
};

export const calculateCustomerDebt = (
  customerId: string,
  schedules: PaymentSchedule[],
  selectedPeriod: string
) => {
  const customerSchedules = schedules.filter((s) => s.customerId === customerId);
  const today = new Date().toLocaleDateString('en-CA');
  
  let currentDebtAmount = 0;
  let pastDebtAmount = 0;
  let totalDebtAmount = 0;
  let pastOverdueCount = 0;
  let earliestPastDebtPeriod: string | null = null;
  let currentDueDate: string | null = null;
  let hasCurrentOverdue = false;

  const currentUnpaid: PaymentSchedule[] = [];

  customerSchedules.forEach((s) => {
    const effStatus = getScheduleEffectiveStatus(s);
    const isCurrent = s.period === selectedPeriod;
    const isPastOverdue = s.period < selectedPeriod && (effStatus === 'overdue' || s.remainingAmount > 0);
    
    if (isCurrent || isPastOverdue) {
      if (s.period === selectedPeriod) {
        if (s.remainingAmount > 0) {
          currentDebtAmount += s.remainingAmount;
          currentUnpaid.push(s);
        }
      } else if (s.period < selectedPeriod) {
        if (s.remainingAmount > 0) {
          pastDebtAmount += s.remainingAmount;
          pastOverdueCount += 1;
          if (!earliestPastDebtPeriod || s.period < earliestPastDebtPeriod) {
            earliestPastDebtPeriod = s.period;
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
    pastDebtAmount,
    currentDebtAmount,
    pastOverdueCount,
    overallStatus,
    badgeType,
    currentDueDate,
    oldestDebtPeriod,
  };
};
