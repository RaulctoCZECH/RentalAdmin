import type { TableSort } from '../../hooks/useTableSort';

export function MobileTableSort<K extends string>({ label, columns, sort, onSort }: {
  label: string;
  columns: readonly (readonly [K, string])[];
  sort: TableSort<K>;
  onSort: (key: K) => void;
}) {
  return (
    <div className="list-mobile-sort" role="group" aria-label={label}>
      <span>Řadit:</span>
      {columns.map(([key, title]) => (
        <button type="button" key={key} aria-pressed={sort.key === key} onClick={() => onSort(key)}>
          {title}
          {sort.key === key && (
            <span aria-label={sort.direction === 'asc' ? 'vzestupně' : 'sestupně'}>{sort.direction === 'asc' ? '↑' : '↓'}</span>
          )}
        </button>
      ))}
    </div>
  );
}
