import React from 'react';
import { statusDots, statusPresentation, statusTones } from '../../utils/statusPresentation';

interface StatusBadgeProps {
  type: 'schedule' | 'device' | 'transaction' | 'customer';
  status: string;
  size?: 'sm' | 'md';
  period?: string;
  dueDate?: string;
  isPrepaid?: boolean;
  scheduledAmount?: number;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ type, status, period, dueDate, isPrepaid, scheduledAmount }) => {
  if (type === 'schedule' && status !== 'cancelled') {
    const today = new Date().toLocaleDateString('en-CA');
    if (scheduledAmount === 0) status = 'waived';
    else if (!['paid', 'prepaid'].includes(status) && dueDate) {
      if (dueDate.slice(0, 10) < today) status = 'overdue';
      else if (status === 'overdue') status = 'unpaid';
    }
    if (status === 'paid' && (isPrepaid || (period && period !== 'ODKUP' && period > today.slice(0, 7)))) status = 'prepaid';
  }
  const { label, tone } = statusPresentation[type][status] || { label: status, tone: 'gray' as const };
  return <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border px-2.5 py-0.5 text-xs ${statusTones[tone]}`}>
    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDots[tone]}`} aria-hidden="true" />
    <span>{label}</span>
  </span>;
};
