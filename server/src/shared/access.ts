export const accessGroups = [
  ['Přehled', [
    ['overview', 'Zobrazit přehled', true, true],
    ['debtors.export', 'Exportovat dlužníky do Excelu', false, true, 'customers.read', 'schedules.read'],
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
    ['backup.read', 'Zobrazit stav záloh', false, false],
  ]],
] as const;

type Entry = typeof accessGroups[number][1][number];
export type Permission = Entry[0];
export const accessEntries: readonly Entry[] = accessGroups.flatMap(([, entries]) => [...entries] as Entry[]);
export const adminPermissions: readonly Permission[] = accessEntries.map(([key]) => key);
export const defaultUserPermissions: readonly Permission[] = accessEntries.filter(([, , enabled]) => enabled).map(([key]) => key);
export const userPermissions = defaultUserPermissions;

const entryByKey = new Map<string, Entry>(accessEntries.map(entry => [entry[0], entry]));

export function permissionLabel(key: string): string {
  return entryByKey.get(key)?.[1] ?? key;
}

export function isDelegablePermission(key: string): boolean {
  return Boolean(entryByKey.get(key)?.[3]);
}

export function requiredPermissionsFor(key: Permission): readonly Permission[] {
  return (entryByKey.get(key)?.slice(4) ?? []) as readonly Permission[];
}

export function dependentPermissionsFor(key: Permission): Permission[] {
  return accessEntries
    .filter(entry => (entry.slice(4) as readonly string[]).includes(key))
    .map(([entryKey]) => entryKey);
}

/** Enable a permission together with all transitive prerequisites. */
export function enableWithPrerequisites(current: readonly Permission[], id: Permission): {
  next: Permission[];
  autoAdded: Permission[];
} {
  const chosen = new Set<Permission>(current);
  const add = (key: Permission) => {
    chosen.add(key);
    for (const req of requiredPermissionsFor(key)) add(req);
  };
  add(id);
  const next = accessEntries.map(([k]) => k).filter(k => chosen.has(k));
  const autoAdded = next.filter(k => k !== id && !current.includes(k));
  return { next, autoAdded };
}

/** Disable a permission together with all transitive dependents. */
export function disableWithDependents(current: readonly Permission[], id: Permission): {
  next: Permission[];
  autoRemoved: Permission[];
} {
  const chosen = new Set<Permission>(current);
  chosen.delete(id);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [key, , , , ...required] of accessEntries) {
      if (chosen.has(key) && required.some(req => !chosen.has(req as Permission))) {
        chosen.delete(key);
        changed = true;
      }
    }
  }
  const next = accessEntries.map(([k]) => k).filter(k => chosen.has(k));
  const autoRemoved = current.filter(k => k !== id && !chosen.has(k));
  return { next, autoRemoved };
}

export function diffPermissions(before: readonly Permission[], after: readonly Permission[]): {
  added: Permission[];
  removed: Permission[];
} {
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  const order = accessEntries.map(([k]) => k);
  return {
    added: order.filter(k => afterSet.has(k) && !beforeSet.has(k)),
    removed: order.filter(k => beforeSet.has(k) && !afterSet.has(k)),
  };
}

export function samePermissions(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    const sa = new Set(a);
    const sb = new Set(b);
    return sa.size === sb.size && [...sa].every(k => sb.has(k));
  }
  const sb = new Set(b);
  return a.every(k => sb.has(k));
}

export function validateDelegablePermissions(keys: readonly string[]):
  | { ok: true; permissions: Permission[] }
  | { ok: false; error: string } {
  if (new Set(keys).size !== keys.length) {
    return { ok: false, error: 'Seznam oprávnění obsahuje duplicitní položky.' };
  }
  const unknown = keys.filter(key => !entryByKey.has(key));
  if (unknown.length) {
    return { ok: false, error: 'Seznam oprávnění obsahuje neznámé položky.' };
  }
  const nonDelegable = keys.filter(key => !isDelegablePermission(key));
  if (nonDelegable.length) {
    return {
      ok: false,
      error: `Oprávnění vyhrazená vestavěnému Správci nelze přiřadit: ${nonDelegable.map(permissionLabel).join(', ')}.`,
    };
  }
  const keySet = new Set(keys);
  const missingDetails: string[] = [];
  for (const key of keys) {
    const reqs = requiredPermissionsFor(key as Permission);
    const missing = reqs.filter(req => !keySet.has(req));
    if (missing.length) {
      missingDetails.push(`${permissionLabel(key)} vyžaduje: ${missing.map(permissionLabel).join(', ')}`);
    }
  }
  if (missingDetails.length) {
    return { ok: false, error: `Chybí potřebná závislá oprávnění (${missingDetails.join('; ')}).` };
  }
  const order = accessEntries.map(([k]) => k);
  return { ok: true, permissions: order.filter(k => keySet.has(k)) };
}

export function validCustomPermissions(keys: readonly string[]): keys is readonly Permission[] {
  return validateDelegablePermissions(keys).ok;
}
