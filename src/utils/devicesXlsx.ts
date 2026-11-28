import type { Options, Row, Sheet, SheetData } from 'write-excel-file/browser';
import type { Customer, Device } from '../types';
import { czechCount, formatDate, getDeviceStatusLabel } from './formatters';
import {
  type BrowserFileContent,
  DATE_EXCEL_FORMAT,
  META_LABEL_STYLE,
  computeColumnWidth,
  computeWrappedRowHeight,
  createWorkbookXmlEnhancementFeature,
  currencyCell,
  dateCell,
  explicitTextCell,
  formattedMoneyWidth,
  headerCell,
  textCell,
  totalBlankCell,
  totalCurrencyCell,
  totalLabelCell,
} from './xlsxCommon';

export type DeviceStockTab = 'all' | 'rented' | 'stock' | 'archived' | 'sold';

export interface DeviceExportRow {
  deviceId: string;
  inventoryCode: string;
  name: string;
  category: string;
  serialNumber: string;
  statusLabel: string;
  currentTenant: string;
  activeRentalStart: string | null;
  plannedRentalEnd: string | null;
  monthlyRent: number | null;
  statusNote: string;
}

export interface DevicesExportModel {
  reportDate: string;
  filterDescription: string;
  rows: DeviceExportRow[];
  totalCount: number;
  totalActiveMonthlyRent: number;
}

