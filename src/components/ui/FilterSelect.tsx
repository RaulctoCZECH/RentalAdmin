import { ChevronDown } from 'lucide-react';
import type { SelectHTMLAttributes } from 'react';

export function FilterSelect({ className = '', children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={`filter-select ${className}`.trim()}>
      <select {...props}>{children}</select>
      <ChevronDown aria-hidden="true" />
    </span>
  );
}
