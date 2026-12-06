import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export type SortDirection = 'asc' | 'desc';

interface SortableHeaderProps {
  label: string;
  active: boolean;
  direction: SortDirection;
  onClick: () => void;
  align?: 'left' | 'right' | 'center';
  className?: string;
  paddingClassName?: string;
}

export const SortableHeader: React.FC<SortableHeaderProps> = ({ label, active, direction, onClick, align = 'left', className = '', paddingClassName = 'py-2 px-3' }) => (
  <th scope="col" aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'} className={`${paddingClassName} ${align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : ''} ${className}`}>
    <button type="button" onClick={onClick} className={`inline-flex items-center gap-1.5 hover:text-primary-ink focus-visible:outline-2 focus-visible:outline-primary rounded-sm ${align === 'right' ? 'ml-auto' : align === 'center' ? 'mx-auto' : ''}`} title={`Řadit podle: ${label}`}>
      <span>{label}</span>
      {active ? direction === 'asc' ? <ArrowUp aria-hidden="true" className="w-3 h-3 text-primary-ink" /> : <ArrowDown aria-hidden="true" className="w-3 h-3 text-primary-ink" /> : <ArrowUpDown aria-hidden="true" className="w-3 h-3 text-muted" />}
    </button>
  </th>
);
