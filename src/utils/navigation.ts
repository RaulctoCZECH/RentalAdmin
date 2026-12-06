import type { Permission } from '../../server/src/shared/access';

export function getDefaultRoute(can: (permission: Permission) => boolean): string {
  if (can('overview')) return '/dashboard';
  if (can('schedules.read')) return '/dashboard/schedules';
  if (can('devices.read')) return '/devices';
  if (can('customers.read')) return '/customers';
  if (can('payments.read')) return '/payments';
  if (can('gpc.preview')) return '/import';
  return '/settings';
}
