import type { CellObject, Feature } from 'write-excel-file/browser';

export type BrowserFileContent = File | Blob | ArrayBuffer;

export const CURRENCY_EXCEL_FORMAT = '#,##0 "Kč"';
export const DATE_EXCEL_FORMAT = 'dd.mm.yyyy';
export const INTEGER_EXCEL_FORMAT = '#,##0';
export const TEXT_EXCEL_FORMAT = '@';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export const HEADER_STYLE: Omit<CellObject, 'value' | 'type'> = {
  fontWeight: 'bold',
  textColor: '#0F172A',
  backgroundColor: '#DCE6F1',
  bottomBorderStyle: 'thin',
  bottomBorderColor: '#64748B',
  alignVertical: 'center',
  wrap: true,
  height: 28,
};

export const TOTAL_STYLE: Omit<CellObject, 'value' | 'type'> = {
  fontWeight: 'bold',
  textColor: '#0F172A',
  backgroundColor: '#F1F5F9',
  topBorderStyle: 'thin',
  topBorderColor: '#94A3B8',
  bottomBorderStyle: 'double',
  bottomBorderColor: '#64748B',
  alignVertical: 'center',
  height: 22,
};

export const SUBTOTAL_STYLE: Omit<CellObject, 'value' | 'type'> = {
  fontWeight: 'bold',
  textColor: '#0F172A',
  backgroundColor: '#F8FAFC',
  topBorderStyle: 'thin',
  topBorderColor: '#CBD5E1',
  bottomBorderStyle: 'thin',
  bottomBorderColor: '#CBD5E1',
  alignVertical: 'center',
  height: 21,
};

export const SUMMARY_ROW_STYLE: Omit<CellObject, 'value' | 'type'> = {
  textColor: '#0F172A',
  backgroundColor: '#FFFFFF',
  bottomBorderStyle: 'hair',
  bottomBorderColor: '#E2E8F0',
  alignVertical: 'center',
  height: 20,
};

export const SUMMARY_MUTED_STYLE: Omit<CellObject, 'value' | 'type'> = {
  fontStyle: 'italic',
  textColor: '#475569',
  backgroundColor: '#F8FAFC',
  bottomBorderStyle: 'thin',
  bottomBorderColor: '#CBD5E1',
  alignVertical: 'center',
  height: 20,
};

export const META_LABEL_STYLE: Omit<CellObject, 'value' | 'type'> = {
  fontWeight: 'bold',
  textColor: '#334155',
  align: 'left',
  alignVertical: 'center',
};

export function parseIsoDateToUtc(isoDate?: string | null): Date | null {
  if (!isoDate) return null;
  const match = ISO_DATE_RE.exec(isoDate.slice(0, 10));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date;
}

export function isFormulaPrefixedText(value: string): boolean {
  return FORMULA_PREFIX_RE.test(value);
}

/** Text cell that forces `@` format whenever a value starts with an Excel formula trigger (`=`, `+`, `-`, `@`, tab, CR). */
export function textCell(value: string, extra?: Partial<CellObject>): CellObject | null {
  if (!value) return null;
  return {
    type: String,
    value,
    align: 'left',
    alignVertical: 'center',
    ...(FORMULA_PREFIX_RE.test(value) ? { format: TEXT_EXCEL_FORMAT } : {}),
    ...extra,
  };
}

/** Explicit `@` text cell for identifiers that must never be parsed as numbers/formulas (phones, VS, receipt numbers, codes, S/N). */
export function explicitTextCell(value: string, extra?: Partial<CellObject>): CellObject | null {
  if (!value) return null;
  return {
    type: String,
    value,
    format: TEXT_EXCEL_FORMAT,
    align: 'left',
    alignVertical: 'center',
    ...extra,
  };
}

export function currencyCell(value: number, extra?: Partial<CellObject>): CellObject {
  return { type: Number, value, format: CURRENCY_EXCEL_FORMAT, align: 'right', alignVertical: 'center', ...extra };
}

