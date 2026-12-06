import { sql } from 'drizzle-orm';
import { documents, rentals } from '../db/schema.js';
import { hasPermission, type Access } from './access.service.js';
import type { Permission } from '../shared/access.js';
import { classifyDocumentUrl } from '../shared/documentStorage.js';

function hideFields<T extends object>(row: T, access: Access | undefined, fields: Partial<Record<Permission, string[]>>): T {
  const result = { ...row } as Record<string, unknown>;
  for (const [permission, keys] of Object.entries(fields)) {
    if (hasPermission(access, permission as Permission)) continue;
    for (const key of keys) {
      if (Object.hasOwn(result, key)) result[key] = null;
    }
  }
  return result as T;
}

export function presentRental<T extends object>(row: T, access: Access | undefined) {
  return hideFields(row, access, {
    'customers.read': ['customerId', 'customerName', 'customerIco', 'variableSymbol', 'customer_id', 'customer_name'],
    'devices.read': ['equipmentId', 'equipmentName', 'equipmentType', 'equipmentInternalCode', 'device_id'],
    'schedules.read': ['total_paid'],
  });
}

export function presentEquipment<T extends object>(row: T, access: Access | undefined) {
  return hideFields(row, access, { 'customers.read': ['soldToCustomerId'] });
}

export function presentSchedule<T extends object>(row: T, access: Access | undefined) {
  return hideFields(row, access, {
    'customers.read': ['customerId', 'variableSymbol'],
    'rentals.read': ['rentalId'],
    'devices.read': ['deviceId', 'deviceName', 'deviceCode', 'saleEquipmentId'],
  });
}

export function presentAllocation<T extends object>(row: T, access: Access | undefined) {
  return hideFields(row, access, {
    'rentals.read': ['rentalId'],
    'devices.read': ['deviceId'],
  });
}

export function presentReceipt(snapshot: unknown, access: Access | undefined) {
  if (!snapshot || typeof snapshot !== 'object') return null;
  if (access?.roleId === 'admin') return snapshot;
  const receipt = snapshot as Record<string, unknown>;
  const items = Array.isArray(receipt.items) && hasPermission(access, 'schedules.read')
    ? receipt.items.map(item => hideFields(item, access, {
      'devices.read': ['deviceName', 'deviceCode'],
      'customers.read': ['vs'],
    }))
    : undefined;
  return {
    ...hideFields(receipt, access, { 'customers.read': ['payerName', 'payerIc', 'payerAddress'] }),
    items,
  };
}

export function documentReadScope(access: Access | undefined) {
  if (access?.roleId === 'admin') return undefined;
  const canReadCustomers = hasPermission(access, 'customers.read');
  const canReadRentals = hasPermission(access, 'rentals.read');
  if (canReadCustomers && canReadRentals) return undefined;
  if (!canReadCustomers && !canReadRentals) return sql`false`;
  if (canReadCustomers) {
    return sql`${documents.rentalId} IS NULL`;
  }
  return sql`${documents.documentType} <> 'identity_document' AND EXISTS (SELECT 1 FROM ${rentals} WHERE ${rentals.id} = ${documents.rentalId}
    AND ${rentals.customerId} = ${documents.customerId})`;
}

export function presentDocument<T extends { id: string; fileUrl: string }>(doc: T, access: Access | undefined) {
  if (access?.roleId === 'admin') return doc;
  return {
    ...hideFields(doc, access, { 'customers.read': ['customerId'], 'rentals.read': ['rentalId'] }),
    fileUrl: classifyDocumentUrl(doc.fileUrl).kind === 'external_url' ? doc.fileUrl : `/api/documents/${doc.id}/content`,
  };
}

export function presentRentalCreation<T extends {
  rental: object;
  schedules: object[];
  documents: { id: string; fileUrl: string }[];
}>(result: T, access: Access | undefined) {
  return {
    ...result,
    rental: presentRental(result.rental, access),
    schedules: hasPermission(access, 'schedules.read') ? result.schedules.map(row => presentSchedule(row, access)) : [],
    documents: result.documents.map(row => presentDocument(row, access)),
  };
}
