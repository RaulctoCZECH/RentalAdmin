import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export type SortDirection = 'asc' | 'desc';

interface SortableHeaderProps {
  label: string;
  active: boolean;
  direction: SortDirection;
  onClick: () => void;
  align?: 'left' | 'right';
  className?: string;
  paddingClassName?: string;
}

export const SortableHeader: React.FC<SortableHeaderProps> = ({ label, active, direction, onClick, align = 'left', className = '', paddingClassName = 'py-2 px-3' }) => (
  <th scope="col" aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'} className={`${paddingClassName} ${align === 'right' ? 'text-right' : ''} ${className}`}>
    <button type="button" onClick={onClick} className={`inline-flex items-center gap-1.5 hover:text-blue-700 focus-visible:outline-2 focus-visible:outline-blue-500 rounded-sm ${align === 'right' ? 'ml-auto' : ''}`} title={`Řadit podle: ${label}`}>
      <span>{label}</span>
      {active ? direction === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-600" /> : <ArrowDown className="w-3 h-3 text-blue-600" /> : <ArrowUpDown className="w-3 h-3 text-slate-400" />}
    </button>
  </th>
);
