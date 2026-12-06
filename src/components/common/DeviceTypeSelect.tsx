import { useEffect, useRef, useState } from 'react';
import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import { FloatingDropdown } from './FloatingDropdown';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { useApp } from '../../context/AppContext';
import { Button } from '../ui/Button';
import { useConfirmation } from './ConfirmDialog';

/** Selection and shared category settings deliberately have separate controls. */
export function DeviceTypeSelect({ id, value, onChange, showManagement = true, ariaInvalid, ariaDescribedBy }: { id: string; value: string; onChange: (value: string) => void; showManagement?: boolean; ariaInvalid?: boolean; ariaDescribedBy?: string }) {
  const { deviceTypes, devices, addDeviceType, removeDeviceType } = useApp();
  const confirm = useConfirmation();
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState('');
  const choices = value && !deviceTypes.includes(value) ? [value, ...deviceTypes] : deviceTypes;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const anchorRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const committedRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const pointerInMenu = useRef(false);
  const closeMenu = () => {
    setOpen(false);
    setQuery(null);
  };
  useOnClickOutside(anchorRef, closeMenu, open, [menuRef]);
  useOnEscape(closeMenu, open);
  useEffect(() => {
    const container = menuRef.current;
    if (!open || !container) return;
    const onMenuMouseDown = () => {
      pointerInMenu.current = true;
      const clearPointer = () => {
        pointerInMenu.current = false;
        window.removeEventListener('mouseup', clearPointer, true);
        if (inputRef.current && document.activeElement !== inputRef.current) {
          inputRef.current.focus({ preventScroll: true });
        }
      };
      window.addEventListener('mouseup', clearPointer, true);
    };
    container.addEventListener('mousedown', onMenuMouseDown, true);
    return () => {
      pointerInMenu.current = false;
      container.removeEventListener('mousedown', onMenuMouseDown, true);
    };
  }, [open]);
  const draftName = query?.trim() ?? '';
  const normalizedDraft = draftName.toLocaleLowerCase('cs');
  const filtered = choices.filter(type => type.toLocaleLowerCase('cs').includes(normalizedDraft));
  const canCreate = Boolean(draftName) && !choices.some(type => type.toLocaleLowerCase('cs') === normalizedDraft);
  const optionCount = filtered.length + Number(canCreate);
  useEffect(() => {
    if (open) document.getElementById(`${id}-option-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open, id]);
  const choose = (type: string) => {
    onChange(type);
    setOpen(false);
    setQuery(null);
    requestAnimationFrame(() => {
      committedRef.current?.dispatchEvent(new Event('change', { bubbles: true }));
    });
  };
  const chooseIndex = (index: number) => {
    if (index < filtered.length) choose(filtered[index]);
    else if (canCreate) {
      const name = draftName;
      addDeviceType(name);
      choose(name);
      setMessage(`Kategorie „${name}“ byla vytvořena a vybrána.`);
    }
  };
  const duplicate = deviceTypes.some(t => t.toLocaleLowerCase('cs') === draft.trim().toLocaleLowerCase('cs'));
  const add = () => {
    if (!draft.trim() || duplicate) return;
    addDeviceType(draft.trim());
    setMessage(`Kategorie „${draft.trim()}“ byla přidána. Nyní ji můžete vybrat.`);
    setDraft('');
  };
  const used = (type: string) => devices.some(d => d.type?.toLocaleLowerCase('cs') === type.toLocaleLowerCase('cs'));
  const remove = async (type: string) => {
    if (used(type)) return;
    if (!await confirm({ title: 'Odebrat kategorii?', message: `Kategorie „${type}“ už nebude v nabídce pro žádné zařízení.`, confirmLabel: 'Odebrat kategorii', cancelLabel: 'Ponechat kategorii' })) return;
    if (used(type)) return;
    removeDeviceType(type);
    if (value === type) onChange('');
    setMessage(`Kategorie „${type}“ byla odebrána.`);
  };
  return <div className="min-w-0">
    <label htmlFor={id} className="block font-semibold text-ink-secondary mb-1">Typ zařízení *</label>
    <div ref={anchorRef} className="relative">
      <input ref={committedRef} type="hidden" name="deviceType" value={value} />
      <input ref={inputRef} id={id} data-no-dirty aria-invalid={ariaInvalid} aria-describedby={ariaDescribedBy} role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={open ? `${id}-options` : undefined} aria-activedescendant={open && optionCount ? `${id}-option-${active}` : undefined}
        required autoComplete="off" value={query ?? value} placeholder="Vyberte nebo vytvořte kategorii"
        onFocus={() => { setOpen(true); setQuery(null); setActive(0); }}
        onClick={() => { if (!open) { setOpen(true); setQuery(null); setActive(0); } }}
        onChange={e => { setQuery(e.target.value); setOpen(true); setActive(0); }}
        onBlur={e => {
          if (pointerInMenu.current || menuRef.current?.contains(e.relatedTarget as Node)) return;
          closeMenu();
        }}
        onKeyDown={e => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault(); setOpen(true);
            setActive(i => optionCount ? (i + (e.key === 'ArrowDown' ? 1 : -1) + optionCount) % optionCount : 0);
          } else if (e.key === 'Enter' && open) { e.preventDefault(); if (optionCount) chooseIndex(active); }
        }} className="w-full min-w-0 min-h-[2.125rem] pl-3 pr-9 py-1.5 bg-surface border border-field-border rounded-control text-ink text-xs font-semibold" />
      <ChevronsUpDown size="1rem" aria-hidden="true" className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-muted" />
      <FloatingDropdown open={open} anchorRef={anchorRef} menuRef={menuRef} maxHeight={280}>
        {() => (
          <div id={`${id}-options`} role="listbox" aria-label="Kategorie zařízení">
            {filtered.map((type, index) => <div key={type} id={`${id}-option-${index}`} role="option" aria-selected={value === type}
              onMouseDown={e => e.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => choose(type)}
              className={`flex items-center justify-between gap-2 rounded-control px-2 py-2 cursor-pointer ${active === index ? 'bg-primary-soft text-primary-ink' : 'text-ink hover:bg-surface-subtle'}`}>
              {type}{value === type && <Check size="1rem" aria-hidden="true" />}
            </div>)}
            {canCreate && <div id={`${id}-option-${filtered.length}`} role="option" aria-selected={false} onMouseDown={e => e.preventDefault()} onMouseEnter={() => setActive(filtered.length)} onClick={() => chooseIndex(filtered.length)} className={`flex items-center gap-2 rounded-control px-2 py-2 cursor-pointer text-primary-ink border-t border-rule ${active === filtered.length ? 'bg-primary-soft' : 'hover:bg-surface-subtle'}`}><Plus size="1rem" aria-hidden="true" />Vytvořit kategorii „{draftName}“</div>}
            {!optionCount && <p className="px-3 py-3 text-muted">Napište název nové kategorie.</p>}
          </div>
        )}
      </FloatingDropdown>
    </div>
    {showManagement && <>
    <button type="button" aria-expanded={expanded} aria-controls={`${id}-management`} onClick={() => setExpanded(!expanded)} className="mt-1.5 text-xs text-primary-ink font-medium text-left hover:underline cursor-pointer">{expanded ? 'Zavřít správu kategorií' : 'Spravovat kategorie'}</button>
    <div id={`${id}-management`} hidden={!expanded} className="mt-2 p-3 border border-rule rounded-control bg-surface-subtle/50 space-y-3">
      <p className="text-ink-secondary">Kategorie se ukládají ihned v tomto prohlížeči, nezávisle na uložení zařízení.</p>
      <div>
        <label htmlFor={`${id}-new`} className="block font-semibold text-ink-secondary mb-1">Nová kategorie</label>
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <input id={`${id}-new`} data-no-dirty name={`${id}-new`} value={draft} onChange={e => { setDraft(e.target.value); setMessage(''); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} className="flex-1 min-w-0 min-h-[2.125rem] px-3 py-1.5 bg-surface border border-field-border rounded-control text-ink text-xs" />
          <Button type="button" variant="secondary" size="sm" disabled={!draft.trim() || duplicate} onClick={add}>Přidat kategorii</Button>
        </div>
        {duplicate && <p className="mt-1 text-danger text-xs">Tato kategorie už existuje.</p>}
      </div>
      <ul className="max-h-48 overflow-y-auto divide-y divide-rule bg-surface border border-rule rounded-control px-2.5">
        {deviceTypes.map(type => <li key={type} className="flex items-center justify-between gap-2 py-2">
          <span className="min-w-0 break-words text-ink">{type}{used(type) && <span className="block text-muted">Používá se u zařízení</span>}</span>
          <button type="button" disabled={used(type)} aria-label={`Odebrat kategorii ${type}`} onClick={() => void remove(type)} className="shrink-0 min-h-7 px-2 rounded-control text-xs font-medium text-danger hover:bg-danger-soft disabled:text-muted disabled:hover:bg-transparent disabled:opacity-60">Odebrat</button>
        </li>)}
      </ul>
    </div>
    </>}
    <p role="status" className="text-ink-secondary">{message}</p>
  </div>;
}
