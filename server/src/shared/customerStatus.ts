export type CustomerEffectiveStatus = 'active' | 'inactive' | 'archived';

export function resolveCustomerStatus(
  customer: { isArchived?: boolean | null; activeDevicesCount?: number | null; hasCurrentDebt?: boolean },
  activeRentalsCount?: number,
): CustomerEffectiveStatus {
  if (customer.isArchived === true) return 'archived';
  const count = activeRentalsCount !== undefined ? activeRentalsCount : (customer.activeDevicesCount ?? 0);
  return Number(count) > 0 || customer.hasCurrentDebt ? 'active' : 'inactive';
}
