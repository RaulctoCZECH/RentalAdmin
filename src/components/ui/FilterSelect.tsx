import type { SelectHTMLAttributes } from 'react';
import { SelectField } from './SelectField';

export function FilterSelect({ className = '', ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className={`filter-select ${className}`.trim()}>
      <SelectField {...props} />
    </div>
  );
}
