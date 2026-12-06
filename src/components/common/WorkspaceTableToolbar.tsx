import { Search, X } from 'lucide-react';
import { useRef, type ReactNode } from 'react';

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
          <span className="section-count-pill">{count}</span>
        </div>
        <button type="button" className="workspace-filter-reset" disabled={!onReset} style={onReset ? undefined : { visibility: 'hidden' }} onClick={onReset}>Zrušit filtry</button>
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
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="workspace-table-search">
      <Search aria-hidden="true" />
      <input ref={inputRef} id={id} type="text" role="searchbox" inputMode="search" aria-label={label} placeholder={placeholder} data-no-dirty value={value} onChange={event => onChange(event.target.value)} />
      {value && <button type="button" aria-label="Vymazat hledání" onClick={() => { onChange(''); inputRef.current?.focus(); }}><X aria-hidden="true" /></button>}
    </div>
  );
}
