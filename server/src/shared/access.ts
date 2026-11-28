export const accessGroups = [
  ['Přehled', [
    ['overview', 'Zobrazit přehled', true, true],
  ]],
  ['Zákazníci', [
    ['customers.read', 'Zobrazit zákazníky', true, true],
    ['customers.create', 'Založit zákazníka', true, true, 'customers.read'],
    ['customers.edit', 'Upravit provozní údaje zákazníka', true, true, 'customers.read'],
    ['customers.matching', 'Změnit VS nebo účet pro párování', false, false],
    ['customers.archive', 'Archivovat nebo obnovit zákazníka', false, true, 'customers.read'],
  ]],
  ['Zařízení', [
    ['devices.read', 'Zobrazit zařízení', true, true],
    ['devices.create', 'Přijmout nové zařízení na sklad', true, true, 'devices.read'],
    ['devices.edit', 'Upravit provozní údaje zařízení', true, true, 'devices.read'],
    ['devices.archive', 'Archivovat nebo obnovit zařízení', false, true, 'devices.read'],
    ['devices.sell', 'Potvrdit prodej nebo odkup', false, false],
  ]],
  ['Pronájmy', [
    ['rentals.read', 'Zobrazit pronájmy', true, true],
    ['rentals.create', 'Založit standardní pronájem', true, true, 'rentals.read', 'devices.read', 'customers.read'],
    ['rentals.edit', 'Upravit místo instalace nebo poznámku', true, true, 'rentals.read'],
    ['rentals.finance', 'Změnit cenu nebo data s dopadem na předpisy', false, false],
    ['rentals.return', 'Potvrdit vrácení zařízení', false, false],
  ]],
  ['Předpisy', [
    ['schedules.read', 'Zobrazit předpisy a náhled přípravy', true, true],
    ['schedules.generate', 'Hromadně vytvořit předpisy', false, false],
    ['schedules.adjust', 'Uplatnit slevu nebo odpis', false, false],
  ]],
  ['Platby', [
    ['payments.read', 'Zobrazit platby a náhled PPD', true, true],
    ['payments.cash', 'Přijmout hotovost a vystavit PPD', true, true, 'payments.read', 'customers.read', 'schedules.read'],
    ['payments.print', 'Tisknout PPD a uložit PDF', true, true, 'payments.read'],
    ['gpc.preview', 'Zobrazit náhled GPC', true, true, 'payments.read'],
    ['gpc.commit', 'Zaúčtovat GPC', false, true, 'gpc.preview', 'payments.read'],
    ['payments.pair', 'Přiřadit volnou část platby', true, true, 'payments.read', 'customers.read', 'schedules.read'],
    ['payments.reallocate', 'Změnit existující párování', false, false],
    ['payments.cancel', 'Stornovat hotovost nebo PPD', false, false],
    ['payments.refund', 'Vrátit zákaznický kredit', false, false],
  ]],
  ['Nastavení', [
    ['organization.manage', 'Spravovat organizaci a doklady', false, false],
    ['accounts.manage', 'Spravovat a přiřazovat účty', false, false],
    ['roles.manage', 'Vytvářet, upravovat a mazat vlastní role', false, false],
    ['audit.read', 'Číst přehled důležitých změn', false, false],
  ]],
] as const;

type Entry = typeof accessGroups[number][1][number];
export type Permission = Entry[0];
export const accessEntries: readonly Entry[] = accessGroups.flatMap(([, entries]) => [...entries] as Entry[]);
export const adminPermissions = accessEntries.map(([key]) => key);
export const userPermissions = accessEntries.filter(([, , enabled]) => enabled).map(([key]) => key);

export function validCustomPermissions(keys: readonly string[]): keys is readonly Permission[] {
  return new Set(keys).size === keys.length && keys.every(key => {
    const item = accessEntries.find(([entry]) => entry === key);
    return item && item[3] && item.slice(4).every(required => keys.includes(String(required)));
  });
}
