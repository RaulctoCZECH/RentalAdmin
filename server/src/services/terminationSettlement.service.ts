/** Závěrečné nájemné se předepisuje v celých korunách. */
export function calculateTerminationRent(
  monthlyPrice: number,
  quantity: number,
  mode: 'end_of_month' | 'prorated' | 'none',
  returnedDate: Date,
): number {
  if (mode === 'none') return 0;
  const fullAmount = monthlyPrice * quantity;
  if (mode === 'end_of_month') return Math.round(fullAmount);
  const daysInMonth = new Date(Date.UTC(returnedDate.getUTCFullYear(), returnedDate.getUTCMonth() + 1, 0)).getUTCDate();
  return Math.round(fullAmount * returnedDate.getUTCDate() / daysInMonth);
}
