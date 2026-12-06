const dirtyForms = new Set<symbol>();
const listeners = new Set<() => void>();
export function setFormDirty(id: symbol, dirty: boolean) {
  const previous = dirtyForms.size > 0;
  if (dirty) dirtyForms.add(id); else dirtyForms.delete(id);
  if (previous !== (dirtyForms.size > 0)) listeners.forEach(listener => listener());
}
export const hasDirtyForms = () => dirtyForms.size > 0;
export function clearAllDirtyForms() {
  if (dirtyForms.size === 0) return;
  dirtyForms.clear();
  listeners.forEach(listener => listener());
}
export const subscribeDirtyForms = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
