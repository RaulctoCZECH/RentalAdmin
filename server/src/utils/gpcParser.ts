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
    throw new GpcParseError(`Nahraný soubor nemá platný formát GPC výpisu (neplatné datum na řádku ${lineNumber}).`);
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
    throw new GpcParseError(`Nahraný soubor nemá platný formát GPC výpisu (neplatné datum na řádku ${lineNumber}).`);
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

function parse075(rawLine: string, lineNumber: number): GpcTransaction | null {
  if (rawLine.length < 97) {
    throw new GpcParseError(
      `Nahraný soubor nemá platný formát GPC výpisu (neúplný řádek ${lineNumber}).`,
    );
  }

  const movementType = rawLine.slice(60, 61);
  if (movementType === '1') return null;
  if (movementType !== '2') {
    throw new GpcParseError(`Nahraný soubor nemá platný formát GPC výpisu (neplatný typ pohybu na řádku ${lineNumber}).`);
  }

  const amountInHellersRaw = rawLine.slice(48, 60);
  if (!/^\d{12}$/.test(amountInHellersRaw)) {
    throw new GpcParseError(`Nahraný soubor nemá platný formát GPC výpisu (neplatná částka na řádku ${lineNumber}).`);
  }

  const amountInHellers = Number(amountInHellersRaw);
  if (!Number.isSafeInteger(amountInHellers) || amountInHellers <= 0) {
    throw new GpcParseError(`Nahraný soubor nemá platný formát GPC výpisu (neplatná příchozí částka na řádku ${lineNumber}).`);
  }

  // Přesně 20 znaků: indexy 97–116. Index 117 už patří dalšímu poli.
  const shortText = rawLine
    .slice(RECORD_075_SHORT_TEXT_START, RECORD_075_SHORT_TEXT_END)
    .trim();

  return {
    date: parseAboDate(rawLine.slice(91, 97), lineNumber),
    amount: Math.floor((amountInHellers + 50) / 100),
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
export const normalizeGpcLines = (content: string): string[] =>
  content.replace(/^\uFEFF/, '').split(/\r?\n/).map(line => line.replace(/\u001a+$/, ''));

export function parseGpc(content: string): GpcTransaction[] {
  const lines = typeof content === 'string' ? normalizeGpcLines(content) : [];
  if (!lines.some(line => line.trim())) {
    throw new GpcParseError('Nahraný soubor je prázdný.');
  }

  const transactions: GpcTransaction[] = [];
  let transactionRecordCount = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const rawLine075 = lines[index];
    if (!rawLine075.startsWith('075')) continue;

    transactionRecordCount += 1;
    const lineNumber = index + 1;
    const transaction = parse075(rawLine075, lineNumber);
    const sourceLines = [rawLine075];
    const fullMessageParts: string[] = [];
    let hasContinuation = false;

    while (index + 1 < lines.length && lines[index + 1].startsWith('076')) {
      index += 1;
      hasContinuation = true;
      const rawLine076 = lines[index];
      sourceLines.push(rawLine076);
      const messagePart = extractMessageFrom076(rawLine076);
      if (messagePart) fullMessageParts.push(messagePart);
    }

    // I 076 s prázdnou textovou oblastí má přednost před fallbackem z 075.
    if (transaction && transaction.amount > 0) {
      if (hasContinuation) {
        // Je-li plná zpráva v 076, krátké pole 075 reprezentuje název účtu.
        transaction.counterAccountName = transaction.message;
        transaction.message = normalizeMessage(fullMessageParts.join(' '));
      }
      transaction.rawLine = sourceLines.join('\n');
      transactions.push(transaction);
    }
  }

  if (transactionRecordCount === 0) {
    throw new GpcParseError(lines.some(line => line.startsWith('074'))
      ? 'GPC výpis neobsahuje žádné pohyby.'
      : 'Nahraný soubor nemá platný formát GPC výpisu.');
  }

  return transactions;
}
