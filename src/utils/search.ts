export const normalizeSearch = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLocaleLowerCase('cs-CZ');

export const matchesSearch = (query: string, ...values: Array<string | number | null | undefined>): boolean => {
  const q = normalizeSearch(query);
  const compact = q.replace(/\s+/g, '');
  return values.some(value => {
    const text = normalizeSearch(String(value ?? ''));
    return text.includes(q) || text.replace(/\s+/g, '').includes(compact);
  });
};
