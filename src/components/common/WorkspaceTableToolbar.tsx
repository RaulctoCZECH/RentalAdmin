import { Search } from 'lucide-react';
import type { ReactNode } from 'react';

export function WorkspaceTableToolbar({ title, count, onReset, children }: {
  title: string;
  count: number;
  onReset?: () => void;
  children: ReactNode;
}) {
  return (
    <header className="section-toolbar workspace-table-toolbar">
      <div className="section-toolbar-row">
        <div className="section-toolbar-title">
          <h3>{title}</h3>
          <span className="section-count-pill">Celkem {count}</span>
        </div>
        {onReset && <button type="button" className="workspace-filter-reset" onClick={onReset}>Zrušit filtry</button>}
      </div>
      <div className="workspace-table-filters" role="group" aria-label="Filtry tabulky">{children}</div>
    </header>
  );
}

export function WorkspaceTableSearch({ id, label, placeholder, value, onChange }: {
  id?: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="workspace-table-search">
      <Search aria-hidden="true" />
      <input id={id} type="search" aria-label={label} placeholder={placeholder} data-no-dirty value={value} onChange={event => onChange(event.target.value)} />
    </div>
  );
}