export function integerCell(value: number, extra?: Partial<CellObject>): CellObject {
  return { type: Number, value, format: INTEGER_EXCEL_FORMAT, align: 'right', alignVertical: 'center', ...extra };
}

export function dateCell(isoDate?: string | null, extra?: Partial<CellObject>): CellObject | null {
  const date = parseIsoDateToUtc(isoDate);
  if (!date) return null;
  return { type: Date, value: date, format: DATE_EXCEL_FORMAT, align: 'center', alignVertical: 'center', ...extra };
}

export function headerCell(label: string, align: 'left' | 'center' | 'right' = 'left'): CellObject {
  return { ...HEADER_STYLE, type: String, value: label, align };
}

export function totalLabelCell(label: string): CellObject {
  return { ...TOTAL_STYLE, type: String, value: label, align: 'left' };
}

export function totalBlankCell(): CellObject {
  return { ...TOTAL_STYLE };
}

export function totalCurrencyCell(value: number): CellObject {
  return { ...TOTAL_STYLE, type: Number, value, format: CURRENCY_EXCEL_FORMAT, align: 'right' };
}

export function formattedMoneyWidth(value: number): number {
  return `${Math.round(Math.abs(value)).toLocaleString('cs-CZ')} Kč`.length + (value < 0 ? 1 : 0);
}

export function computeColumnWidth(values: readonly string[], minWidth: number, maxWidth: number): number {
  const longest = values.reduce((max, item) => Math.max(max, item.length), 0);
  const estimated = Math.ceil(longest * 1.12) + 4;
  return Math.max(minWidth, Math.min(maxWidth, estimated));
}

export function estimateWrappedLines(text: string, columnWidth: number): number {
  const trimmed = text.trim();
  if (!trimmed) return 1;
  const charsPerLine = Math.max(8, Math.floor((columnWidth - 3) * 0.9));
  let lines = 0;
  for (const paragraph of trimmed.split(/\r?\n/)) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines += 1;
      continue;
    }
    let currentLen = 0;
    let paragraphLines = 1;
    for (const word of words) {
      if (word.length > charsPerLine) {
        if (currentLen > 0) {
          paragraphLines += 1;
          currentLen = 0;
        }
        const extraLines = Math.ceil(word.length / charsPerLine);
        paragraphLines += extraLines - 1;
        currentLen = word.length % charsPerLine || charsPerLine;
        continue;
      }
      const nextLen = currentLen === 0 ? word.length : currentLen + 1 + word.length;
      if (nextLen > charsPerLine) {
        paragraphLines += 1;
        currentLen = word.length;
      } else {
        currentLen = nextLen;
      }
    }
    lines += paragraphLines;
  }
  return Math.max(1, lines);
}

export function computeWrappedRowHeight(
  entries: readonly { text: string; width: number }[],
  minHeight = 20,
  lineHeight = 15,
): number {
  let maxLines = 1;
  for (const entry of entries) {
    if (!entry.text) continue;
    const lines = estimateWrappedLines(entry.text, entry.width);
    if (lines > maxLines) maxLines = lines;
  }
  return maxLines <= 1 ? minHeight : Math.max(minHeight, maxLines * lineHeight + 6);
}

export function createWorkbookXmlEnhancementFeature<FileContent>(
  autoFilterRanges: readonly (string | undefined)[],
): Feature<FileContent> {
  return {
    files: {
      transform: {
        'xl/worksheets/sheet{id}.xml': {
          transform(xml, _sheetOptions, { sheetIndex }) {
            let next = xml;
            // Normalize vertical-only freeze panes to ECMA-376 standard activePane="bottomLeft".
            next = next.replace(
              /(<pane\b[^>]*\bxSplit="0"[^>]*)\bactivePane="bottomRight"/,
              '$1activePane="bottomLeft"',
            );
            const range = autoFilterRanges[sheetIndex];
            if (range && !next.includes('<autoFilter')) {
              next = next.replace('</sheetData>', `</sheetData><autoFilter ref="${range}"/>`);
            }
            return next;
          },
        },
      },
    },
  };
}
