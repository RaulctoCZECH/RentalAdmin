import { wholeCrownCents } from '../shared/money.js';
import { aboCounterAccount } from '../shared/accounts.js';

export interface GpcTransaction {
  /** Datum zaúčtování ve formátu YYYY-MM-DD. */
  date: string;
  /** Kladná příchozí částka v Kč. */
  amount: number;
  counterAccount: string;
  /** Název protistrany z krátkého pole 075, pokud transakce používá 076. */
  counterAccountName: string | null;
  /** Variabilní symbol bez počátečních nul. */
  vs: string;
  /** Zpráva pro příjemce z 076, případně zkrácený fallback z 075. */
  message: string | null;
  /** Kompletní zdrojový záznam transakce (075 a jeho navazující 076). */
  rawLine: string;
}

export class GpcParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GpcParseError';
  }
}

const RECORD_075_SHORT_TEXT_START = 97;
const RECORD_075_SHORT_TEXT_LENGTH = 20;
const RECORD_075_SHORT_TEXT_END = RECORD_075_SHORT_TEXT_START + RECORD_075_SHORT_TEXT_LENGTH;

function parseAboDate(rawDate: string, lineNumber: number): string {
  if (!/^\d{6}$/.test(rawDate)) {
    throw new GpcParseError(`Řádek ${lineNumber}: datum na pozicích 92–97 nemá formát DDMMYY.`);
  }

  const day = Number(rawDate.slice(0, 2));
  const month = Number(rawDate.slice(2, 4));
  const shortYear = Number(rawDate.slice(4, 6));
  const year = shortYear >= 70 ? 1900 + shortYear : 2000 + shortYear;
  const candidate = new Date(Date.UTC(year, month - 1, day));

  if (
    candidate.getUTCFullYear() !== year
    || candidate.getUTCMonth() !== month - 1
    || candidate.getUTCDate() !== day
  ) {
    throw new GpcParseError(`Řádek ${lineNumber}: datum „${rawDate}“ není platné.`);
  }

  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Odstraní formátovací mezery a počáteční nuly z ABO variabilního symbolu. */
export function normalizeVariableSymbol(value: string): string {
  return value.trim().replace(/^0+/, '');
}

function normalizeMessage(value: string): string | null {
  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized.length > 0 ? normalized : null;
}

/**
 * Vrátí textovou oblast z doplňkového záznamu 076. Čtyři navazující bloky
 * po 35 znacích spojujeme přímo: zachová se tak pokračování slova na hranici
 * plného bloku, zatímco výplňové mezery následně sjednotí normalizeMessage.
 */
export function extractMessageFrom076(line: string): string | null {
  const fields: string[] = [];
  // Index 19 je poslední znak identifikační oblasti / čísla účtu.
  // Text začíná až na indexu 20.
  const messageStart = 20;
  const fieldLength = 35;
  const fieldCount = 4;

  for (let fieldIndex = 0; fieldIndex < fieldCount; fieldIndex += 1) {
    const start = messageStart + fieldIndex * fieldLength;
    fields.push(line.slice(start, start + fieldLength));
  }

  return normalizeMessage(fields.join(''));
}

function read075(rawLine: string, lineNumber: number) {
  if (rawLine.length < 97) {
    throw new GpcParseError(
      `Řádek ${lineNumber}: záznam 075 je příliš krátký (${rawLine.length} znaků, očekáváno alespoň 97).`,
    );
  }

  const movementType = rawLine.slice(60, 61);
  if (!['1', '2', '4', '5'].includes(movementType)) {
    throw new GpcParseError(`Řádek ${lineNumber}: neznámý typ pohybu „${movementType}“.`);
  }

  const amountInHellersRaw = rawLine.slice(48, 60);
  if (!/^\d{12}$/.test(amountInHellersRaw)) {
    throw new GpcParseError(`Řádek ${lineNumber}: částka na pozicích 49–60 není číselná.`);
  }

  const sourceAmount = BigInt(amountInHellersRaw);
  const date = parseAboDate(rawLine.slice(91, 97), lineNumber);
  return { movementType, sourceAmount, date };
}

function parseIncoming(rawLine: string, date: string, roundedAmount: bigint): GpcTransaction {
  // Přesně 20 znaků: indexy 97–116. Index 117 už patří dalšímu poli.
  const shortText = rawLine
    .slice(RECORD_075_SHORT_TEXT_START, RECORD_075_SHORT_TEXT_END)
    .trim();

  return {
    date,
    amount: Number(roundedAmount / 100n),
    counterAccount: aboCounterAccount(rawLine.slice(19, 35), rawLine.slice(71,81)),
    counterAccountName: null,
    vs: normalizeVariableSymbol(rawLine.slice(61, 71)),
    message: normalizeMessage(shortText),
    rawLine,
  };
}

/**
 * Sekvenčně parsuje příchozí transakce (typ pohybu 2) ze záznamů 075 a
 * přiřadí jim bezprostředně navazující doplňkové záznamy 076.
 */
export function parseGpcStatement(content: string) {
  if (typeof content !== 'string' || content.trim().length === 0) {
    throw new GpcParseError('Soubor je prázdný.');
  }

  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);
  const payments: Array<GpcTransaction & { sourceAmountHellers: number; roundingDeltaHellers: number }> = [];
  const ignoredRecords: Array<{ line: number; reason: string; sourceAmountHellers: number; rawLine: string }> = [];
  let sourceIncoming = 0n;
  let roundedIncoming = 0n;
  let transactionRecordCount = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const rawLine075 = lines[index].replace(/\u001a$/, '');
    if (!rawLine075.startsWith('075')) continue;

    transactionRecordCount += 1;
    const lineNumber = index + 1;
    const { movementType, sourceAmount, date } = read075(rawLine075, lineNumber);
    const rounded = wholeCrownCents(sourceAmount);
    const incoming = movementType === '2';
    if (incoming && (sourceAmount === 0n || rounded > 999_999_999_999n)) throw new GpcParseError(`Řádek ${lineNumber}: příchozí částka je mimo povolený rozsah.`);
    const transaction = incoming && rounded > 0n ? parseIncoming(rawLine075, date, rounded) : null;
    const sourceLines = [rawLine075];
    const fullMessageParts: string[] = [];
    let hasContinuation = false;

    while (index + 1 < lines.length && /^(076|078|079)/.test(lines[index + 1])) {
      index += 1;
      hasContinuation = true;
      const rawLine076 = lines[index].replace(/\u001a$/, '');
      sourceLines.push(rawLine076);
      const messagePart = extractMessageFrom076(rawLine076);
      if (messagePart) fullMessageParts.push(messagePart);
    }

    // I 076 s prázdnou textovou oblastí má přednost před fallbackem z 075.
    if (incoming) {
      sourceIncoming += sourceAmount;
      roundedIncoming += rounded;
    }
    if (transaction) {
      if (hasContinuation) {
        // Je-li plná zpráva v 076, krátké pole 075 reprezentuje název účtu.
        transaction.counterAccountName = transaction.message;
        transaction.message = normalizeMessage(fullMessageParts.join(' '));
      }
      transaction.rawLine = sourceLines.join('\n');
      payments.push({ ...transaction, sourceAmountHellers: Number(sourceAmount), roundingDeltaHellers: Number(rounded - sourceAmount) });
    } else {
      const reason = incoming ? 'Příjem zaokrouhlený na nulu' : movementType === '1' ? 'Odchozí pohyb' : 'Storno bankovního pohybu';
      ignoredRecords.push({ line: lineNumber, reason, sourceAmountHellers: Number(sourceAmount), rawLine: rawLine075 });
    }
  }

  if (transactionRecordCount === 0) {
    throw new GpcParseError('Soubor neobsahuje žádný záznam typu 075.');
  }

  return {
    payments,
    totalRecords: transactionRecordCount,
    ignoredRecords,
    sourceIncomingHellers: Number(sourceIncoming),
    roundedIncomingHellers: Number(roundedIncoming),
    roundingDeltaHellers: Number(roundedIncoming - sourceIncoming),
  };
}

export function parseGpc(content: string): GpcTransaction[] {
  return parseGpcStatement(content).payments.map(({ sourceAmountHellers: _source, roundingDeltaHellers: _rounding, ...payment }) => payment);
}
