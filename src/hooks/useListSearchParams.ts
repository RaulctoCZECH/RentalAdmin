import { useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { TableSort } from './useTableSort';

export function useListSearchParams<K extends string>(sortKeys: readonly K[], enabled: boolean) {
  const [params, setParams] = useSearchParams();
  const paramsKey = params.toString();
  const latestRef = useRef(new URLSearchParams(params));
  const syncedKeyRef = useRef(paramsKey);
  if (syncedKeyRef.current !== paramsKey) {
    syncedKeyRef.current = paramsKey;
    latestRef.current = new URLSearchParams(params);
  }
  const update = (values: Record<string, string>, resetPage = true) => {
    if (!enabled) return;
    const next = new URLSearchParams(latestRef.current);
    if (resetPage) next.delete('page');
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    latestRef.current = next;
    setParams(next, { replace: true });
  };

  const get = (key: string) => enabled ? params.get(key) || '' : '';
  const choice = <T extends string>(key: string, options: readonly T[], fallback: T): T =>
    options.find(option => option === get(key)) ?? fallback;
  const sortKey = sortKeys.find(key => key === get('sort'));
  const sort: TableSort<K> | null = sortKey ? { key: sortKey, direction: get('direction') === 'desc' ? 'desc' : 'asc' } : null;
  const toggleSort = (key: K) => {
    const currentDirection = sort?.key === key ? sort.direction : null;
    update({ sort: currentDirection === 'desc' ? '' : key, direction: currentDirection === 'asc' ? 'desc' : '' });
  };
  const page = Number(get('page'));
  return {
    get, choice, update, sort, toggleSort,
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    setPage: (value: number) => update({ page: value > 1 ? String(value) : '' }, false),
  };
}
