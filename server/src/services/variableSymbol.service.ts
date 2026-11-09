import { and, eq, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { customers, rentals } from '../db/schema.js';
import { PaymentError } from './payment.service.js';

type DbOrTx = Pick<typeof db, 'select'>;

/** Variabilní symbol musí být 1–10 číslic (formát bankovního VS). */
export const VARIABLE_SYMBOL_PATTERN = /^(?!0+$)\d{1,10}$/;

export function normalizeVariableSymbolValue(value: string): string {
  return value.trim().replace(/^0+(?=\d)/, '');
}

export function assertVariableSymbolFormat(value: string): void {
  if (!VARIABLE_SYMBOL_PATTERN.test(value.trim())) {
    throw new PaymentError('Variabilní symbol musí obsahovat 1 až 10 číslic a nesmí být nulový.', 400);
  }
}

/**
 * Variabilní symbol identifikuje plátce při párování bankovních plateb. Jeden VS smí používat
 * jen jeden zákazník (více jeho pronájmů může sdílet stejný VS).
 */
export async function assertVariableSymbolAvailable(executor: DbOrTx, variableSymbol: string, ownerCustomerId?: string): Promise<void> {
  const normalized = normalizeVariableSymbolValue(variableSymbol);
  const otherCustomers = await executor
    .select({ id: customers.id })
    .from(customers)
    .where(and(
      sql`ltrim(coalesce(${customers.variableSymbol}, ''), '0') = ${normalized}`,
      ownerCustomerId ? ne(customers.id, ownerCustomerId) : undefined,
    ))
    .limit(1);
  const otherRentals = otherCustomers.length > 0 ? [] : await executor
    .select({ customerId: rentals.customerId })
    .from(rentals)
    .where(and(
      eq(rentals.status, 'active'),
      sql`ltrim(coalesce(${rentals.variableSymbol}, ''), '0') = ${normalized}`,
      ownerCustomerId ? ne(rentals.customerId, ownerCustomerId) : undefined,
    ))
    .limit(1);
  if (otherCustomers.length > 0 || otherRentals.length > 0) {
    throw new PaymentError(`Variabilní symbol ${variableSymbol.trim()} již používá jiný zákazník.`, 409);
  }
}
