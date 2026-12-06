import type { BankTransaction, Device, PaymentAllocation, PaymentSchedule } from '../types';
import type { SortDirection } from '../components/common/SortableHeader';

export type CustomerPaymentEvent =
  | { kind: 'payment'; id: string; date: string; amount: number; deviceId: string; allocation: PaymentAllocation }
  | { kind: 'writeoff'; id: string; date: string; amount: number; deviceId: string; schedule: PaymentSchedule; reason?: string; adjustmentKind?: 'discount' | 'writeoff' };

/** Write-offs belong in the timeline, but are never fabricated cash receipts. */
export function customerPaymentHistory(
  allocations: PaymentAllocation[], schedules: PaymentSchedule[], devices: Device[],
  customerId: string, method: 'all' | 'cash' | 'bank', deviceId: string,
  sort: { key: 'date' | 'amount' | 'device'; direction: SortDirection },
  transactions: BankTransaction[] = [],
): CustomerPaymentEvent[] {
  const ownerOf = (a: PaymentAllocation) => a.customerId || schedules.find(s => s.id === a.paymentScheduleId)?.customerId;
  const resolvedAllocationDeviceId = (a: PaymentAllocation) =>
    a.deviceId || schedules.find(s => s.id === a.paymentScheduleId)?.deviceId || '';
  const filterLegacyAllocation = (a: PaymentAllocation) => {
    if (a.cancelledAt || a.amount <= 0) return false;
    if (ownerOf(a) !== customerId) return false;
    if (deviceId !== 'all' && resolvedAllocationDeviceId(a) !== deviceId) return false;
    if (method !== 'all') {
      const cash = a.paymentType === 'cash';
      if ((method === 'cash') !== cash) return false;
    }
    return true;
  };
  const events: CustomerPaymentEvent[] = allocations
    .filter(filterLegacyAllocation)
    .map(allocation => ({
      kind: 'payment', id: allocation.id, date: allocation.allocatedAt, amount: allocation.amount,
      deviceId: resolvedAllocationDeviceId(allocation), allocation,
    }));
  if (transactions.length) {
    const known = new Set(transactions.map(tx => tx.id));
    const legacy = events.filter(e => e.kind === 'payment' && !known.has(e.allocation.bankTransactionId));
    events.length = 0;
    events.push(...legacy);
    for (const tx of transactions) {
      const linked = [...new Map([...allocations.filter(a => a.bankTransactionId === tx.id), ...(tx.allocations || [])].map(a => [a.id, a])).values()];
      const activeLinked = linked.filter(a => !a.cancelledAt && a.amount > 0);
      if ((tx.status === 'unassigned' || tx.status === 'requires_confirmation') && activeLinked.length === 0 && (tx.creditAmount ?? 0) <= 0) {
        continue;
      }
      if (tx.customerId !== customerId && !linked.some(a => ownerOf(a) === customerId)) continue;
      const cash = tx.paymentType === 'cash';
      if (method !== 'all' && (method === 'cash') !== cash) continue;
      const matching = linked.filter(a => ownerOf(a) === customerId && (deviceId === 'all' || resolvedAllocationDeviceId(a) === deviceId));
      if (deviceId !== 'all' && !matching.length && tx.deviceId !== deviceId) continue;
      const first = matching[0] || linked.find(a => ownerOf(a) === customerId);
      const resolvedDeviceId = first ? resolvedAllocationDeviceId(first) || tx.deviceId || '' : tx.deviceId || '';
      const ownShare = linked.filter(a => ownerOf(a) === customerId).reduce((sum, a) => sum + (a.originalAmount ?? a.amount), 0);
      const otherShare = linked.filter(a => ownerOf(a) && ownerOf(a) !== customerId).reduce((sum, a) => sum + (a.originalAmount ?? a.amount), 0);
      const amount = tx.customerId === customerId || (!tx.customerId && otherShare === 0) ? Math.max(0, tx.amount - otherShare) : ownShare;
      const allocation: PaymentAllocation = { ...first, id: `transaction-${tx.id}`, bankTransactionId: tx.id, paymentScheduleId: first?.paymentScheduleId || '', customerId, deviceId: resolvedDeviceId, amount, allocatedAt: tx.date, paymentType: tx.paymentType, receiptNumber: tx.receiptNumber || first?.receiptNumber };
      events.push({ kind: 'payment', id: allocation.id, date: tx.date, amount, deviceId: resolvedDeviceId, allocation });
    }
  }
  if (method === 'all') for (const schedule of schedules) {
    if (schedule.customerId !== customerId || (deviceId !== 'all' && deviceId !== schedule.deviceId)) continue;
    if (schedule.status === 'cancelled' && schedule.writeOff && schedule.writeOff.amount > 0) events.push({ kind: 'writeoff', id: `writeoff-${schedule.id}`, date: schedule.writeOff.occurredAt, amount: schedule.writeOff.amount, deviceId: schedule.deviceId, schedule, reason: schedule.writeOff.reason, adjustmentKind: 'writeoff' });
    for (const adjustment of schedule.adjustments ?? []) events.push({ kind: 'writeoff', id: `adjustment-${adjustment.id}`, date: adjustment.occurredAt, amount: adjustment.amount, deviceId: schedule.deviceId, schedule, reason: adjustment.reason, adjustmentKind: adjustment.kind });
  }
  const sign = sort.direction === 'asc' ? 1 : -1;
  return events.sort((a, b) => {
    if (sort.key === 'amount') return sign * (a.amount - b.amount || a.date.localeCompare(b.date));
    if (sort.key === 'device') {
      const name = (event: CustomerPaymentEvent) => devices.find(d => d.id === event.deviceId)?.name || '';
      return sign * (name(a).localeCompare(name(b), 'cs') || a.date.localeCompare(b.date));
    }
    return sign * (a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  });
}