export interface BuildDevicesWorkbookInput {
  devices: readonly Device[];
  customers: readonly Customer[];
  reportDate: string;
  stockTab: DeviceStockTab;
  filterCustomer: string;
  filterType: string;
  searchTerm: string;
  canReadCustomers: boolean;
  canReadRentals: boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isRentedDeviceStatus = (device: Pick<Device, 'status'>): boolean =>
  device.status === 'rented' || device.status === 'in_rental' || device.status === 'Aktivní' || device.status === 'V pronájmu';

export const isAvailableDeviceStatus = (device: Pick<Device, 'status'>): boolean =>
  device.status === 'available' || device.status === 'in_stock' || device.status === 'Skladem';

const ARCHIVE_REASON_LABELS: Record<string, string> = {
  scrapped_damage: 'Poškození / vyřazení',
  sold_to_customer: 'Prodáno zákazníkovi',
  lost: 'Ztráta / odcizení',
  other: 'Jiný důvod',
};

function resolveInventoryCode(device: Pick<Device, 'id' | 'code' | 'internalCode'>): string {
  const internal = (device.internalCode || '').trim();
  if (internal) return internal;
  const code = (device.code || '').trim();
  if (!code || code === device.id || UUID_RE.test(code) || code.startsWith('R-')) return '';
  return code;
}

function resolveSoldOrArchivedNote(
  device: Device,
  customers: readonly Customer[],
  canReadCustomers: boolean,
): string {
  if (device.status === 'sold') {
    const buyer = canReadCustomers && device.soldToCustomerId
      ? customers.find((c) => c.id === device.soldToCustomerId)?.name?.trim()
      : '';
    const soldAtText = device.soldAt ? `Prodáno ${formatDate(device.soldAt.slice(0, 10), '')}` : 'Prodáno';
    const priceText = device.soldPrice != null ? `za ${device.soldPrice} Kč` : '';
    const buyerText = buyer ? `kupujícímu ${buyer}` : '';
    return [soldAtText, buyerText, priceText].filter(Boolean).join(' ');
  }
  if (device.status === 'archived') {
    const dateText = device.archivedAt ? `Vyřazeno ${formatDate(device.archivedAt.slice(0, 10), '')}` : 'Vyřazeno';
    const reasonText = device.archiveReason ? (ARCHIVE_REASON_LABELS[device.archiveReason] || device.archiveReason) : '';
    return [dateText, reasonText].filter(Boolean).join(' · ');
  }
  return '';
}

export function deviceExportScopeSlug(stockTab: DeviceStockTab): string {
  switch (stockTab) {
    case 'rented': return 'v_pronajmu';
    case 'stock': return 'skladem';
    case 'sold': return 'prodano';
    case 'archived': return 'archiv';
    default: return 'aktivni';
  }
}

export function buildDevicesExportModel(input: BuildDevicesWorkbookInput): DevicesExportModel {
  const {
    devices,
    customers,
    reportDate,
    stockTab,
    filterCustomer,
    filterType,
    searchTerm,
    canReadCustomers,
    canReadRentals,
  } = input;

  const canReadActiveRentalDetails = canReadRentals && canReadCustomers;
  let totalActiveMonthlyRent = 0;

  const rows: DeviceExportRow[] = devices.map((device) => {
    const isSold = device.status === 'sold';
    const isArchived = device.status === 'archived';
    const rawRented = isRentedDeviceStatus(device);

    const matchedCustomer = canReadActiveRentalDetails && device.customerId
      ? customers.find((customer) => customer.id === device.customerId)
      : undefined;

    // A device is actively rented with tenant details only when it actually has an active rental + customer.
    // When user lacks rentals.read or customers.read, keep status label honest from equipment.status without leaking tenant fields.
    const hasVerifiedActiveTenant = rawRented && Boolean(matchedCustomer);
    const effectiveStatusLabel = isSold
      ? getDeviceStatusLabel('sold')
      : isArchived
        ? getDeviceStatusLabel('archived')
        : rawRented && (hasVerifiedActiveTenant || !canReadActiveRentalDetails)
          ? getDeviceStatusLabel('rented')
          : isAvailableDeviceStatus(device) || rawRented
            ? getDeviceStatusLabel('available')
            : getDeviceStatusLabel(device.status);

    const activeMonthlyRent = hasVerifiedActiveTenant ? (device.monthlyPrice ?? device.monthlyRent ?? 0) : null;
    if (activeMonthlyRent !== null) {
      totalActiveMonthlyRent += activeMonthlyRent;
    }

    return {
      deviceId: device.id,
      inventoryCode: resolveInventoryCode(device),
      name: device.name.trim(),
      category: (device.type || '').trim(),
      serialNumber: (device.serialNumber || '').trim(),
      statusLabel: effectiveStatusLabel,
      currentTenant: hasVerifiedActiveTenant ? matchedCustomer!.name.trim() : '',
      activeRentalStart: hasVerifiedActiveTenant ? ((device.rentStartDate || device.startDate || '').slice(0, 10) || null) : null,
      plannedRentalEnd: hasVerifiedActiveTenant ? ((device.rentEndDate || device.endDate || '').slice(0, 10) || null) : null,
      monthlyRent: activeMonthlyRent,
      statusNote: resolveSoldOrArchivedNote(device, customers, canReadCustomers),
    };
  });

  const tabLabels: Record<DeviceStockTab, string> = {
    all: 'Všechna aktivní',
    rented: 'V pronájmu',
    stock: 'Skladem',
    sold: 'Prodáno',
    archived: 'Archiv',
  };

  const customerFilterLabel = !filterCustomer
    ? ''
    : filterCustomer === '__UNASSIGNED__'
      ? 'Skladem (bez zákazníka)'
      : customers.find((c) => c.id === filterCustomer)?.name || '';

  const filterDescription = [
    tabLabels[stockTab],
    customerFilterLabel ? `Zákazník: ${customerFilterLabel}` : '',
    filterType ? `Kategorie: ${filterType}` : '',
    searchTerm.trim() ? `Hledání: ${searchTerm.trim()}` : '',
  ].filter(Boolean).join(' · ');

  return {
    reportDate,
    filterDescription,
    rows,
    totalCount: rows.length,
    totalActiveMonthlyRent,
  };
}

export function buildDevicesWorkbook<FileContent = BrowserFileContent>(input: BuildDevicesWorkbookInput): {
  model: DevicesExportModel;
  sheets: Sheet<FileContent>[];
  options: Options<FileContent>;
} {
  const model = buildDevicesExportModel(input);
  const { rows, reportDate, filterDescription, totalCount, totalActiveMonthlyRent } = model;

  const columns = [
    { width: computeColumnWidth(['Evidenční kód', 'Datum sestavy', 'Celkem', ...rows.map((r) => r.inventoryCode)], 16, 22) },
    { width: computeColumnWidth(['Název', czechCount(totalCount, 'zařízení', 'zařízení', 'zařízení'), ...rows.map((r) => r.name)], 26, 44) },
    { width: computeColumnWidth(['Kategorie', ...rows.map((r) => r.category)], 20, 32) },
    { width: computeColumnWidth(['Sériové číslo', ...rows.map((r) => r.serialNumber)], 18, 28) },
    { width: 15 },
    { width: computeColumnWidth(['Aktuální nájemce', ...rows.map((r) => r.currentTenant)], 24, 44) },
    { width: 19 },
    { width: 20 },
    { width: computeColumnWidth(['Měsíční nájem', '0'.repeat(formattedMoneyWidth(totalActiveMonthlyRent)), ...rows.map((r) => r.monthlyRent != null ? '0'.repeat(formattedMoneyWidth(r.monthlyRent)) : '')], 16, 22) },
    { width: computeColumnWidth(['Doplnění stavu', ...rows.map((r) => r.statusNote)], 22, 46) },
  ];

  const filterWidth = columns.slice(1).reduce((sum, col) => sum + col.width, 0);

  const header: Row = [
    headerCell('Evidenční kód', 'left'),
    headerCell('Název', 'left'),
    headerCell('Kategorie', 'left'),
    headerCell('Sériové číslo', 'left'),
    headerCell('Aktuální stav', 'center'),
    headerCell('Aktuální nájemce', 'left'),
    headerCell('Začátek aktivního pronájmu', 'center'),
    headerCell('Plánovaný konec pronájmu', 'center'),
    headerCell('Měsíční nájem', 'right'),
    headerCell('Doplnění stavu', 'left'),
  ];

  const data: SheetData = [
    [
      { ...META_LABEL_STYLE, type: String, value: 'Datum sestavy', height: 20 },
      dateCell(reportDate, { align: 'left' }),
    ],
    [
      { ...META_LABEL_STYLE, type: String, value: 'Pohled a filtry', height: computeWrappedRowHeight([{ text: filterDescription, width: filterWidth }], 20, 15) },
      filterDescription ? textCell(filterDescription, { align: 'left', wrap: true, columnSpan: 9 }) : null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ],
    [],
    header,
    ...rows.map((row): Row => {
      const rowHeight = computeWrappedRowHeight(
        [
          { text: row.name, width: columns[1].width },
          { text: row.currentTenant, width: columns[5].width },
          { text: row.statusNote, width: columns[9].width },
        ],
        20,
        15,
      );
      return [
        explicitTextCell(row.inventoryCode, { height: rowHeight }),
        textCell(row.name, { wrap: true }),
        textCell(row.category),
        explicitTextCell(row.serialNumber),
        textCell(row.statusLabel, { align: 'center' }),
        textCell(row.currentTenant, { wrap: true }),
        dateCell(row.activeRentalStart),
        dateCell(row.plannedRentalEnd),
        row.monthlyRent !== null ? currencyCell(row.monthlyRent) : null,
        textCell(row.statusNote, { wrap: true }),
      ];
    }),
    [
      totalLabelCell('Celkem'),
      { ...totalLabelCell(czechCount(totalCount, 'zařízení', 'zařízení', 'zařízení')), align: 'left' },
      totalBlankCell(),
      totalBlankCell(),
      totalBlankCell(),
      totalBlankCell(),
      totalBlankCell(),
      totalBlankCell(),
      totalCurrencyCell(totalActiveMonthlyRent),
      totalBlankCell(),
    ],
  ];

  const filterEndRow = Math.max(4, 4 + rows.length);

  const sheets: Sheet<FileContent>[] = [
    {
      sheet: 'Zařízení',
      data,
      columns,
      stickyRowsCount: 4,
      dateFormat: DATE_EXCEL_FORMAT,
    },
  ];

  const options: Options<FileContent> = {
    fontFamily: 'Calibri',
    fontSize: 11,
    features: [
      createWorkbookXmlEnhancementFeature<FileContent>([`A4:J${filterEndRow}`]),
    ],
  };

  return { model, sheets, options };
}
