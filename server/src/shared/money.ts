/** Money crosses API/DB boundaries as decimal strings; arithmetic uses integer cents. */
export type MoneyInput = string | number;
export function cents(value: MoneyInput): bigint {
  const text = String(value).trim();
  if (!/^-?\d{1,10}(\.\d{1,2})?$/.test(text)) throw new Error('Částka musí mít nejvýše dvě desetinná místa.');
  const negative = text.startsWith('-');
  const [whole, fraction = ''] = text.replace(/^-/, '').split('.');
  const result = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  return negative ? -result : result;
}
export function decimal(value: bigint): string {
  const absolute = value < 0n ? -value : value;
  return `${value < 0n ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}
export function money(value: MoneyInput): string { return decimal(cents(value)); }
/** Round once to whole crowns, half away from zero; keep integer-cent arithmetic internally. */
export function wholeCrownCents(value: bigint): bigint { return prorate(value, 1, 100) * 100n; }
export function wholeMoney(value: MoneyInput): string { return decimal(wholeCrownCents(cents(value))); }
export function prorate(value: bigint, numerator: number, denominator: number): bigint {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator <= 0 || numerator < 0) throw new Error('Neplatný poměr částky.');
  const sign = value < 0n ? -1n : 1n;
  const product = (value < 0n ? -value : value) * BigInt(numerator);
  return sign * ((product * 2n + BigInt(denominator)) / (2n * BigInt(denominator)));
}
export const addMoney = (a: MoneyInput, b: MoneyInput) => decimal(cents(a) + cents(b));
export const subtractMoney = (a: MoneyInput, b: MoneyInput) => decimal(cents(a) - cents(b));
export const multiplyMoney = (a: MoneyInput, quantity: number) => {
  if (!Number.isSafeInteger(quantity) || quantity < 0) throw new Error('Neplatný počet kusů.');
  return decimal(cents(a) * BigInt(quantity));
};
export function formatMoney(value: MoneyInput): string {
  const [whole] = wholeMoney(value).split('.');
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')}\u00a0Kč`;
}

export const maxCents = (a: bigint, b: bigint) => a > b ? a : b;
export const minCents = (a: bigint, b: bigint) => a < b ? a : b;
