import React from 'react';
import { ScheduleStatus, DeviceStatus, BankTransactionStatus } from '../../types';

interface StatusBadgeProps {
  type: 'schedule' | 'device' | 'transaction' | 'customer';
  status: ScheduleStatus | DeviceStatus | BankTransactionStatus | string;
  size?: 'sm' | 'md';
  period?: string;
  dueDate?: string;
  isPrepaid?: boolean;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ type, status, size = 'sm', period, dueDate, isPrepaid }) => {
  const sizeClasses = size === 'sm' ? 'px-2.5 py-0.5 text-xs' : 'px-2.5 py-0.5 text-xs';

  if (type === 'schedule') {
    if (period === 'ODKUP') {
      const label = status === 'paid' ? 'Zaplaceno' : status === 'partially_paid' ? 'Částečně uhrazeno' : status === 'cancelled' ? 'Stornováno' : status === 'overdue' ? 'Po splatnosti' : 'Čeká na platbu';
      return (
        <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-purple-200 bg-purple-50 text-purple-700 ${sizeClasses}`}>
          <span className="w-1.5 h-1.5 rounded-full bg-purple-500 shrink-0" />
          <span>{label}</span>
        </span>
      );
    }
    const today = new Date().toLocaleDateString('en-CA');
    const currentMonth = today.slice(0, 7);
    const isFuturePeriod = isPrepaid || (period && period > currentMonth) || status === 'prepaid';
    switch (status) {
      case 'prepaid':
        return (
          <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
            <span>Předplaceno</span>
          </span>
        );
      case 'cancelled':
        return (
          <span className={`inline-flex items-center gap-1.5 font-semibold rounded-full border border-slate-300 bg-white text-slate-600 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0"></span>
            <span>Odpis / Storno</span>
          </span>
        );
      case 'paid':
        return (
          <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
            <span>{isFuturePeriod ? 'Předplaceno' : 'Zaplaceno'}</span>
          </span>
        );
      case 'partially_paid':
        return (
          <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-amber-200 bg-amber-50 text-amber-700 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"></span>
            <span>Částečně</span>
          </span>
        );
      case 'unpaid':
      case 'pending':
        return (
          <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-slate-200 bg-slate-100 text-slate-700 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0"></span>
            <span>Čeká na úhradu</span>
          </span>
        );
      case 'future':
        return (
          <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-slate-200 bg-slate-50 text-slate-600 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0"></span>
            <span>Budoucí období</span>
          </span>
        );
      case 'overdue':
        if (dueDate && dueDate >= today) {
          return (
            <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-slate-200 bg-slate-100 text-slate-700 ${sizeClasses}`}>
              <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0"></span>
              <span>Čeká na úhradu</span>
            </span>
          );
        }
        return (
          <span className={`inline-flex items-center gap-1.5 font-semibold rounded-full border border-rose-200 bg-rose-50 text-rose-700 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0"></span>
            <span>Po splatnosti</span>
          </span>
        );
      default:
        return <span className={`inline-flex font-medium rounded-full border border-slate-200 bg-slate-100 text-slate-700 ${sizeClasses}`}>{status}</span>;
    }
  }

  if (type === 'device') {
    switch (status) {
      case 'rented':
      case 'in_rental':
      case 'Aktivní':
      case 'V pronájmu':
        return (
          <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
            <span>V pronájmu</span>
          </span>
        );
      case 'available':
      case 'in_stock':
      case 'Skladem':
        return (
          <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-blue-200 bg-blue-50 text-blue-700 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0"></span>
            <span>Skladem</span>
          </span>
        );
      case 'archived':
      case 'Ukončené':
      case 'Vyřazeno':
        return (
          <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-slate-300 bg-slate-100 text-slate-500 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0"></span>
            <span>Vyřazeno</span>
          </span>
        );
      case 'sold':
        return (
          <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-purple-200 bg-purple-50 text-purple-700 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-purple-500 shrink-0"></span>
            <span>Prodáno</span>
          </span>
        );
      case 'V servisu':
      case 'Pozastavené':
      case 'maintenance':
        return (
          <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-amber-200 bg-amber-50 text-amber-700 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"></span>
            <span>V servisu</span>
          </span>
        );
      default:
        return <span className={`inline-flex font-medium rounded-full border border-slate-200 bg-slate-100 text-slate-700 ${sizeClasses}`}>{status}</span>;
    }
  }

  if (type === 'transaction') {
    switch (status) {
      case 'paired':
      case 'matched':
        return (
          <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
            <span>Spárováno</span>
          </span>
        );
      case 'partially_allocated':
        return (
          <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-amber-200 bg-amber-50 text-amber-700 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"></span>
            <span>Částečně</span>
          </span>
        );
      case 'requires_confirmation':
        return (
          <span className={`inline-flex items-center gap-1.5 font-semibold rounded-full border border-amber-200 bg-amber-50 text-amber-700 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"></span>
            <span>K potvrzení</span>
          </span>
        );
      case 'cancelled':
        return (
          <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-slate-300 bg-slate-100 text-slate-600 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-slate-500 shrink-0"></span>
            <span>Stornováno</span>
          </span>
        );
      case 'unassigned':
        return (
          <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-rose-200 bg-rose-50 text-rose-700 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0"></span>
            <span>Nepřiřazeno</span>
          </span>
        );
      default:
        return <span className={`inline-flex font-medium rounded-full border border-slate-200 bg-slate-100 text-slate-700 ${sizeClasses}`}>{status}</span>;
    }
  }

  if (type === 'customer') {
    switch (status) {
      case 'active':
      case 'Aktivní':
        return (
          <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
            <span>Aktivní</span>
          </span>
        );
      case 'paused':
      case 'Pozastaveno':
        return (
          <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-amber-200 bg-amber-50 text-amber-700 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"></span>
            <span>Pozastaveno</span>
          </span>
        );
      case 'inactive':
      case 'Neaktivní':
      case 'Ukončeno':
        return (
          <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-slate-200 bg-slate-100 text-slate-600 ${sizeClasses}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0"></span>
            <span>Neaktivní</span>
          </span>
        );
      default:
        return <span className={`inline-flex font-medium rounded-full border border-slate-200 bg-slate-100 text-slate-700 ${sizeClasses}`}>{status}</span>;
    }
  }

  return <span className={`inline-flex font-medium rounded-full border border-slate-200 bg-slate-100 text-slate-700 ${sizeClasses}`}>{status}</span>;
};
