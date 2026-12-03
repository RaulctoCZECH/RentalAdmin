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
  const events: CustomerPaymentEvent[] = allocations.map(allocation => ({
    kind: 'payment', id: allocation.id, date: allocation.allocatedAt, amount: allocation.amount,
    deviceId: allocation.deviceId || schedules.find(s => s.id === allocation.paymentScheduleId)?.deviceId || '', allocation,
  }));
  if (transactions.length) {
    const known = new Set(transactions.map(tx => tx.id));
    const legacy = events.filter(e => e.kind === 'payment' && !known.has(e.allocation.bankTransactionId));
    events.length = 0;
    events.push(...legacy);
    for (const tx of transactions) {
      const linked = [...new Map([...allocations.filter(a => a.bankTransactionId === tx.id), ...(tx.allocations || [])].map(a => [a.id, a])).values()];
      if (tx.customerId !== customerId && !linked.some(a => a.customerId === customerId || schedules.find(s => s.id === a.paymentScheduleId)?.customerId === customerId)) continue;
      const cash = tx.paymentType === 'cash';
      if (method !== 'all' && (method === 'cash') !== cash) continue;
      const ownerOf = (a: PaymentAllocation) => a.customerId || schedules.find(s => s.id === a.paymentScheduleId)?.customerId;
      const matching = linked.filter(a => ownerOf(a) === customerId && (deviceId === 'all' || (a.deviceId || schedules.find(s => s.id === a.paymentScheduleId)?.deviceId) === deviceId));
      if (deviceId !== 'all' && !matching.length) continue;
      const first = matching[0];
      const ownShare = linked.filter(a => ownerOf(a) === customerId).reduce((sum, a) => sum + (a.originalAmount ?? a.amount), 0);
      const otherShare = linked.filter(a => ownerOf(a) && ownerOf(a) !== customerId).reduce((sum, a) => sum + (a.originalAmount ?? a.amount), 0);
      const amount = deviceId !== 'all'
        ? matching.reduce((sum, allocation) => sum + (allocation.originalAmount ?? allocation.amount), 0)
        : tx.customerId === customerId || (!tx.customerId && otherShare === 0) ? Math.max(0, tx.amount - otherShare) : ownShare;
      const allocation: PaymentAllocation = { ...first, id: `transaction-${tx.id}`, bankTransactionId: tx.id, paymentScheduleId: first?.paymentScheduleId || '', customerId, deviceId: first?.deviceId || tx.deviceId || '', amount, allocatedAt: tx.date, paymentType: tx.paymentType, receiptNumber: tx.receiptNumber || first?.receiptNumber };
      events.push({ kind: 'payment', id: allocation.id, date: tx.date, amount, deviceId: allocation.deviceId, allocation });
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
