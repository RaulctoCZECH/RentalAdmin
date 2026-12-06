import { useCallback, useState } from 'react';
import type { SortDirection } from '../components/common/SortableHeader';

export interface TableSort<K extends string> {
  key: K;
  direction: SortDirection;
}

export type SortValue = string | number | null | undefined;

/** Řazení hlavních tabulek: 1. klik vzestupně, 2. klik sestupně, 3. klik zpět na výchozí pořadí. */
export function useTableSort<K extends string>(initial: TableSort<K> | null = null) {
  const [sort, setSort] = useState<TableSort<K> | null>(initial);
  const initialKey = initial?.key;
  const initialDirection = initial?.direction;

  const toggle = useCallback((key: K) => {
    setSort((current) => {
      if (!current || current.key !== key) return { key, direction: 'asc' };
      if (current.direction === 'asc') return { key, direction: 'desc' };
      if (initialKey !== undefined && initialDirection !== undefined) {
        if (current.key === initialKey && current.direction === initialDirection) {
          return { key, direction: initialDirection === 'desc' ? 'asc' : 'desc' };
        }
        return { key: initialKey, direction: initialDirection };
      }
      return null;
    });
  }, [initialDirection, initialKey]);

  return { sort, toggle };
}

const collator = new Intl.Collator('cs', { sensitivity: 'accent', numeric: true });

const isEmpty = (value: SortValue) =>
  value === null || value === undefined || value === '' || (typeof value === 'number' && Number.isNaN(value));

/** Vrací nové pole seřazené podle zvoleného sloupce; bez aktivního řazení vrací původní pořadí. Prázdné hodnoty jsou vždy na konci. */
export function sortRows<T, K extends string>(
  rows: T[],
  sort: TableSort<K> | null,
  accessors: Record<K, (row: T) => SortValue>,
): T[] {
  if (!sort) return rows;
  const accessor = accessors[sort.key];
  if (!accessor) return rows;
  const factor = sort.direction === 'asc' ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, value: accessor(row) }))
    .sort((a, b) => {
      const aEmpty = isEmpty(a.value);
      const bEmpty = isEmpty(b.value);
      if (aEmpty || bEmpty) return aEmpty === bEmpty ? a.index - b.index : aEmpty ? 1 : -1;
      const result = typeof a.value === 'number' && typeof b.value === 'number'
        ? a.value - b.value
        : collator.compare(String(a.value), String(b.value));
      return result !== 0 ? result * factor : a.index - b.index;
    })
    .map((entry) => entry.row);
}
