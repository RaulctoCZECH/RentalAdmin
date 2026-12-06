import { Archive, CheckCircle2, CircleAlert, Clock3, MinusCircle } from 'lucide-react';
import { todayInPrague } from '../../../server/src/shared/dates';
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
    const today = todayInPrague();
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
    return (
      <span title={label} className={`ui-status-pill status-chip rounded-md border ${statusTones[tone]}`}>
        <span className="truncate">{label}</span>
      </span>
    );
  }
  const Icon = type === 'customer' && (status === 'archived' || status === 'Archivovaný')
    ? Archive
    : { green: CheckCircle2, red: CircleAlert, amber: Clock3, gray: MinusCircle }[tone];
  return (
    <span title={label} className={`ui-status-pill rounded-md border ${size === 'md' ? 'ui-status-pill--md' : ''} ${statusTones[tone]}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{label}</span>
    </span>
  );
};
