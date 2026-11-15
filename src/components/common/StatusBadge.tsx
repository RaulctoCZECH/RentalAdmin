import { CheckCircle2, CircleAlert, Clock3, MinusCircle } from 'lucide-react';
import React from 'react';
import { statusPresentation, statusTextTones, statusTones } from '../../utils/statusPresentation';

interface StatusBadgeProps {
  type: 'schedule' | 'device' | 'transaction' | 'customer';
  status: string;
  size?: 'sm' | 'md';
  period?: string;
  dueDate?: string;
  isPrepaid?: boolean;
  scheduledAmount?: number;
  appearance?: 'badge' | 'chip' | 'text';
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ type, status, size = 'sm', period, dueDate, isPrepaid, scheduledAmount, appearance = 'badge' }) => {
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
  if (appearance === 'text') {
    return <span className={`whitespace-nowrap ${statusTextTones[tone]}`}>{label}</span>;
  }
  if (appearance === 'chip') {
    return <span className={`status-chip inline-flex items-center font-semibold rounded-md border whitespace-nowrap px-2 py-0.5 text-xs ${statusTones[tone]}`}>{label}</span>;
  }
  const Icon = { green: CheckCircle2, red: CircleAlert, amber: Clock3, gray: MinusCircle }[tone];
  const sizeClass = size === 'md' ? 'px-2.5 py-1 text-xs' : 'px-2 py-0.5 text-xs';
  return <span className={`inline-flex items-center gap-1.5 font-semibold rounded-md border whitespace-nowrap ${sizeClass} ${statusTones[tone]}`}>
    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
    <span>{label}</span>
  </span>;
};
